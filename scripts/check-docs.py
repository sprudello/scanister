#!/usr/bin/env python3
"""Documentation consistency checks for the Scanister repository.

Checks performed (default run):

1. ADR index <-> files: ``docs/adr.md`` must contain one table row per ADR with a
   non-empty number, title, topic, status, and link; ADR numbers must be sequential
   starting at 001 with no duplicates or gaps (001..N where N is the row count);
   every link must point to an existing ``docs/adr/ADR-NNN-*.md`` file; every such
   file must be linked exactly once; the file's ``## ADR-NNN — <title>`` heading and
   ``- **Status:** ...`` line must match the index row.

2. Internal Markdown links and anchors across ``README.md``, ``AGENTS.md``,
   ``IMPLEMENTATION.md``, and all ``docs/**/*.md`` files (including
   ``docs/adr/*.md``). Relative link targets must resolve to existing paths;
   ``#anchor`` fragments must match a GitHub-style heading anchor in the target
   Markdown file.

Optional ADR text preservation proof:

    --adr-source-ref <git-ref>   compare against ``git show <ref>:docs/adr.md``
    --adr-source-file <path>     compare against a local file

When either is given, the source's ``## ADR-NNN — ...`` sections must be sequential
starting at 001, and every source ADR is compared byte-for-byte (only trailing
newlines are stripped) against its ``docs/adr/ADR-NNN-*.md`` file. ADRs added after
the source (higher numbers) may exist in the index/files and are reported as extras,
not failures.

Exit code is non-zero when any check fails. Stdlib only; runnable from any cwd.
"""

from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys
import urllib.parse
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
ADR_DIR = REPO_ROOT / "docs" / "adr"
ADR_INDEX = REPO_ROOT / "docs" / "adr.md"

EXTERNAL_SCHEMES = ("http://", "https://", "mailto:", "tel:", "data:")

# Inline Markdown link: [text](destination "optional title")
LINK_RE = re.compile(r"(?<!\!)\[[^\]\n]*\]\(([^)\s]+|<[^>]*>)(?:\s+\"[^\"]*\")?\)")
IMAGE_LINK_RE = re.compile(r"!\[[^\]\n]*\]\(([^)\s]+|<[^>]*>)(?:\s+\"[^\"]*\")?\)")

ADR_HEADING_RE = re.compile(r"^## ADR-(\d{3}) — (.*)$")
ADR_STATUS_RE = re.compile(r"^- \*\*Status:\*\* (.+)$", re.MULTILINE)


class Reporter:
    def __init__(self) -> None:
        self.errors: list[str] = []

    def error(self, path: Path, line: int | None, message: str) -> None:
        loc = path.relative_to(REPO_ROOT) if path.is_relative_to(REPO_ROOT) else path
        prefix = f"{loc}:{line}: " if line is not None else f"{loc}: "
        self.errors.append(prefix + message)


# ---------------------------------------------------------------------------
# ADR index <-> files
# ---------------------------------------------------------------------------


def parse_adr_index(reporter: Reporter) -> list[dict]:
    """Parse the index table in docs/adr.md. Returns one dict per row."""
    if not ADR_INDEX.is_file():
        reporter.error(ADR_INDEX, None, "missing ADR index file")
        return []
    text = ADR_INDEX.read_text(encoding="utf-8")
    rows: list[dict] = []
    seen_numbers: dict[str, int] = {}
    for lineno, line in enumerate(text.split("\n"), start=1):
        stripped = line.strip()
        if not stripped.startswith("|"):
            continue
        cells = [c.strip() for c in stripped.strip("|").split("|")]
        if not re.match(r"^ADR-\d{3}$", cells[0] if cells else ""):
            # Header/separator rows and any other non-ADR table row: skip.
            continue
        if len(cells) != 5:
            reporter.error(ADR_INDEX, lineno, f"table row must have 5 cells, got {len(cells)}")
            continue
        number, title, topic, status, link = cells
        m = re.match(r"^ADR-(\d{3})$", number)
        if not m:
            reporter.error(ADR_INDEX, lineno, f"first cell is not an ADR number: {number!r}")
            continue
        num = m.group(1)
        if num in seen_numbers:
            reporter.error(
                ADR_INDEX, lineno, f"ADR-{num} appears more than once (also line {seen_numbers[num]})"
            )
        seen_numbers[num] = lineno
        for name, value in (
            ("number", number),
            ("title", title),
            ("topic", topic),
            ("status", status),
            ("link", link),
        ):
            if not value:
                reporter.error(ADR_INDEX, lineno, f"empty {name} in row")
        rows.append({"num": num, "title": title, "topic": topic, "status": status, "link": link, "line": lineno})

    nums = sorted(int(n) for n in seen_numbers)
    expected = list(range(1, len(nums) + 1))
    if nums != expected:
        missing = sorted(set(expected) - set(nums))
        extra = sorted(set(nums) - set(expected))
        detail = []
        if missing:
            detail.append("missing " + ", ".join(f"{n:03d}" for n in missing))
        if extra:
            detail.append("out-of-sequence " + ", ".join(f"{n:03d}" for n in extra))
        reporter.error(
            ADR_INDEX, None, "index ADR numbers are not sequential from 001 (" + "; ".join(detail) + ")"
        )
    return rows


def check_adr_files(reporter: Reporter, rows: list[dict]) -> int:
    """Validate docs/adr/ADR-*.md files against the index rows. Returns file count."""
    if not ADR_DIR.is_dir():
        reporter.error(ADR_DIR, None, "missing docs/adr/ directory")
        return 0

    files = sorted(p for p in ADR_DIR.iterdir() if p.name.startswith("ADR-") and p.name.endswith(".md"))
    file_numbers: dict[str, list[Path]] = {}
    for path in files:
        m = re.match(r"^ADR-(\d{3})-.+\.md$", path.name)
        if not m:
            reporter.error(path, None, "file name does not match ADR-NNN-<slug>.md")
            continue
        file_numbers.setdefault(m.group(1), []).append(path)

    for num, paths in sorted(file_numbers.items()):
        if len(paths) > 1:
            reporter.error(
                paths[0], None, f"multiple files for ADR-{num}: " + ", ".join(p.name for p in paths)
            )

    linked_files: set[Path] = set()
    for row in rows:
        num = row["num"]
        link = row["link"]
        m = re.match(r"^\[ADR-(\d{3})\]\((adr/ADR-\d{3}-[^)]+\.md)\)$", link)
        if not m:
            reporter.error(ADR_INDEX, row["line"], f"link cell is not a Markdown link to an ADR file: {link!r}")
            continue
        if m.group(1) != num:
            reporter.error(
                ADR_INDEX, row["line"], f"link text/file number {m.group(1)} does not match row number {num}"
            )
        target = (ADR_INDEX.parent / urllib.parse.unquote(m.group(2))).resolve()
        if not target.is_file():
            reporter.error(ADR_INDEX, row["line"], f"linked file does not exist: {m.group(2)}")
            continue
        if target in linked_files:
            reporter.error(ADR_INDEX, row["line"], f"file already linked by another row: {target.name}")
        linked_files.add(target)

        text = target.read_text(encoding="utf-8")
        heading_match = ADR_HEADING_RE.match(text.split("\n", 1)[0]) if text else None
        if not heading_match:
            reporter.error(target, 1, "first line is not a '## ADR-NNN — <title>' heading")
        else:
            if heading_match.group(1) != num:
                reporter.error(
                    target, 1, f"heading number {heading_match.group(1)} does not match index row ADR-{num}"
                )
            if heading_match.group(2) != row["title"]:
                reporter.error(
                    target,
                    1,
                    f"heading title {heading_match.group(2)!r} does not match index row title {row['title']!r}",
                )
        status_match = ADR_STATUS_RE.search(text)
        if not status_match:
            reporter.error(target, None, "missing '- **Status:** ...' line")
        elif status_match.group(1) != row["status"]:
            reporter.error(
                target,
                None,
                f"status {status_match.group(1)!r} does not match index row status {row['status']!r}",
            )

    for num, paths in sorted(file_numbers.items()):
        for path in paths:
            if path.resolve() not in linked_files:
                reporter.error(path, None, "ADR file is not linked from the docs/adr.md index")
    return len(files)


# ---------------------------------------------------------------------------
# ADR text preservation (optional)
# ---------------------------------------------------------------------------


def parse_adr_sections(text: str) -> dict[str, str]:
    """Split a combined ADR document into {number: section text}.

    A section runs from its ``## ADR-NNN — ...`` heading through the last non-empty
    line before the next ``## ADR-`` heading or end of file, excluding surrounding
    ``---`` separator lines and trailing blank lines.
    """
    lines = text.split("\n")
    heads = [i for i, line in enumerate(lines) if ADR_HEADING_RE.match(line)]
    sections: dict[str, str] = {}
    for idx, start in enumerate(heads):
        end = heads[idx + 1] if idx + 1 < len(heads) else len(lines)
        segment = lines[start:end]
        while segment and (not segment[-1].strip() or segment[-1].strip() == "---"):
            segment.pop()
        num = ADR_HEADING_RE.match(lines[start]).group(1)
        sections[num] = "\n".join(segment) + "\n"
    return sections


def check_adr_preservation(reporter: Reporter, source_text: str, source_label: str) -> None:
    source_sections = parse_adr_sections(source_text)
    if not source_sections:
        reporter.error(ADR_INDEX, None, f"{source_label} contains no ADR sections")
        return
    source_nums = sorted(int(n) for n in source_sections)
    expected = list(range(1, len(source_nums) + 1))
    if source_nums != expected:
        missing = sorted(set(expected) - set(source_nums))
        extra = sorted(set(source_nums) - set(expected))
        detail = []
        if missing:
            detail.append("missing " + ", ".join(f"{n:03d}" for n in missing))
        if extra:
            detail.append("out-of-sequence " + ", ".join(f"{n:03d}" for n in extra))
        reporter.error(
            ADR_INDEX, None, f"{source_label} ADR sections are not sequential from 001 (" + "; ".join(detail) + ")"
        )
        return

    matched = 0
    for num in source_nums:
        key = f"{num:03d}"
        matches = [p for p in ADR_DIR.glob(f"ADR-{key}-*.md")] if ADR_DIR.is_dir() else []
        if len(matches) != 1:
            reporter.error(
                ADR_DIR, None, f"expected exactly one docs/adr/ADR-{key}-*.md file, found {len(matches)}"
            )
            continue
        path = matches[0]
        current = path.read_text(encoding="utf-8")
        if current.rstrip("\n") != source_sections[key].rstrip("\n"):
            reporter.error(path, None, f"ADR-{key} text differs from {source_label} (not byte-for-byte identical)")
        else:
            matched += 1
    print(f"ADR text preserved byte-for-byte ({matched}/{len(source_nums)}) vs {source_label}")

    # ADRs added after the source are allowed; report them as ignored extras.
    if ADR_DIR.is_dir():
        current_nums = set()
        for p in ADR_DIR.glob("ADR-*.md"):
            m = re.match(r"^ADR-(\d{3})-.+\.md$", p.name)
            if m:
                current_nums.add(int(m.group(1)))
        extras = sorted(current_nums - set(source_nums))
        if extras:
            print(
                "Note: ignoring "
                + str(len(extras))
                + " ADR(s) added after the source: "
                + ", ".join(f"{n:03d}" for n in extras)
            )


# ---------------------------------------------------------------------------
# Markdown links and anchors
# ---------------------------------------------------------------------------


def github_slug(heading_text: str) -> str:
    """GitHub-style anchor slug for a heading's inline content."""
    # Strip inline formatting: code spans, images, links (keep link text), emphasis.
    text = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", heading_text)
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"`([^`]*)`", r"\1", text)
    text = re.sub(r"[*_~]+", "", text)
    slug = text.lower()
    # Drop punctuation except letters/numbers/spaces/hyphens/underscores.
    slug = "".join(ch for ch in slug if ch.isalnum() or ch in " -_")
    return slug.replace(" ", "-")


def heading_anchors(path: Path) -> set[str]:
    """Compute GitHub-style anchors for all headings outside fenced code blocks."""
    try:
        text = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return set()
    anchors: set[str] = set()
    counts: dict[str, int] = {}
    in_fence = False
    fence_marker = ""
    for line in text.split("\n"):
        stripped = line.strip()
        fence_match = re.match(r"^(`{3,}|~{3,})", stripped)
        if fence_match:
            marker = fence_match.group(1)
            if not in_fence:
                in_fence = True
                fence_marker = marker[0] * 3
            elif marker[0] * 3 == fence_marker and stripped.endswith(fence_marker):
                in_fence = False
            continue
        if in_fence:
            continue
        m = re.match(r"^#{1,6}\s+(.+?)\s*#*\s*$", line)
        if not m:
            continue
        base = github_slug(m.group(1))
        if base in counts:
            counts[base] += 1
            anchors.add(f"{base}-{counts[base]}")
        else:
            counts[base] = 0
            anchors.add(base)
    return anchors


def iter_markdown_files() -> list[Path]:
    files: list[Path] = []
    for name in ("README.md", "AGENTS.md", "IMPLEMENTATION.md"):
        path = REPO_ROOT / name
        if path.is_file():
            files.append(path)
    docs_dir = REPO_ROOT / "docs"
    if docs_dir.is_dir():
        files.extend(sorted(p for p in docs_dir.rglob("*.md")))
    return files


def check_markdown_links(reporter: Reporter) -> int:
    """Check internal links/anchors across repo docs. Returns number of files checked."""
    files = iter_markdown_files()
    anchor_cache: dict[Path, set[str]] = {}
    link_count = 0
    for path in files:
        try:
            text = path.read_text(encoding="utf-8")
        except (OSError, UnicodeDecodeError) as exc:
            reporter.error(path, None, f"cannot read file: {exc}")
            continue
        for lineno, line in enumerate(text.split("\n"), start=1):
            for match in list(LINK_RE.finditer(line)) + list(IMAGE_LINK_RE.finditer(line)):
                dest = match.group(1)
                if dest.startswith("<") and dest.endswith(">"):
                    dest = dest[1:-1]
                if not dest:
                    continue
                if dest.startswith(EXTERNAL_SCHEMES):
                    continue
                if dest.startswith("#"):
                    # Same-file anchor.
                    fragment = urllib.parse.unquote(dest[1:])
                    if fragment and fragment not in anchor_cache.setdefault(path, heading_anchors(path)):
                        reporter.error(path, lineno, f"anchor '{dest}' not found in this file")
                    link_count += 1
                    continue
                file_part, _, fragment = dest.partition("#")
                if not file_part:
                    fragment = urllib.parse.unquote(fragment)
                    if fragment and fragment not in anchor_cache.setdefault(path, heading_anchors(path)):
                        reporter.error(path, lineno, f"anchor '{dest}' not found in this file")
                    link_count += 1
                    continue
                target = (path.parent / urllib.parse.unquote(file_part)).resolve()
                if not target.exists():
                    reporter.error(path, lineno, f"link target does not exist: {dest}")
                    link_count += 1
                    continue
                if fragment and target.suffix == ".md" and target.is_file():
                    if fragment not in anchor_cache.setdefault(target, heading_anchors(target)):
                        reporter.error(path, lineno, f"anchor '{fragment}' not found in {file_part}")
                link_count += 1
    return len(files)


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument(
        "--adr-source-ref",
        metavar="<git-ref>",
        help="git ref whose docs/adr.md is the pre-split source; proves ADR text preservation",
    )
    parser.add_argument(
        "--adr-source-file",
        metavar="<path>",
        help="local file to use as the pre-split ADR source; proves ADR text preservation",
    )
    args = parser.parse_args()

    reporter = Reporter()

    rows = parse_adr_index(reporter)
    file_count = check_adr_files(reporter, rows)

    files_checked = check_markdown_links(reporter)
    preservation_done = False
    if args.adr_source_ref:
        try:
            result = subprocess.run(
                ["git", "show", f"{args.adr_source_ref}:docs/adr.md"],
                cwd=REPO_ROOT,
                capture_output=True,
                check=True,
            )
        except subprocess.CalledProcessError as exc:
            reporter.error(ADR_INDEX, None, f"git show {args.adr_source_ref}:docs/adr.md failed: {exc.stderr.decode(errors='replace').strip()}")
        else:
            check_adr_preservation(reporter, result.stdout.decode("utf-8"), f"git ref {args.adr_source_ref}")
            preservation_done = True
    if args.adr_source_file:
        source_path = Path(args.adr_source_file)
        if not source_path.is_absolute():
            source_path = REPO_ROOT / source_path
        if not source_path.is_file():
            reporter.error(source_path, None, "--adr-source-file does not exist")
        else:
            check_adr_preservation(reporter, source_path.read_text(encoding="utf-8"), str(source_path))
            preservation_done = True

    if reporter.errors:
        for err in reporter.errors:
            print(f"ERROR {err}", file=sys.stderr)
        print(f"\n{len(reporter.errors)} documentation error(s) found.", file=sys.stderr)
        return 1

    count = len(rows)
    max_num = max((int(r["num"]) for r in rows), default=0)
    print(
        f"OK: ADR index and {file_count} files in docs/adr/ are consistent "
        f"({count} ADRs, numbers 001-{max_num:03d})"
    )
    print(f"OK: checked internal links/anchors in {files_checked} Markdown files")
    if not preservation_done:
        print(
            "Hint: run with --adr-source-ref <pre-split-ref> (or --adr-source-file <path>) "
            "to also prove ADR text preservation byte-for-byte."
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
