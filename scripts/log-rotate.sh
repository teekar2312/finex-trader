#!/usr/bin/env bash
# ============================================================
#  FINEX Indonesia Trader - Log rotation (Linux/macOS)
#  - Compresses logs older than 7 days (gzip)
#  - Deletes logs older than 30 days
#  - Keeps dev.log under 10MB (truncate if larger, keep last 1000 lines)
#
#  Cron example (daily at 03:15):
#    15 3 * * * /home/z/my-project/scripts/log-rotate.sh
# ============================================================
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOGS_DIR="$PROJECT_DIR/logs"
DEV_LOG="$PROJECT_DIR/dev.log"
SERVER_LOG="$PROJECT_DIR/server.log"
COMPRESS_AGE_DAYS=7
DELETE_AGE_DAYS=30
MAX_DEV_LOG_BYTES=$((10 * 1024 * 1024))  # 10 MB

log() { echo "[log-rotate] $*"; }

mkdir -p "$LOGS_DIR"

# 1) Compress logs older than 7 days (gzip)
log "Compressing logs older than $COMPRESS_AGE_DAYS days in $LOGS_DIR ..."
if command -v find >/dev/null 2>&1; then
  find "$LOGS_DIR" -type f \( -name "*.log" -o -name "*.out" -o -name "*.err" \) \
    -not -name "*.gz" -mtime +"$COMPRESS_AGE_DAYS" -print0 2>/dev/null | \
    while IFS= read -r -d '' f; do
      log "gzip $f"
      gzip -9 "$f" || log "WARN: gzip failed for $f"
    done
fi

# 2) Delete logs older than 30 days (compressed or not)
log "Deleting logs older than $DELETE_AGE_DAYS days in $LOGS_DIR ..."
if command -v find >/dev/null 2>&1; then
  find "$LOGS_DIR" -type f \( -name "*.log" -o -name "*.out" -o -name "*.err" -o -name "*.gz" -o -name "*.zip" \) \
    -mtime +"$DELETE_AGE_DAYS" -print0 2>/dev/null | \
    while IFS= read -r -d '' f; do
      log "rm $f"
      rm -f "$f"
    done
fi

# 3) Truncate dev.log if larger than 10MB (keep the last 1000 lines)
truncate_file() {
  local file="$1"
  local max_bytes="$2"
  local keep_lines="${3:-1000}"
  if [ ! -f "$file" ]; then
    return 0
  fi
  local size
  size="$(stat -c %s "$file" 2>/dev/null || stat -f %z "$file" 2>/dev/null || echo 0)"
  if [ "$size" -gt "$max_bytes" ]; then
    log "Truncating $file (size=${size}B > ${max_bytes}B). Keeping last $keep_lines lines."
    # Use a temp file so we don't read+write the same file in-place
    local tmp="${file}.truncated.$$"
    if tail -n "$keep_lines" "$file" > "$tmp"; then
      mv "$tmp" "$file"
    else
      log "WARN: tail failed for $file; leaving it alone."
      rm -f "$tmp"
    fi
  fi
}

truncate_file "$DEV_LOG" "$MAX_DEV_LOG_BYTES" 1000
truncate_file "$SERVER_LOG" "$MAX_DEV_LOG_BYTES" 1000

log "Done."
