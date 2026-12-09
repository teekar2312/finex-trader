#!/usr/bin/env bash
# ============================================================
#  FINEX Indonesia Trader - SQLite DB restore (Linux/macOS)
#  Usage:
#    scripts/restore-db.sh <backup-file>
#
#  - Prompts for confirmation before overwriting the live DB
#  - Stops services, replaces db/custom.db, restarts services
#  - Takes a pre-restore safety snapshot first
# ============================================================
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB_PATH="$PROJECT_DIR/db/custom.db"
DB_JOURNAL="$PROJECT_DIR/db/custom.db-journal"
BACKUP_DIR="$PROJECT_DIR/backups"
LOG_FILE="$BACKUP_DIR/restore.log"

if [ "$#" -lt 1 ]; then
  echo "Usage: $0 <backup-file>"
  echo "Example: $0 backups/custom-2025-12-09-0230.db"
  exit 1
fi

BACKUP_FILE="$1"
if [ ! -f "$BACKUP_FILE" ]; then
  # Try resolving relative to the project's backups dir
  if [ -f "$BACKUP_DIR/$BACKUP_FILE" ]; then
    BACKUP_FILE="$BACKUP_DIR/$BACKUP_FILE"
  else
    echo "ERROR: backup file not found: $BACKUP_FILE"
    exit 1
  fi
fi

mkdir -p "$BACKUP_DIR"

log() {
  local ts
  ts="$(date '+%Y-%m-%d %H:%M:%S')"
  echo "[$ts] $*" | tee -a "$LOG_FILE"
}

log "=== Restore start ==="
log "Backup file: $BACKUP_FILE"
log "Target DB:   $DB_PATH"

# 1) Verify the backup file with sqlite3 if available
if command -v sqlite3 >/dev/null 2>&1; then
  INTEGRITY="$(sqlite3 "$BACKUP_FILE" 'PRAGMA integrity_check;' 2>/dev/null || echo 'error')"
  if [ "$INTEGRITY" != "ok" ]; then
    log "ERROR: backup integrity check failed: $INTEGRITY"
    log "Refusing to restore a corrupt backup."
    exit 1
  fi
  log "Backup integrity: OK"
else
  log "WARN: sqlite3 not available; skipping integrity check."
fi

# 2) Confirm with the user (skip if non-interactive)
if [ -t 0 ]; then
  echo ""
  echo "WARNING: this will OVERWRITE the live database at:"
  echo "  $DB_PATH"
  echo "with the contents of:"
  echo "  $BACKUP_FILE"
  echo ""
  echo "A pre-restore snapshot will be saved to backups/ as a safety net."
  echo ""
  read -r -p "Type RESTORE to continue: " ans
  if [ "$ans" != "RESTORE" ]; then
    log "Aborted by user."
    exit 0
  fi
fi

# 3) Pre-restore safety snapshot
if [ -f "$DB_PATH" ]; then
  PRE_TS="$(date +%Y-%m-%d-%H%M%S)"
  PRE_FILE="$BACKUP_DIR/pre-restore-$PRE_TS.db"
  log "Saving pre-restore snapshot -> $PRE_FILE"
  cp "$DB_PATH" "$PRE_FILE"
fi

# 4) Stop services
STOPPED_VIA=""
if command -v systemctl >/dev/null 2>&1 && systemctl list-unit-files 2>/dev/null | grep -q finex-trader; then
  log "Stopping finex-trader service..."
  sudo systemctl stop finex-trader 2>/dev/null || systemctl stop finex-trader 2>/dev/null || true
  STOPPED_VIA="systemd"
elif command -v pm2 >/dev/null 2>&1 && pm2 list 2>/dev/null | grep -q finex-web; then
  log "Stopping PM2 finex-web process..."
  pm2 stop finex-web >/dev/null 2>&1 || true
  STOPPED_VIA="pm2"
fi

# 5) Replace the DB
log "Replacing $DB_PATH with $BACKUP_FILE"
rm -f "$DB_JOURNAL" 2>/dev/null || true
cp "$BACKUP_FILE" "$DB_PATH"
chmod 644 "$DB_PATH"

# 6) Restart services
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

log "=== Restore complete ==="
log "If anything looks wrong, restore the pre-restore snapshot:"
log "  $PRE_FILE"
