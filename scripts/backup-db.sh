#!/usr/bin/env bash
# ============================================================
#  FINEX Indonesia Trader - SQLite DB backup (Linux/macOS)
#  - Stops the web app service if available (or uses online backup)
#  - Copies db/custom.db to backups/custom-YYYY-MM-DD-HHMM.db
#  - Keeps the last 30 backups (deletes older)
#  - Verifies backup integrity via sqlite3 PRAGMA integrity_check
#    (falls back to a file-size sanity check if sqlite3 is absent)
#  - Logs to backups/backup.log
#
#  Cron example (daily at 02:30):
#    30 2 * * * /home/z/my-project/scripts/backup-db.sh
#
#  Optional cloud upload: search for the TODO block at the bottom.
# ============================================================
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB_PATH="$PROJECT_DIR/db/custom.db"
BACKUP_DIR="$PROJECT_DIR/backups"
LOG_FILE="$BACKUP_DIR/backup.log"
TIMESTAMP="$(date +%Y-%m-%d-%H%M)"
BACKUP_FILE="$BACKUP_DIR/custom-$TIMESTAMP.db"
MAX_BACKUPS=30

mkdir -p "$BACKUP_DIR"

log() {
  local ts
  ts="$(date '+%Y-%m-%d %H:%M:%S')"
  echo "[$ts] $*" | tee -a "$LOG_FILE"
}

log "=== Backup start ==="

# 1) Verify source DB exists
if [ ! -f "$DB_PATH" ]; then
  log "ERROR: source DB not found at $DB_PATH"
  exit 1
fi

# 2) Attempt to stop the web app service (so no writes happen mid-copy).
#    On Linux this would be the systemd unit; on macOS, the launchd plist.
#    We try `systemctl stop` and `pm2 stop` (whichever applies); both are best-effort.
STOPPED_VIA=""
if command -v systemctl >/dev/null 2>&1 && systemctl list-unit-files 2>/dev/null | grep -q finex-trader; then
  log "Stopping finex-trader service..."
  sudo systemctl stop finex-trader 2>/dev/null || systemctl stop finex-trader 2>/dev/null || true
  STOPPED_VIA="systemd"
elif command -v pm2 >/dev/null 2>&1 && pm2 list 2>/dev/null | grep -q finex-web; then
  log "Stopping PM2 finex-web process..."
  pm2 stop finex-web >/dev/null 2>&1 || true
  STOPPED_VIA="pm2"
else
  log "WARN: no service manager detected. Attempting SQLite online backup instead."
fi

# 3) Perform the backup.
#    Prefer `sqlite3 .backup` (online, transaction-safe) when sqlite3 is available.
if command -v sqlite3 >/dev/null 2>&1; then
  log "Using sqlite3 .backup (online, transaction-safe)..."
  if sqlite3 "$DB_PATH" ".backup '$BACKUP_FILE'"; then
    log "sqlite3 .backup OK -> $BACKUP_FILE"
  else
    log "sqlite3 .backup failed; falling back to cp"
    cp "$DB_PATH" "$BACKUP_FILE"
  fi
else
  log "sqlite3 not available; using plain cp (brief race risk if service is still running)."
  cp "$DB_PATH" "$BACKUP_FILE"
fi

# 4) Restart the web app service if we stopped it.
case "$STOPPED_VIA" in
  systemd)
    log "Restarting finex-trader service..."
    sudo systemctl start finex-trader 2>/dev/null || systemctl start finex-trader 2>/dev/null || true
    ;;
  pm2)
    log "Restarting PM2 finex-web process..."
    pm2 start finex-web >/dev/null 2>&1 || true
    ;;
esac

# 5) Verify backup integrity.
if command -v sqlite3 >/dev/null 2>&1; then
  log "Running PRAGMA integrity_check on backup..."
  INTEGRITY="$(sqlite3 "$BACKUP_FILE" 'PRAGMA integrity_check;' 2>/dev/null || echo 'error')"
  if [ "$INTEGRITY" = "ok" ]; then
    log "Integrity check: OK"
  else
    log "ERROR: integrity check failed: $INTEGRITY"
    log "Removing corrupt backup."
    rm -f "$BACKUP_FILE"
    exit 1
  fi
else
  # Fallback: file-size sanity check (backup must be non-trivial and at least 90% of source)
  SRC_SIZE="$(stat -c %s "$DB_PATH" 2>/dev/null || stat -f %z "$DB_PATH")"
  BK_SIZE="$(stat -c %s "$BACKUP_FILE" 2>/dev/null || stat -f %z "$BACKUP_FILE")"
  if [ "$BK_SIZE" -lt 1024 ]; then
    log "ERROR: backup file is too small ($BK_SIZE bytes) — likely corrupt."
    rm -f "$BACKUP_FILE"
    exit 1
  fi
  if [ "$SRC_SIZE" -gt 0 ] && [ "$BK_SIZE" -lt $((SRC_SIZE * 90 / 100)) ]; then
    log "ERROR: backup size $BK_SIZE < 90% of source $SRC_SIZE — likely incomplete."
    rm -f "$BACKUP_FILE"
    exit 1
  fi
  log "File-size sanity check: OK ($BK_SIZE bytes)"
fi

# 6) Rotate: keep only the last $MAX_BACKUPS backups.
log "Pruning backups older than the most recent $MAX_BACKUPS..."
ls -1t "$BACKUP_DIR"/custom-*.db 2>/dev/null | tail -n +$((MAX_BACKUPS + 1)) | while read -r old; do
  log "Deleting old backup: $old"
  rm -f "$old"
done

log "=== Backup complete: $BACKUP_FILE ==="

# ============================================================
# TODO (optional cloud upload):
# Uncomment + fill in your bucket/path to enable S3 sync.
#
#   if command -v aws >/dev/null 2>&1; then
#     S3_BUCKET="your-bucket/finex-trader-backups"
#     log "Uploading $BACKUP_FILE to s3://$S3_BUCKET/..."
#     aws s3 cp "$BACKUP_FILE" "s3://$S3_BUCKET/$(basename "$BACKUP_FILE")" \
#       --sse AES256 --no-progress || log "WARN: S3 upload failed"
#   fi
#
# Google Drive (via rclone):
#   if command -v rclone >/dev/null 2>&1; then
#     log "Uploading to Google Drive..."
#     rclone copy "$BACKUP_FILE" "gdrive:finex-trader-backups/" --progress || log "WARN: rclone upload failed"
#   fi
# ============================================================
