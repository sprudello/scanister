export type PhotoCompressionErrorCode =
  | 'TOO_LARGE'
  | 'TOO_SMALL'
  | 'DECODE_FAILED'
  | 'UNSUPPORTED_FORMAT'
  | 'COMPRESSION_FAILED'
  | 'PREVIEW_FAILED'

export class PhotoCompressionError extends Error {
  readonly code: PhotoCompressionErrorCode

  constructor(code: PhotoCompressionErrorCode, message?: string) {
    super(message ?? code)
    this.name = 'PhotoCompressionError'
    this.code = code
  }
}

export type CompressedPhoto = {
  full: Blob
  preview: Blob
  width: number
  height: number
}

export type CompressOptions = {
  maxEdge?: number
  previewEdge?: number
  targetBytes?: number
  maxBytes?: number
  previewMaxBytes?: number
  minDimension?: number
  initialQuality?: number
  qualityStep?: number
  minQuality?: number
  /** Upper bound for the source file size, checked before decoding. */
  maxSourceBytes?: number
}

const DEFAULTS = {
  maxEdge: 1024,
  previewEdge: 200,
  targetBytes: 102400, // ~100 KB
  maxBytes: 307200, // 300 KB server limit
  previewMaxBytes: 30720, // 30 KB server limit
  minDimension: 64,
  initialQuality: 0.85,
  qualityStep: 0.1,
  minQuality: 0.3,
  maxSourceBytes: 25 * 1024 * 1024, // 25 MiB pre-decode cap
} as const

/** Hard floor for the maxBytes rescue loop. */
const RESCUE_MIN_QUALITY = 0.1

/** Starting quality of the preview encode loop. */
const PREVIEW_INITIAL_QUALITY = 0.8

type Size = { width: number; height: number }

/** ISO-BMFF major brands for HEIF/HEIC and AVIF containers. */
const HEIF_BRANDS = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'hevm',
  'hevs',
  'mif1',
  'msf1',
  'avif',
  'avis',
])

/**
 * True when the first 12 bytes of a file are an ISO-BMFF `ftyp` box whose
 * major brand (bytes 8..11) is a HEIF/HEIC or AVIF brand. Used only after
 * decoding has already failed, to give an actionable unsupported-format
 * message instead of a generic decode error.
 */
export function isHeifContainer(head: Uint8Array): boolean {
  if (head.length < 12) {
    return false
  }
  // Bytes 4..7 must be ASCII 'ftyp'.
  if (head[4] !== 0x66 || head[5] !== 0x74 || head[6] !== 0x79 || head[7] !== 0x70) {
    return false
  }
  const brand = String.fromCharCode(head[8], head[9], head[10], head[11])
  return HEIF_BRANDS.has(brand)
}

/**
 * Scale so the longest edge equals min(longestEdge, maxEdge). Never upscales;
 * keeps the aspect ratio and rounds to at least 1px per axis.
 */
export function scaleToLongestEdge(width: number, height: number, maxEdge: number): Size {
  const longest = Math.max(width, height)
  if (longest <= maxEdge) {
    return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) }
  }
  const ratio = maxEdge / longest
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  }
}

function roundQuality(value: number): number {
  return Math.round(value * 100) / 100
}

function encodeToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality)
    } catch (error) {
      // A synchronous toBlob throw must not escape as a raw browser error.
      reject(error instanceof Error ? error : new Error('Canvas toBlob failed'))
    }
  })
}

async function drawScaled(
  bitmap: ImageBitmap,
  sourceWidth: number,
  sourceHeight: number,
  maxEdge: number,
): Promise<{ canvas: HTMLCanvasElement; size: Size }> {
  const size = scaleToLongestEdge(sourceWidth, sourceHeight, maxEdge)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d')
  if (!context) {
    throw new PhotoCompressionError('COMPRESSION_FAILED', 'Canvas 2D context unavailable')
  }
  // Re-encoding via canvas strips EXIF/GPS metadata client-side. Safari adds
  // its own small EXIF block to canvas JPEGs; the server strips that block
  // instead of rejecting the photo.
  context.drawImage(bitmap, 0, 0, size.width, size.height)
  return { canvas, size }
}

/**
 * Single quality loop: encode each quality exactly once, starting at
 * initialQuality and decreasing by qualityStep. Returns the first blob that
 * fits targetBytes; below minQuality only blobs within maxBytes are accepted,
 * continuing down to the hard floor of 0.1. Throws COMPRESSION_FAILED when a
 * failed encode or even the floor cannot reach maxBytes.
 */
async function encodeFull(canvas: HTMLCanvasElement, options: CompressOptions): Promise<Blob> {
  const targetBytes = options.targetBytes ?? DEFAULTS.targetBytes
  const maxBytes = options.maxBytes ?? DEFAULTS.maxBytes
  const qualityStep = options.qualityStep ?? DEFAULTS.qualityStep
  // roundQuality snaps to two decimals, so a step below 0.01 would round back
  // to the same value and loop forever; enforce at least one cent per step.
  const step = Math.max(0.01, qualityStep)
  const minQuality = options.minQuality ?? DEFAULTS.minQuality

  let quality = options.initialQuality ?? DEFAULTS.initialQuality
  for (;;) {
    let blob: Blob | null
    try {
      blob = await encodeToBlob(canvas, roundQuality(quality))
    } catch {
      throw new PhotoCompressionError('COMPRESSION_FAILED', 'Canvas toBlob failed')
    }
    if (!blob) {
      throw new PhotoCompressionError('COMPRESSION_FAILED', 'Canvas toBlob returned no data')
    }
    if (blob.size <= targetBytes) {
      return blob
    }
    // Below the adaptive floor only the hard max is acceptable.
    if (quality <= minQuality + 1e-9 && blob.size <= maxBytes) {
      return blob
    }
    if (quality <= RESCUE_MIN_QUALITY + 1e-9) {
      throw new PhotoCompressionError('COMPRESSION_FAILED', 'Photo could not be compressed')
    }
    quality = Math.max(RESCUE_MIN_QUALITY, roundQuality(quality - step))
  }
}

/**
 * Preview loop: JPEG starting at 0.8, one encode per quality, decreasing by
 * qualityStep down to the floor of 0.1 inclusive. Returns the first blob that
 * fits previewMaxBytes; a failed encode keeps decreasing and throws
 * PREVIEW_FAILED if nothing ever fits.
 */
async function encodePreview(canvas: HTMLCanvasElement, options: CompressOptions): Promise<Blob> {
  const previewMaxBytes = options.previewMaxBytes ?? DEFAULTS.previewMaxBytes
  const qualityStep = options.qualityStep ?? DEFAULTS.qualityStep
  // Same guard as encodeFull: the step must decrease quality by at least 0.01
  // so roundQuality can never stall the loop on the same value.
  const step = Math.max(0.01, qualityStep)

  let quality = PREVIEW_INITIAL_QUALITY
  for (;;) {
    let blob: Blob | null
    try {
      blob = await encodeToBlob(canvas, roundQuality(quality))
    } catch {
      throw new PhotoCompressionError('PREVIEW_FAILED', 'Canvas toBlob failed')
    }
    if (blob && blob.size <= previewMaxBytes) {
      return blob
    }
    if (quality <= RESCUE_MIN_QUALITY + 1e-9) {
      throw new PhotoCompressionError('PREVIEW_FAILED', 'Preview could not be compressed')
    }
    quality = Math.max(RESCUE_MIN_QUALITY, roundQuality(quality - step))
  }
}

/**
 * Compress a photo on the client: decode with createImageBitmap, resize to at
 * most maxEdge on the longest edge (never upscale), encode JPEG with an adaptive
 * quality loop (~targetBytes, hard cap maxBytes) and build a small preview
 * (previewEdge longest edge, <= previewMaxBytes). The canvas re-encode strips
 * EXIF/GPS metadata client-side and produces no EXIF orientation tag, so the
 * server never rotates a browser-compressed photo again. Safari adds its own
 * small EXIF block to canvas JPEGs; the server strips it instead of rejecting
 * the photo. HEIC/HEIF decode is browser-dependent: Safari 17+ decodes it
 * natively, other browsers fail decoding and are reported as
 * UNSUPPORTED_FORMAT after a header sniff, with an actionable message.
 */
export async function compressPhoto(
  source: Blob,
  options: CompressOptions = {},
): Promise<CompressedPhoto> {
  const minDimension = options.minDimension ?? DEFAULTS.minDimension
  const maxSourceBytes = options.maxSourceBytes ?? DEFAULTS.maxSourceBytes

  // Pre-decode size cap: reject absurd files before touching the decoder.
  if (source.size > maxSourceBytes) {
    throw new PhotoCompressionError('TOO_LARGE', 'Image file is too large')
  }

  if (typeof createImageBitmap !== 'function') {
    throw new PhotoCompressionError('DECODE_FAILED', 'createImageBitmap is not available')
  }

  let bitmap: ImageBitmap
  try {
    // imageOrientation 'from-image' applies EXIF orientation while decoding.
    bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' })
  } catch {
    // Only after decode failed: sniff the first 12 bytes for a HEIF/AVIF
    // container so browsers without a HEIC decoder get an actionable
    // unsupported-format error instead of a generic decode failure. Any
    // failure reading the head falls back to DECODE_FAILED.
    let heif: boolean
    try {
      const head = new Uint8Array(await source.slice(0, 12).arrayBuffer())
      heif = isHeifContainer(head)
    } catch {
      heif = false
    }
    if (heif) {
      throw new PhotoCompressionError(
        'UNSUPPORTED_FORMAT',
        'This photo format is not supported on this device',
      )
    }
    // Never copy raw browser error text into the user-visible message.
    throw new PhotoCompressionError('DECODE_FAILED', 'Could not decode the image')
  }

  try {
    if (bitmap.width < minDimension || bitmap.height < minDimension) {
      throw new PhotoCompressionError(
        'TOO_SMALL',
        `Image must be at least ${minDimension}px on both axes`,
      )
    }

    const maxEdge = options.maxEdge ?? DEFAULTS.maxEdge
    const full = await drawScaled(bitmap, bitmap.width, bitmap.height, maxEdge)
    // Extreme aspect ratios can scale below the server minimum on the short
    // axis (e.g. 100x2000 -> 51x1024); reject before encoding.
    if (Math.min(full.size.width, full.size.height) < minDimension) {
      throw new PhotoCompressionError(
        'TOO_SMALL',
        `Scaled image must be at least ${minDimension}px on both axes`,
      )
    }

    const previewSource = await drawScaled(
      bitmap,
      bitmap.width,
      bitmap.height,
      options.previewEdge ?? DEFAULTS.previewEdge,
    )

    const fullBlob = await encodeFull(full.canvas, options)
    const previewBlob = await encodePreview(previewSource.canvas, options)

    return {
      full: fullBlob,
      preview: previewBlob,
      width: full.size.width,
      height: full.size.height,
    }
  } finally {
    bitmap.close?.()
  }
}
