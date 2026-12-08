# ============================================================
#  FINEX Indonesia Trader - PM2 starter (Windows)
#  - Installs PM2 globally if missing
#  - Installs + configures pm2-logrotate
#  - Starts the ecosystem (web + bridge)
#  - Saves the process list
#
#  Note: pm2-startup does not support Windows. To auto-start
#  PM2 on Windows boot, use either:
#    a) scripts/windows/install-service.ps1 (NSSM-based, recommended)
#    b) Add a Scheduled Task that runs `pm2 resurrect` at logon
# ============================================================
#Requires -Version 5.0
[CmdletBinding()]
param(
    [string]$ProjectDir = (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path))
)

$ErrorActionPreference = "Stop"

function Write-Step([string]$msg) { Write-Host "[start-pm2] $msg" -ForegroundColor Cyan }
function Write-Ok([string]$msg)   { Write-Host "[start-pm2] $msg" -ForegroundColor Green }
function Write-Warn2([string]$msg){ Write-Host "[start-pm2] $msg" -ForegroundColor Yellow }

# 1) Ensure Node + npm are present
$npmExe = (Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
if (-not $npmExe) {
    Write-Host "[start-pm2] ERROR: npm not found. Install Node.js 20+ first." -ForegroundColor Red
    exit 1
}

# 2) Install PM2 globally if missing
$pm2Exe = (Get-Command pm2.cmd -ErrorAction SilentlyContinue).Source
if (-not $pm2Exe) {
    Write-Step "PM2 not found. Installing globally..."
    & $npmExe install -g pm2
    # Refresh PATH for this session
    $env:PATH = [Environment]::GetEnvironmentVariable("PATH", "Machine") + ";" + [Environment]::GetEnvironmentVariable("PATH", "User")
    $pm2Exe = (Get-Command pm2.cmd -ErrorAction SilentlyContinue).Source
    if (-not $pm2Exe) {
        Write-Host "[start-pm2] ERROR: PM2 install failed." -ForegroundColor Red
        exit 1
    }
} else {
    Write-Step "PM2 found: $(& $pm2Exe --version)"
}

Set-Location $ProjectDir

# 3) Install pm2-logrotate module (idempotent)
$modules = & $pm2Exe list 2>$null
if ($modules -notmatch "pm2-logrotate") {
    Write-Step "Installing pm2-logrotate module..."
    & $pm2Exe install pm2-logrotate
}

# Configure log rotation
Write-Step "Configuring pm2-logrotate (10MB / 5 files / compressed)..."
& $pm2Exe set pm2-logrotate:max_size 10M
& $pm2Exe set pm2-logrotate:retain 5
& $pm2Exe set pm2-logrotate:compress true
& $pm2Exe set pm2-logrotate:dateFormat YYYY-MM-DD_HH-mm-ss
& $pm2Exe set pm2-logrotate:workerInterval 30
& $pm2Exe set pm2-logrotate:rotateInterval "0 * * * *"

# 4) Start (or reload) the ecosystem
Write-Step "Starting ecosystem.config.js..."
& $pm2Exe startOrReload ecosystem.config.js --update-env

# 5) Persist the process list
Write-Step "Saving PM2 process list..."
& $pm2Exe save

# 6) pm2-startup is not available on Windows. Provide guidance.
Write-Warn2 "pm2-startup is not supported on Windows."
Write-Host "  To auto-respawn on boot, use scripts/windows/install-service.ps1 instead." -ForegroundColor White
Write-Host "  Or create a Scheduled Task that runs 'pm2 resurrect' at logon." -ForegroundColor White

Write-Host ""
Write-Ok "Done. PM2 status:"
& $pm2Exe list

Write-Host ""
Write-Host "Useful commands:" -ForegroundColor White
Write-Host "  pm2 logs                # tail all logs"
Write-Host "  pm2 logs finex-web      # tail web only"
Write-Host "  pm2 restart finex-web   # restart web"
Write-Host "  pm2 stop all            # stop everything"
Write-Host "  pm2 monit               # live monitor"
