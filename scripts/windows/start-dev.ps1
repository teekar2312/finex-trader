# ============================================================
#  FINEX Indonesia Trader - Dev launcher (Windows)
#  Starts both the Next.js web app (npm run dev) and the Python
#  MT5 bridge (start_bridge.bat) in separate console windows for
#  local development.
# ============================================================
#Requires -Version 5.0
[CmdletBinding()]
param(
    [string]$ProjectDir = (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path))
)

$ErrorActionPreference = "Stop"

function Write-Step([string]$msg) { Write-Host "[start-dev] $msg" -ForegroundColor Cyan }

if (-not (Test-Path $ProjectDir)) {
    Write-Host "[start-dev] ERROR: Project directory not found: $ProjectDir" -ForegroundColor Red
    exit 1
}

$bridgeDir = Join-Path $ProjectDir "bridge"
$bridgeBat = Join-Path $bridgeDir "start_bridge.bat"
if (-not (Test-Path $bridgeBat)) {
    Write-Host "[start-dev] WARN: start_bridge.bat not found at $bridgeBat" -ForegroundColor Yellow
    Write-Host "  The bridge window will open but may fail. Create start_bridge.bat first." -ForegroundColor Yellow
}

$nodeExe = (Get-Command node -ErrorAction SilentlyContinue).Source
$npmExe = (Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
$pythonExe = (Get-Command python -ErrorAction SilentlyContinue).Source

if (-not $nodeExe -or -not $npmExe) {
    Write-Host "[start-dev] ERROR: node / npm not found in PATH. Install Node.js 20+." -ForegroundColor Red
    exit 1
}
if (-not $pythonExe) {
    Write-Host "[start-dev] WARN: python not found in PATH. Bridge window may fail." -ForegroundColor Yellow
}

Write-Step "Launching dev environment for: $ProjectDir"
Write-Step "  Web:    npm run dev   (port 3000)"
Write-Step "  Bridge: start_bridge.bat  (port 8787)"
Write-Host ""

# Start the web dev server in a new console window.
$webCmd = "cd /d `"$ProjectDir`" && title FINEX-Web-Dev && npm run dev"
Start-Process -FilePath "cmd.exe" -ArgumentList "/k", $webCmd -WindowStyle Normal

Start-Sleep -Seconds 1

# Start the bridge in a second console window.
if (Test-Path $bridgeBat) {
    $bridgeCmd = "cd /d `"$bridgeDir`" && title FINEX-Bridge-Dev && call start_bridge.bat"
    Start-Process -FilePath "cmd.exe" -ArgumentList "/k", $bridgeCmd -WindowStyle Normal
} else {
    Write-Host "[start-dev] Skipping bridge window (start_bridge.bat missing)." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "Done. Two console windows should now be open:" -ForegroundColor Green
Write-Host "  1. FINEX-Web-Dev    -> Next.js dev server at http://localhost:3000"
Write-Host "  2. FINEX-Bridge-Dev -> Python MT5 bridge at http://localhost:8787"
Write-Host ""
Write-Host "Close each window (or press Ctrl+C) to stop that service." -ForegroundColor White
