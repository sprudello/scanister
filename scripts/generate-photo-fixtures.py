#!/usr/bin/env python3
"""Generate real photo test fixtures for E12-S4 (photo sanitising).

Writes the same deterministic fixture files into src/test/resources/photos/ for
the backend integration tests and into e2e/fixtures/photos/ for the Playwright
browser tests. Requires python3 with Pillow (PIL + ImageCms), ImageMagick's
`convert` and `heif-enc` (libheif) on the host. The generated binary fixtures are
committed, so CI does not run this script.

Usage: python3 scripts/generate-photo-fixtures.py
"""
from __future__ import annotations

import io
import os
import struct
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageCms, PngImagePlugin

ROOT = Path(__file__).resolve().parent.parent
TARGETS = [ROOT / "src" / "test" / "resources" / "photos", ROOT / "e2e" / "fixtures" / "photos"]

RED = (220, 30, 30)
GREEN = (30, 200, 40)
BLUE = (30, 60, 220)
YELLOW = (235, 215, 30)
BASE_W = 400
BASE_H = 300
SAFARI_W = 800
SAFARI_H = 600
# sRGB reference colour stored inside the Display P3 fixture (P3 conversion -> back to sRGB).
P3_REFERENCE_SRGB = (200, 100, 50)


def write_all(name: str, data: bytes) -> None:
    for target in TARGETS:
        target.mkdir(parents=True, exist_ok=True)
        (target / name).write_bytes(data)


def quadrants(width: int = BASE_W, height: int = BASE_H) -> Image.Image:
    img = Image.new("RGB", (width, height), RED)
    px = img.load()
    mx = width // 2
    my = height // 2
    for y in range(height):
        for x in range(width):
            if y < my and x < mx:
                px[x, y] = RED
            elif y < my and x >= mx:
                px[x, y] = GREEN
            elif y >= my and x < mx:
                px[x, y] = BLUE
            else:
                px[x, y] = YELLOW
    return img


def jpeg_bytes(img: Image.Image, quality: int = 95, **kwargs) -> bytes:
    out = io.BytesIO()
    img.save(out, format="JPEG", quality=quality, subsampling=0, **kwargs)
    return out.getvalue()


def insert_segment(jpeg: bytes, marker: int, payload: bytes) -> bytes:
    """Insert a JPEG segment (marker + 2-byte length + payload) after SOI/APP0."""
    assert jpeg[:2] == b"\xff\xd8"
    pos = 2
    # Keep APP0 JFIF first if present, otherwise insert right after SOI.
    if jpeg[2:4] == b"\xff\xe0":
        seg_len = struct.unpack(">H", jpeg[4:6])[0]
        pos = 4 + seg_len
    length = len(payload) + 2
    assert length <= 0xFFFF
    segment = bytes([0xFF, marker]) + struct.pack(">H", length) + payload
    return jpeg[:pos] + segment + jpeg[pos:]


# ---------------------------------------------------------------------------
# EXIF / TIFF builder (little-endian)
# ---------------------------------------------------------------------------

TYPE_SIZE = {1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1}


def entry(tag: int, typ: int, count: int, data: bytes) -> tuple:
    assert len(data) == TYPE_SIZE[typ] * count, (tag, typ, count, len(data))
    return (tag, typ, count, data)


def ascii_entry(tag: int, text: str) -> tuple:
    data = text.encode("ascii") + b"\x00"
    return entry(tag, 2, len(data), data)


def build_tiff(ifd0: list, sub_ifds: dict | None = None) -> bytes:
    """Build a TIFF block with one IFD0 and optional sub-IFDs (e.g. GPS pointer)."""
    sub_ifds = sub_ifds or {}
    ifd0 = sorted(ifd0, key=lambda e: e[0])

    def ifd_size(entries):
        return 2 + 12 * len(entries) + 4

    pos = 8 + ifd_size(ifd0) + 4  # ifd0 starts at 8; +4 next-ifd pointer already counted
    # Recompute: IFD0 occupies 8..8+ifd_size; next free byte:
    pos = 8 + ifd_size(ifd0)
    sub_offsets = {}
    for tag, entries in sub_ifds.items():
        entries.sort(key=lambda e: e[0])
        sub_offsets[tag] = pos
        pos += ifd_size(entries)
    # Out-of-line data for IFD0
    extra = bytearray()
    extra_start = pos

    def encode_ifd(entries, pointer_map, base_pos):
        nonlocal extra
        out = bytearray()
        out += struct.pack("<H", len(entries))
        entry_data_pos = base_pos + 2 + 12 * len(entries) + 4
        data_pos = max(extra_start + len(extra), entry_data_pos)
        for tag, typ, count, data in sorted(entries, key=lambda e: e[0]):
            if tag in pointer_map:
                out += struct.pack("<HHI", tag, 4, 1) + struct.pack("<I", pointer_map[tag])
                continue
            if len(data) <= 4:
                out += struct.pack("<HHI", tag, typ, count) + data.ljust(4, b"\x00")
            else:
                if data_pos % 2:
                    data_pos += 1
                offset = data_pos
                pad = offset - (extra_start + len(extra))
                if pad > 0:
                    extra += b"\x00" * pad
                extra += data
                data_pos += len(data)
                out += struct.pack("<HHI", tag, typ, count) + struct.pack("<I", offset)
        out += struct.pack("<I", 0)
        return out

    ifd0_bytes = encode_ifd(ifd0, sub_offsets, 8)
    sub_bytes = bytearray()
    for tag, entries in sub_ifds.items():
        sub_bytes += encode_ifd(entries, {}, sub_offsets[tag])
    header = b"II" + struct.pack("<HI", 42, 8)
    return bytes(header) + bytes(ifd0_bytes) + bytes(sub_bytes) + bytes(extra)


def exif_app1(tiff: bytes) -> bytes:
    return b"Exif\x00\x00" + tiff


def orientation_tiff(orientation: int, extra_entries: list | None = None) -> bytes:
    entries = [entry(0x0112, 3, 1, struct.pack("<H", orientation))]
    if extra_entries:
        entries += extra_entries
    return build_tiff(entries)


def rational(numerator: int, denominator: int) -> bytes:
    return struct.pack("<II", numerator, denominator)


def gps_tiff(orientation: int = 1) -> bytes:
    gps_entries = [
        entry(0x0001, 2, 2, b"N\x00"),
        entry(
            0x0002,
            5,
            3,
            rational(47, 1) + rational(22, 1) + rational(0, 1),
        ),
        entry(0x0003, 2, 2, b"E\x00"),
        entry(
            0x0004,
            5,
            3,
            rational(8, 1) + rational(32, 1) + rational(0, 1),
        ),
    ]
    ifd0 = [
        ascii_entry(0x010F, "Apple"),
        ascii_entry(0x0110, "iPhone 15 Pro"),
        entry(0x0112, 3, 1, struct.pack("<H", orientation)),
        entry(0x0132, 2, 20, b"2026:12:31 23:59:59\x00"),
    ]
    return build_tiff(ifd0, {0x8825: gps_entries})


def safari_exif_tiff(width: int, height: int) -> bytes:
    ifd0 = [
        entry(0xA001, 3, 1, struct.pack("<H", 65535)),  # ColorSpace: uncalibrated
        entry(0xA002, 4, 1, struct.pack("<I", width)),  # PixelXDimension
        entry(0xA003, 4, 1, struct.pack("<I", height)),  # PixelYDimension
    ]
    return build_tiff(ifd0)


# ---------------------------------------------------------------------------
# Display P3 ICC profile (v2 matrix/TRC, D50-adapted colorants)
# ---------------------------------------------------------------------------

def _mat_mul(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(3)) for j in range(3)] for i in range(3)]


def _mat_vec(a, v):
    return [sum(a[i][k] * v[k] for k in range(3)) for i in range(3)]


def _inv3(m):
    a, b, c = m[0]
    d, e, f = m[1]
    g, h, i = m[2]
    det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
    return [
        [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det],
        [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det],
        [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
    ]


def _rgb_to_xyz_matrix(primaries, white):
    rx, ry = primaries[0]
    gx, gy = primaries[1]
    bx, by = primaries[2]
    wx, wy = white
    p = [[rx / ry, gx / gy, bx / by], [1.0, 1.0, 1.0], [(1 - rx - ry) / ry, (1 - gx - gy) / gy, (1 - bx - by) / by]]
    w = [wx / wy, 1.0, (1 - wx - wy) / wy]
    s = _mat_vec(_inv3(p), w)
    return [[p[i][j] * s[j] for j in range(3)] for i in range(3)]


def display_p3_icc_bytes() -> bytes:
    # Bradford D65 -> D50 adaptation matrix.
    bradford = [[0.8951, 0.2664, -0.1614], [-0.7502, 1.7135, 0.0367], [0.0389, -0.0685, 1.0296]]
    inv_bradford = _inv3(bradford)
    d65 = [0.95047, 1.0, 1.08883]
    d50 = [0.96422, 1.0, 0.82521]
    src = _mat_vec(bradford, d65)
    dst = _mat_vec(bradford, d50)
    scale = [[dst[i] / src[i] if i == j else 0.0 for j in range(3)] for i in range(3)]
    adapt = _mat_mul(inv_bradford, _mat_mul(scale, bradford))

    primaries = [(0.680, 0.320), (0.265, 0.690), (0.150, 0.060)]
    mat_d65 = _rgb_to_xyz_matrix(primaries, (0.3127, 0.3290))
    mat = _mat_mul(adapt, mat_d65)

    def s15(v):
        return struct.pack(">i", int(round(v * 65536)))

    def xyz_tag(x, y, z):
        return b"XYZ " + b"\x00" * 4 + s15(x) + s15(y) + s15(z)

    def curve_tag():
        return b"curv" + b"\x00" * 4 + struct.pack(">I", 1) + struct.pack(">H", int(round(2.2 * 256)))

    def desc_tag(text):
        data = text.encode("ascii") + b"\x00"
        return (
            b"desc"
            + b"\x00" * 4
            + struct.pack(">I", len(data))
            + data
            + struct.pack(">II", 0, 0)  # unicode language code, unicode count
            + struct.pack(">HB", 0, 0)  # script code
            + b"\x00" * 67
        )

    def text_tag(text):
        return b"text" + b"\x00" * 4 + text.encode("ascii") + b"\x00"

    tags = {
        b"desc": desc_tag("Display P3 (fixture)"),
        b"cprt": text_tag("Public domain fixture"),
        b"wtpt": xyz_tag(d50[0], d50[1], d50[2]),
        b"rXYZ": xyz_tag(mat[0][0], mat[1][0], mat[2][0]),
        b"gXYZ": xyz_tag(mat[0][1], mat[1][1], mat[2][1]),
        b"bXYZ": xyz_tag(mat[0][2], mat[1][2], mat[2][2]),
        b"rTRC": curve_tag(),
        b"gTRC": curve_tag(),
        b"bTRC": curve_tag(),
    }
    tag_list = sorted(tags.items())
    table_size = 4 + 12 * len(tag_list)
    offset = 128 + table_size
    table = bytearray(struct.pack(">I", len(tag_list)))
    data = bytearray()
    for sig, payload in tag_list:
        padded = payload + b"\x00" * ((4 - len(payload) % 4) % 4)
        table += sig + struct.pack(">II", offset + len(data), len(payload))
        data += padded
    body = bytes(table) + bytes(data)
    header = bytearray(128)
    struct.pack_into(">I", header, 0, 128 + len(body))
    header[4:8] = b"none"
    struct.pack_into(">I", header, 8, 0x02100000)  # version 2.1
    header[12:16] = b"mntr"
    header[16:20] = b"RGB "
    header[20:24] = b"XYZ "
    struct.pack_into(">HHHHHH", header, 24, 2026, 1, 1, 0, 0, 0)
    header[36:40] = b"acsp"
    header[40:44] = b"APPL"
    struct.pack_into(">I", header, 64, 0)  # rendering intent: perceptual
    struct.pack_into(">iii", header, 68, int(round(d50[0] * 65536)), int(round(d50[1] * 65536)), int(round(d50[2] * 65536)))
    header[80:84] = b"none"
    return bytes(header) + body


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

def generate() -> dict[str, int]:
    sizes = {}

    # 1. Safari canvas JPEG: small EXIF block (ColorSpace, PixelX/YDimension), no GPS/orientation.
    img = Image.new("RGB", (SAFARI_W, SAFARI_H), RED)
    px = img.load()
    for y in range(SAFARI_H):
        for x in range(SAFARI_W):
            if x >= SAFARI_W // 2:
                px[x, y] = GREEN
    safari = insert_segment(jpeg_bytes(img, 90), 0xE1, exif_app1(safari_exif_tiff(SAFARI_W, SAFARI_H)))
    write_all("safari-canvas-exif.jpg", safari)
    sizes["safari-canvas-exif.jpg"] = len(safari)

    # 2. iPhone JPEG with GPS tags.
    img = Image.new("RGB", (SAFARI_W, SAFARI_H), BLUE)
    img.paste(Image.new("RGB", (200, 200), YELLOW), (300, 200))
    gps = insert_segment(jpeg_bytes(img, 90), 0xE1, exif_app1(gps_tiff(1)))
    write_all("iphone-gps.jpg", gps)
    sizes["iphone-gps.jpg"] = len(gps)

    # 3. Display P3 JPEG: sRGB reference colour converted into the P3 profile.
    p3_bytes = display_p3_icc_bytes()
    srgb_profile = ImageCms.createProfile("sRGB")
    p3_profile = ImageCms.ImageCmsProfile(io.BytesIO(p3_bytes))
    scene = Image.new("RGB", (BASE_W, BASE_H), P3_REFERENCE_SRGB)
    p3_img = ImageCms.profileToProfile(scene, srgb_profile, p3_profile, outputMode="RGB")
    p3_pixel = p3_img.getpixel((10, 10))
    p3_jpeg = jpeg_bytes(p3_img, 98, icc_profile=p3_bytes)
    write_all("iphone-displayp3.jpg", p3_jpeg)
    sizes["iphone-displayp3.jpg"] = len(p3_jpeg)
    # Round-trip check with Pillow (the server does the same conversion in Java).
    roundtrip = ImageCms.profileToProfile(p3_img, p3_profile, srgb_profile, outputMode="RGB")
    rt = roundtrip.getpixel((10, 10))
    assert all(abs(rt[i] - P3_REFERENCE_SRGB[i]) <= 4 for i in range(3)), (p3_pixel, rt)
    print("P3 fixture: P3 pixel", p3_pixel, "-> sRGB round-trip", rt, "expected", P3_REFERENCE_SRGB)

    # 3b. Display P3 PNG: same P3 pixel values saved as PNG with the P3 iCCP profile. The JDK
    # PNG reader ignores iCCP for pixels, so the server must convert explicitly (Raster overload).
    png_p3_io = io.BytesIO()
    p3_img.save(png_p3_io, format="PNG", icc_profile=p3_bytes)
    write_all("png-displayp3.png", png_p3_io.getvalue())
    sizes["png-displayp3.png"] = len(png_p3_io.getvalue())
    # Verify with Pillow that converting the stored P3 pixels back to sRGB gives the reference.
    png_p3_roundtrip = ImageCms.profileToProfile(p3_img, p3_profile, srgb_profile, outputMode="RGB")
    png_rt = png_p3_roundtrip.getpixel((10, 10))
    assert all(abs(png_rt[i] - P3_REFERENCE_SRGB[i]) <= 4 for i in range(3)), (p3_pixel, png_rt)
    print("P3 PNG fixture: P3 pixel", p3_pixel, "-> sRGB round-trip", png_rt, "expected", P3_REFERENCE_SRGB)

    # 4. All 8 EXIF orientations with an asymmetric 4-quadrant pattern.
    base = quadrants()
    base_jpeg = jpeg_bytes(base, 96)
    for orientation in range(1, 9):
        data = insert_segment(base_jpeg, 0xE1, exif_app1(orientation_tiff(orientation)))
        name = f"orient-{orientation}.jpg"
        write_all(name, data)
        sizes[name] = len(data)

    # 5. Broken EXIF: APP1 with Exif header but garbage TIFF (huge IFD count).
    broken_tiff = b"II" + struct.pack("<HI", 42, 8) + struct.pack("<H", 60000) + b"\xff" * 16
    broken = insert_segment(quadrants_jpeg(), 0xE1, exif_app1(broken_tiff))
    write_all("broken-exif.jpg", broken)
    sizes["broken-exif.jpg"] = len(broken)

    # 6. XMP + IPTC + COM comment.
    xmp_payload = b"http://ns.adobe.com/xap/1.0/\x00" + b'<?xpacket begin=""?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description dc:creator="Tester" photoshop:City="Zurich"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>'
    iptc_payload = b"Photoshop 3.0\x00" + b"8BIM" + struct.pack(">H", 0x0404) + b"\x00\x00" + struct.pack(">I", 14) + b"\x1c\x02\x5a\x00\x08Tester\x00\x00"
    com_payload = b"Secret comment: taken at home"
    meta_jpeg = quadrants_jpeg()
    meta_jpeg = insert_segment(meta_jpeg, 0xE1, xmp_payload)
    meta_jpeg = insert_segment(meta_jpeg, 0xED, iptc_payload)
    meta_jpeg = insert_segment(meta_jpeg, 0xFE, com_payload)
    write_all("xmp-iptc.jpg", meta_jpeg)
    sizes["xmp-iptc.jpg"] = len(meta_jpeg)

    # 7. PNG with text metadata, eXIf (orientation 6), and sRGB iCCP.
    png_base = quadrants(BASE_H, BASE_W)  # 300x400 base -> orientation 6 -> 400x300 stored
    pnginfo = PngImagePlugin.PngInfo()
    pnginfo.add_text("Author", "Tester")
    pnginfo.add_text("Comment", "Secret location text", zip=False)
    png_bytes_io = io.BytesIO()
    srgb_icc = ImageCms.ImageCmsProfile(srgb_profile).tobytes()
    png_base.save(
        png_bytes_io,
        format="PNG",
        pnginfo=pnginfo,
        icc_profile=srgb_icc,
        exif=exif_app1(orientation_tiff(6)),
    )
    write_all("png-metadata.png", png_bytes_io.getvalue())
    sizes["png-metadata.png"] = len(png_bytes_io.getvalue())

    # 8. WebP with EXIF (orientation 6 + GPS), XMP and ICC.
    webp_io = io.BytesIO()
    webp_img = quadrants(BASE_H, BASE_W)  # 300x400 -> orientation 6 -> 400x300 stored
    webp_img.save(
        webp_io,
        format="WEBP",
        quality=95,
        exif=exif_app1(gps_tiff(6)),
        xmp=bytes(xmp_payload.split(b"\x00", 1)[1]),
        icc_profile=srgb_icc,
    )
    write_all("webp-metadata.webp", webp_io.getvalue())
    sizes["webp-metadata.webp"] = len(webp_io.getvalue())

    # 9. Plain JPEG without metadata.
    plain = quadrants_jpeg()
    write_all("no-metadata.jpg", plain)
    sizes["no-metadata.jpg"] = len(plain)

    # 10. Real HEIC (heif-enc).
    with tempfile.TemporaryDirectory() as tmp:
        png_path = Path(tmp) / "src.png"
        heic_path = Path(tmp) / "out.heic"
        quadrants().save(png_path, format="PNG")
        subprocess.run(["heif-enc", "-q", "80", str(png_path), "-o", str(heic_path)], check=True)
        heic = heic_path.read_bytes()
    write_all("heic.heic", heic)
    sizes["heic.heic"] = len(heic)

    # 11. Header dimensions above the pixel limit (2400x1200, before decode).
    too_big = jpeg_bytes(Image.new("RGB", (2400, 1200), BLUE), 80)
    write_all("too-big-dims.jpg", too_big)
    sizes["too-big-dims.jpg"] = len(too_big)

    # 12. Truncated header (cut before the SOF marker).
    write_all("truncated-header.jpg", plain[:24])
    sizes["truncated-header.jpg"] = 24

    # 13. Plain text bytes.
    write_all("not-an-image.bin", b"this is definitely not an image\n")
    sizes["not-an-image.bin"] = 31

    return sizes


def quadrants_jpeg() -> bytes:
    return jpeg_bytes(quadrants(), 96)


def main() -> None:
    sizes = generate()
    for name, size in sorted(sizes.items()):
        print(f"{name}: {size} bytes")


if __name__ == "__main__":
    main()
