#!/bin/bash
# ============================================
# Tabe Football - restore
#
#   bash scripts/restore.sh db      backups/backup_YYYYMMDD_HHMMSS.sql.gz
#   bash scripts/restore.sh uploads backups/uploads_YYYYMMDD_HHMMSS.tar
#   bash scripts/restore.sh all     backups/backup_<ts>.sql.gz backups/uploads_<ts>.tar
#
#   -y / --yes   skip the confirmation prompt (cron / scripted rollback)
#
# `db` replaces the live database. `uploads` replaces ./uploads with the
# archive contents, keeping the previous directory as
# uploads.pre-restore-<ts> until you delete it. `all` does the database first
# and then the uploads, because media_files rows are written after their file.
# ============================================

set -e
set -o pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

BACKUP_DIR="${BACKUP_DIR:-$ROOT_DIR/backups}"
UPLOADS_DIR="${UPLOADS_DIR:-$ROOT_DIR/uploads}"
DB_CONTAINER="${DB_CONTAINER:-tabe-football-db}"
APP_CONTAINER="${APP_CONTAINER:-tabe-football-app}"
DB_NAME="${DB_NAME:-tabe_football}"
DB_USER="${DB_USER:-tabe_admin}"

say()  { echo "[RESTORE] $*"; }
die()  { echo "[RESTORE] ERROR: $*" >&2; exit 1; }

sha_check() {
  local f="$1"
  if [ -f "$f.sha256" ]; then
    say "verifying checksum of $(basename "$f")..."
    ( cd "$(dirname "$f")" && sha256sum -c "$(basename "$f").sha256" ) \
      || die "checksum mismatch for $f - the archive is damaged, not restoring it"
  else
    say "no .sha256 sidecar for $(basename "$f") - skipping checksum"
  fi
}

# ---------- database ----------
restore_db() {
  local file="$1"
  [ -f "$file" ] || die "backup file not found: $file"
  sha_check "$file"

  docker inspect -f '{{.State.Running}}' "$DB_CONTAINER" 2>/dev/null | grep -q true \
    || die "database container '$DB_CONTAINER' is not running"

  say "backup: $file"
  say "WARNING: this REPLACES the live database. A pre-restore backup is taken first."

  local pre_restore="$BACKUP_DIR/pre_restore_$(date +%Y%m%d_%H%M%S).sql.gz"
  say "taking pre-restore backup -> $(basename "$pre_restore")"
  docker exec "$DB_CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" --no-owner --no-privileges \
    | gzip -6 > "$pre_restore" || die "pre-restore backup failed - aborting, nothing was changed"
  [ -s "$pre_restore" ] || die "pre-restore backup is empty - aborting, nothing was changed"
  say "pre-restore backup: $pre_restore"

  # Stop the app first: DROP DATABASE fails while the pool holds connections,
  # and a running app could write mid-restore.
  say "stopping app container..."
  docker compose stop app

  say "dropping and recreating database..."
  docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d postgres -q -c "DROP DATABASE IF EXISTS $DB_NAME;"
  docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d postgres -q -c "CREATE DATABASE $DB_NAME OWNER $DB_USER;"

  say "restoring..."
  case "$file" in
    *.gz) gunzip -c "$file" | docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" --quiet -v ON_ERROR_STOP=1 ;;
    *)    docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" --quiet -v ON_ERROR_STOP=1 < "$file" ;;
  esac

  say "verifying..."
  local matches migrations
  matches=$(docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -t -A -c "SELECT count(*) FROM matches;")
  migrations=$(docker exec "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -t -A -c "SELECT count(*) FROM schema_migrations;")
  say "matches=$matches schema_migrations=$migrations"
  if [ -z "$migrations" ] || [ "$migrations" -eq 0 ]; then
    say "VERIFICATION FAILED: schema_migrations is empty - restore looks broken."
    say "pre-restore backup kept at: $pre_restore"
    say "NOT starting app. Investigate before continuing."
    exit 1
  fi

  say "starting app..."
  docker compose start app
  say "waiting for app health..."
  for _ in $(seq 1 30); do
    if curl -sf http://127.0.0.1:3000/api/health > /dev/null 2>&1; then
      say "app healthy. database restore complete."
      return 0
    fi
    sleep 5
  done
  die "app did not become healthy in time - check: docker compose logs app"
}

# ---------- uploads ----------
restore_uploads() {
  local archive="$1"
  [ -f "$archive" ] || die "archive not found: $archive"
  sha_check "$archive"

  local tmp
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT

  say "reading archive $(basename "$archive")..."
  tar -tf "$archive" > /dev/null || die "archive is not readable: $archive"
  tar -xf "$archive" -C "$tmp"
  [ -d "$tmp/uploads" ] || die "archive has no 'uploads/' root - refusing to guess where to extract"

  local arch_count
  arch_count="$(find "$tmp/uploads" -type f | wc -l | tr -d ' ')"
  say "archive contains $arch_count files"

  local stamp previous
  stamp="$(date +%Y%m%d_%H%M%S)"
  previous="${UPLOADS_DIR}.pre-restore-${stamp}"

  # nginx mounts ./uploads read-only and the app writes into it, so both are
  # stopped before the directory is swapped. Otherwise the containers keep
  # pointing at the renamed inode and serve files that are no longer there.
  say "stopping app and nginx..."
  docker compose stop app nginx

  if [ -d "$UPLOADS_DIR" ]; then
    say "keeping current uploads as $(basename "$previous")"
    mv "$UPLOADS_DIR" "$previous"
  fi
  mv "$tmp/uploads" "$UPLOADS_DIR"
  say "uploads replaced"

  say "starting nginx and app..."
  docker compose start nginx
  docker compose start app

  local restored
  restored="$(find "$UPLOADS_DIR" -type f | wc -l | tr -d ' ')"
  say "files on disk: $restored (archive: $arch_count)"
  if [ "$restored" -ne "$arch_count" ]; then
    say "WARNING: file count differs from the archive - check the extraction"
  fi

  say "waiting for app health..."
  for _ in $(seq 1 30); do
    if curl -sf http://127.0.0.1:3000/api/health > /dev/null 2>&1; then
      say "app healthy. uploads restore complete."
      say "the previous uploads are still at $previous - delete it when you are satisfied."
      return 0
    fi
    sleep 5
  done
  die "app did not become healthy in time - check: docker compose logs app"
}

usage() {
  cat <<'EOF'
Usage:
  bash scripts/restore.sh db      backups/backup_YYYYMMDD_HHMMSS.sql.gz
  bash scripts/restore.sh uploads backups/uploads_YYYYMMDD_HHMMSS.tar
  bash scripts/restore.sh all     backups/backup_<ts>.sql.gz backups/uploads_<ts>.tar
  add -y to skip the confirmation prompt

Available backups:
EOF
  ls -1t "$BACKUP_DIR"/backup_*.sql.gz "$BACKUP_DIR"/uploads_*.tar 2>/dev/null | head -20 || echo "  (none)"
}

MODE="${1:-}"
case "$MODE" in
  db|uploads|all) shift ;;
  -h|--help|help|"") usage; exit 0 ;;
  *) die "unknown mode '$MODE' (expected: db | uploads | all)" ;;
esac

ASSUME_YES=0
ARGS=()
for a in "$@"; do
  case "$a" in
    -y|--yes) ASSUME_YES=1 ;;
    *) ARGS+=("$a") ;;
  esac
done

case "$MODE" in
  db)
    [ "${#ARGS[@]}" -eq 1 ] || { usage; exit 1; }
    if [ "$ASSUME_YES" -ne 1 ]; then
      read -p "[RESTORE] confirm restore of the DATABASE from $(basename "${ARGS[0]}") (y/N): " CONFIRM
      [ "$CONFIRM" = "y" ] || [ "$CONFIRM" = "Y" ] || { say "cancelled."; exit 0; }
    fi
    restore_db "${ARGS[0]}"
    ;;
  uploads)
    [ "${#ARGS[@]}" -eq 1 ] || { usage; exit 1; }
    if [ "$ASSUME_YES" -ne 1 ]; then
      read -p "[RESTORE] confirm restore of UPLOADS from $(basename "${ARGS[0]}") (y/N): " CONFIRM
      [ "$CONFIRM" = "y" ] || [ "$CONFIRM" = "Y" ] || { say "cancelled."; exit 0; }
    fi
    restore_uploads "${ARGS[0]}"
    ;;
  all)
    [ "${#ARGS[@]}" -eq 2 ] || { usage; exit 1; }
    if [ "$ASSUME_YES" -ne 1 ]; then
      read -p "[RESTORE] confirm FULL restore (database then uploads) (y/N): " CONFIRM
      [ "$CONFIRM" = "y" ] || [ "$CONFIRM" = "Y" ] || { say "cancelled."; exit 0; }
    fi
    restore_db "${ARGS[0]}"
    restore_uploads "${ARGS[1]}"
    ;;
esac
