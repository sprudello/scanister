#!/usr/bin/env bash
# Scanister backup script (story E1-S10).
#
# Creates a timestamped tar.gz archive containing:
#   - scanister.db   consistent SQLite snapshot (via Python 3 stdlib sqlite3 backup API)
#   - photos/        full-size and preview images (if the directory exists)
#   - MANIFEST.txt   timestamp, integrity check result, photo count, sha256 of db snapshot
#
# The app container may keep running: the SQLite backup API produces a consistent
# snapshot without stopping the app or touching live WAL files.
#
# Usage:
#   scripts/backup.sh [output-dir]
#
# Defaults:
#   Data dir    ${SCANISTER_DATA_DIR:-./data}
#   Output dir  $PWD/backups (or first argument)
#   DB file     basename of ${DB_FILE:-scanister.db}, resolved inside the data dir
#               (default scanister.db; a full path in DB_FILE is reduced to its basename)
#   Photos dir  photos/ inside the data dir
#
# Requirements: python3 (stdlib sqlite3), GNU tar (or bsdtar supporting multiple
# -C), GNU coreutils sha256sum. Linux host assumed.
# The archive never includes .env; copy it separately and securely (chmod 600).
# Backups contain private photos and user data: the archive is created with mode
# 600 (private to the owner) via umask 077 and an explicit chmod after publish.
set -euo pipefail

# Backups are private: create all files/dirs with owner-only permissions.
umask 077

die() {
    echo "backup: error: $*" >&2
    exit 1
}

DATA_DIR="${SCANISTER_DATA_DIR:-./data}"
OUTPUT_DIR="${1:-$PWD/backups}"
DB_BASENAME="$(basename "${DB_FILE:-scanister.db}")"
SOURCE_DB="$DATA_DIR/$DB_BASENAME"
PHOTOS_DIR="$DATA_DIR/photos"

if [ ! -d "$DATA_DIR" ]; then
    die "data dir '$DATA_DIR' does not exist (set SCANISTER_DATA_DIR to the host data folder)"
fi
if [ ! -f "$SOURCE_DB" ]; then
    die "database file '$SOURCE_DB' does not exist; is the app configured with DB_FILE=$DB_BASENAME inside the container?"
fi
if ! command -v python3 >/dev/null 2>&1; then
    die "python3 is required for a consistent online snapshot. Install python3, or stop the app (docker compose stop app) and copy '$SOURCE_DB' manually."
fi

mkdir -p "$OUTPUT_DIR" || die "cannot create output dir '$OUTPUT_DIR' (disk full? permissions?)"

STAMP="$(date -u +%Y%m%d-%H%M%S)"
ARCHIVE_NAME="scanister-backup-$STAMP.tar.gz"
FINAL_ARCHIVE="$OUTPUT_DIR/$ARCHIVE_NAME"
# Unique per PID so parallel runs never clobber each other's temp archive.
TMP_ARCHIVE="$OUTPUT_DIR/.$ARCHIVE_NAME.$$.tmp"

# Same-second collision: refuse to overwrite an existing archive.
if [ -e "$FINAL_ARCHIVE" ]; then
    die "archive '$FINAL_ARCHIVE' already exists; retry in a second"
fi

SCRATCH="$(mktemp -d "$OUTPUT_DIR/.backup-scratch-XXXXXX")" || die "cannot create scratch dir under '$OUTPUT_DIR' (disk full? permissions?)"

cleanup() {
    rm -f "$SCRATCH/scanister.db" "$SCRATCH/MANIFEST.txt" "$SCRATCH/listing.txt" "$TMP_ARCHIVE" 2>/dev/null || true
    rmdir "$SCRATCH" 2>/dev/null || true
}
trap cleanup EXIT
# Run cleanup on signals too, so temp files never leak.
trap 'exit 130' INT
trap 'exit 143' TERM

# 1. Consistent SQLite snapshot via the Python stdlib backup API (app may run).
python3 - "$SOURCE_DB" "$SCRATCH/scanister.db" <<'PYEOF' || die "SQLite snapshot failed (is the database locked or corrupt?)"
import sqlite3
import sys

source, dest = sys.argv[1], sys.argv[2]
try:
    src = sqlite3.connect(source)
    try:
        dst = sqlite3.connect(dest)
        try:
            src.backup(dst)
        finally:
            dst.close()
    finally:
        src.close()
except sqlite3.Error as e:
    print("backup: error: SQLite snapshot failed: %s" % e, file=sys.stderr)
    sys.exit(1)
PYEOF

# 2. Verify the snapshot before archiving. Capture stderr so a python failure
# shows our die message instead of a raw traceback aborting under set -e.
INTEGRITY="$(python3 -c 'import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); print(c.execute("PRAGMA integrity_check").fetchone()[0]); c.close()' "$SCRATCH/scanister.db" 2>&1)" || die "SQLite snapshot integrity check failed: $INTEGRITY"
if [ "$INTEGRITY" != "ok" ]; then
    die "SQLite snapshot failed integrity check: $INTEGRITY (not archiving a corrupt database)"
fi

# 3. Photos directory is optional; note it in the manifest when missing.
# Note: photo_file_count counts all regular files under photos at this moment.
# Live photo writes during the backup can make tar exit 1 (file changed while
# reading); if that happens, rerun the backup when the app is idle.
PHOTO_COUNT=0
HAVE_PHOTOS=0
if [ -d "$PHOTOS_DIR" ]; then
    HAVE_PHOTOS=1
    PHOTO_COUNT="$(find "$PHOTOS_DIR" -type f | wc -l | tr -d ' ')"
else
    echo "backup: warning: photos dir '$PHOTOS_DIR' does not exist; archiving the database only" >&2
fi

# 4. Manifest with timestamp, integrity result, photo count, and db sha256.
# Deliberately no host paths (e.g. data dir) so the manifest leaks nothing about
# the server filesystem.
DB_SHA="$(sha256sum "$SCRATCH/scanister.db" | awk '{print $1}')"
{
    echo "created_utc=$STAMP"
    echo "db_integrity_check=$INTEGRITY"
    echo "photo_file_count=$PHOTO_COUNT"
    echo "photos_included=$([ "$HAVE_PHOTOS" -eq 1 ] && echo true || echo false)"
    echo "db_sha256=$DB_SHA"
} > "$SCRATCH/MANIFEST.txt"

# 5. Archive: db snapshot + manifest (+ photos dir when present). Never .env.
if [ "$HAVE_PHOTOS" -eq 1 ]; then
    # photos lives in the data dir, not the scratch dir: archive it from there
    # with a second -C so entries stay scanister.db, MANIFEST.txt, photos/...
    tar -czf "$TMP_ARCHIVE" -C "$SCRATCH" scanister.db MANIFEST.txt -C "$DATA_DIR" photos || die "tar failed while creating '$ARCHIVE_NAME' (disk full? write error?)"
else
    tar -czf "$TMP_ARCHIVE" -C "$SCRATCH" scanister.db MANIFEST.txt || die "tar failed while creating '$ARCHIVE_NAME' (disk full? write error?)"
fi

# 6. Validate the archive contains the expected entries. List once into a file
# and grep that: piping tar straight into `grep -q` can trip SIGPIPE/pipefail on
# large archives because grep exits after the first match.
LISTING="$(tar -tzf "$TMP_ARCHIVE")" || die "archive validation failed: cannot list '$ARCHIVE_NAME'"
printf '%s\n' "$LISTING" > "$SCRATCH/listing.txt"
grep -x 'scanister.db' "$SCRATCH/listing.txt" >/dev/null || die "archive validation failed: scanister.db missing from $ARCHIVE_NAME"
grep -x 'MANIFEST.txt' "$SCRATCH/listing.txt" >/dev/null || die "archive validation failed: MANIFEST.txt missing from $ARCHIVE_NAME"
if [ "$HAVE_PHOTOS" -eq 1 ]; then
    grep -E '^photos/' "$SCRATCH/listing.txt" >/dev/null || die "archive validation failed: photos/ missing from $ARCHIVE_NAME"
fi

# 7. Publish atomically so no partial archive is ever visible under its final name.
mv "$TMP_ARCHIVE" "$FINAL_ARCHIVE" || die "cannot move temp archive to '$FINAL_ARCHIVE' (disk full? permissions?)"
# Backups are private (photos and user data): enforce owner-only mode explicitly.
chmod 600 "$FINAL_ARCHIVE" || die "cannot set permissions on '$FINAL_ARCHIVE'"

SIZE="$(du -h "$FINAL_ARCHIVE" | awk '{print $1}')"
echo "backup: wrote $FINAL_ARCHIVE ($SIZE, db sha256 $DB_SHA, photos: $PHOTO_COUNT files)"
