#!/usr/bin/env bash
# ============================================================
#  FINEX Indonesia Trader - PM2 starter (Linux/macOS)
#  - Installs PM2 globally if missing
#  - Installs + configures pm2-logrotate
#  - Starts the ecosystem (web + bridge)
#  - Saves the process list and installs pm2-startup so PM2
#    auto-respawns on system reboot
# ============================================================
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"

log() { echo "[start-pm2] $*"; }
err() { echo "[start-pm2] ERROR: $*" >&2; }

# 1) Ensure Node + npm are present
if ! command -v npm >/dev/null 2>&1; then
  err "npm not found in PATH. Install Node.js 20+ first."
  exit 1
fi

# 2) Install PM2 globally if missing
if ! command -v pm2 >/dev/null 2>&1; then
  log "PM2 not found. Installing globally..."
  npm install -g pm2
else
  log "PM2 found: $(pm2 --version)"
fi

# 3) Install pm2-logrotate module (idempotent)
if ! pm2 list 2>/dev/null | grep -q pm2-logrotate; then
  log "Installing pm2-logrotate module..."
  pm2 install pm2-logrotate
fi

# Configure log rotation: 10MB max, 5 files retained, compressed
log "Configuring pm2-logrotate (10MB / 5 files / compressed)..."
pm2 set pm2-logrotate:max_size 10M
pm2 set pm2-logrotate:retain 5
pm2 set pm2-logrotate:compress true
pm2 set pm2-logrotate:dateFormat YYYY-MM-DD_HH-mm-ss
pm2 set pm2-logrotate:workerInterval 30
pm2 set pm2-logrotate:rotateInterval '0 * * * *'

# 4) Start (or reload) the ecosystem
log "Starting ecosystem.config.js..."
pm2 startOrReload ecosystem.config.js --update-env

# 5) Persist the process list so pm2 resurrect can restore it
log "Saving PM2 process list..."
pm2 save

# 6) Install pm2-startup so processes auto-respawn on reboot
if [ "$(uname)" = "Linux" ] || [ "$(uname)" = "Darwin" ]; then
  log "Installing pm2-startup (auto-respawn on boot)..."
  if command -v systemctl >/dev/null 2>&1; then
    pm2 startup systemd -u "$(whoami)" --hp "$HOME" 2>/dev/null || pm2 startup systemd || true
  else
    pm2 startup 2>/dev/null || true
  fi
else
  log "Skipping pm2-startup (unsupported OS). On Windows use scripts/windows/install-service.ps1 instead."
fi

log ""
log "Done. PM2 status:"
pm2 list

log ""
log "Useful commands:"
log "  pm2 logs                # tail all logs"
log "  pm2 logs finex-web      # tail web only"
log "  pm2 restart finex-web   # restart web"
log "  pm2 stop all            # stop everything"
log "  pm2 monit               # live monitor"
