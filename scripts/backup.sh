#!/bin/bash
# ============================================
# Tabe Football - backups
#
#   bash scripts/backup.sh            # database only (default, same as before)
#   bash scripts/backup.sh db
#   bash scripts/backup.sh uploads
#   bash scripts/backup.sh all        # database first, then uploads
#
# Env overrides:
#   DB_CONTAINER (tabe-football-db)   DB_NAME (tabe_football)   DB_USER (tabe_admin)
#   BACKUP_DIR   (./backups)          UPLOADS_DIR (./uploads)
#   DB_KEEP      (30)                 UPLOADS_KEEP (2)
#
# Output: backups/backup_<ts>.sql.gz, backups/uploads_<ts>.tar, plus a
# <file>.sha256 sidecar for each (sha256sum -c compatible).
# ============================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-$ROOT_DIR/backups}"
UPLOADS_DIR="${UPLOADS_DIR:-$ROOT_DIR/uploads}"
DB_CONTAINER="${DB_CONTAINER:-tabe-football-db}"
DB_NAME="${DB_NAME:-tabe_football}"
DB_USER="${DB_USER:-tabe_admin}"
DB_KEEP="${DB_KEEP:-30}"
UPLOADS_KEEP="${UPLOADS_KEEP:-2}"

TS="$(date +%Y%m%d_%H%M%S)"

say()  { echo "[backup] $*"; }
warn() { echo "[backup] WARN: $*" >&2; }
die()  { echo "[backup] ERROR: $*" >&2; exit 1; }

mb() { awk -v b="${1:-0}" 'BEGIN{printf "%.1f", b/1048576}'; }

# sha256sum is GNU coreutils; macOS only has shasum.
if command -v sha256sum >/dev/null 2>&1; then
  sha_file() { ( cd "$(dirname "$1")" && sha256sum "$(basename "$1")" > "$(basename "$1").sha256" ); }
else
  sha_file() { ( cd "$(dirname "$1")" && shasum -a 256 "$(basename "$1")" > "$(basename "$1").sha256" ); }
fi

free_bytes() { df -Pk "$1" | awk 'NR==2{print $4*1024}'; }

# Refuse to start a backup that cannot fit. A half-written archive on a full
# disk is worse than no archive: it looks like a backup until you restore it.
need_space() {
  local need="$1" label="$2" avail
  avail="$(free_bytes "$BACKUP_DIR")"
  if [ "$avail" -lt "$need" ]; then
    die "not enough disk for $label: need ~$(mb "$need")MB, have $(mb "$avail")MB free in $BACKUP_DIR"
  fi
}

# Keep the newest <keep> files matching <glob>, delete the rest (and sidecars).
prune() {
  local pattern="$1" keep="$2" files f i=0
  files="$(ls -1t "$BACKUP_DIR"/$pattern 2>/dev/null || true)"
  [ -n "$files" ] || return 0
  while IFS= read -r f; do
    i=$((i + 1))
    if [ "$i" -gt "$keep" ]; then
      rm -f "$f" "$f.sha256"
      say "pruned $(basename "$f")"
    fi
  done <<< "$files"
}

require_db() {
  docker inspect -f '{{.State.Running}}' "$DB_CONTAINER" 2>/dev/null | grep -q true \
    || die "database container '$DB_CONTAINER' is not running"
}

backup_db() {
  require_db
  mkdir -p "$BACKUP_DIR"
  need_space $((512 * 1024 * 1024)) "database dump"

  local out="$BACKUP_DIR/backup_${TS}.sql.gz"
  local tmp="$out.partial"
  say "database dump -> $(basename "$out")"

  # pipefail is on, so a pg_dump failure fails the pipeline instead of
  # gzip happily compressing an empty/partial stream.
  if ! docker exec "$DB_CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" \
        --no-owner --no-privileges | gzip -6 > "$tmp"; then
    rm -f "$tmp"
    die "pg_dump failed (container=$DB_CONTAINER db=$DB_NAME)"
  fi
  [ -s "$tmp" ] || { rm -f "$tmp"; die "pg_dump produced an empty file"; }

  mv "$tmp" "$out"
  sha_file "$out"
  say "database ok: $(basename "$out") $(mb "$(wc -c < "$out")")MB"
  prune 'backup_*.sql.gz' "$DB_KEEP"
  prune 'pre_restore_*.sql.gz' 10
  find "$BACKUP_DIR" -maxdepth 1 -name '*.dump' -mtime +30 -delete 2>/dev/null || true
}

backup_uploads() {
  [ -d "$UPLOADS_DIR" ] || die "uploads dir not found: $UPLOADS_DIR"
  mkdir -p "$BACKUP_DIR"

  local src_bytes src_count
  src_bytes="$(du -sb "$UPLOADS_DIR" | awk '{print $1}')"
  src_count="$(find "$UPLOADS_DIR" -type f | wc -l | tr -d ' ')"
  # +10% for tar headers and slack, +64MB so a small library still has room.
  need_space $(( src_bytes * 11 / 10 + 64 * 1024 * 1024 )) "uploads archive"

  local out="$BACKUP_DIR/uploads_${TS}.tar"
  local tmp="$out.partial"
  # Plain tar, not .tar.gz: uploads are webp/png/jpeg and are already
  # compressed, so gzip buys ~4% while costing minutes of one-core CPU and
  # making single-file extraction impossible.
  say "uploads archive -> $(basename "$out")  ($src_count files, $(mb "$src_bytes")MB, uncompressed on purpose)"

  if ! tar -cf "$tmp" -C "$(dirname "$UPLOADS_DIR")" "$(basename "$UPLOADS_DIR")"; then
    rm -f "$tmp"
    die "tar failed for $UPLOADS_DIR"
  fi
  tar -tf "$tmp" > /dev/null || { rm -f "$tmp"; die "archive is not readable"; }

  mv "$tmp" "$out"
  sha_file "$out"

  local arc_count
  arc_count="$(tar -tf "$out" | grep -v '/$' | wc -l | tr -d ' ')"
  say "uploads ok: $(basename "$out") $(mb "$(wc -c < "$out")")MB, $arc_count files (source had $src_count)"
  if [ "$arc_count" -lt "$src_count" ]; then
    warn "archive has fewer files than the source: files uploaded while the tar was running are not included (expected, the next run picks them up)"
  fi

  prune 'uploads_*.tar' "$UPLOADS_KEEP"
}

MODE="${1:-db}"
case "$MODE" in
  db)
    backup_db
    ;;
  uploads)
    backup_uploads
    ;;
  all)
    # Database FIRST, deliberately. An upload writes the file and only then
    # inserts its media_files row, so a dump taken before the archive always
    # references files the archive contains. The reverse order can leave rows
    # pointing at a file that was written in the middle of the tar.
    backup_db
    backup_uploads
    ;;
  -h|--help|help)
    sed -n '2,17p' "$0"
    exit 0
    ;;
  *)
    die "unknown mode '$MODE' (expected: db | uploads | all)"
    ;;
esac

say "recent files in $BACKUP_DIR:"
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'backup_*' -o -name 'uploads_*' \) \
  -printf '%TY-%Tm-%Td %TH:%TM  %10s  %f\n' 2>/dev/null | sort -r | head -n 10 || true
