# ============================================================
#  FINEX Indonesia Trader - Windows Service installer
#  Installs both the Next.js web app and Python MT5 bridge as
#  Windows Services via NSSM with auto-restart on failure.
# ============================================================
#Requires -Version 5.0
[CmdletBinding()]
param(
    [string]$ProjectDir = (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)),
    [string]$InstallDir = "C:\nssm",
    [string]$LogsDir    = "C:\finex-trader\logs",
    [string]$WebServiceName   = "FinexTraderWeb",
    [string]$BridgeServiceName = "FinexTraderBridge",
    [string]$RunAs = "LocalSystem",
    [string]$RunAsPassword,
    [switch]$UseEnvCreds
)

$ErrorActionPreference = "Stop"

function Write-Step([string]$msg) { Write-Host "[install-service] $msg" -ForegroundColor Cyan }
function Write-Ok([string]$msg)   { Write-Host "[install-service] $msg" -ForegroundColor Green }
function Write-Warn2([string]$msg){ Write-Host "[install-service] $msg" -ForegroundColor Yellow }

function Test-Administrator {
    $current = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($current)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (-not (Test-Administrator)) {
    Write-Host "[install-service] ERROR: Run this script as Administrator." -ForegroundColor Red
    Write-Host "  Right-click PowerShell -> Run as Administrator, then re-run." -ForegroundColor Yellow
    exit 1
}

# 1) Ensure NSSM is installed
$nssmExe = Join-Path $InstallDir "nssm.exe"
if (-not (Test-Path $nssmExe)) {
    Write-Step "NSSM not found at $nssmExe. Running install-nssm.ps1 first..."
    & (Join-Path $PSScriptRoot "install-nssm.ps1") -InstallDir $InstallDir
    if (-not (Test-Path $nssmExe)) {
        Write-Host "[install-service] ERROR: NSSM install failed. Aborting." -ForegroundColor Red
        exit 1
    }
}

# 2) Resolve project paths
if (-not (Test-Path $ProjectDir)) {
    Write-Host "[install-service] ERROR: Project directory not found: $ProjectDir" -ForegroundColor Red
    exit 1
}
$bridgeDir = Join-Path $ProjectDir "bridge"
$envFile = Join-Path $ProjectDir ".env.local"

# 3) Ensure logs directory exists
New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null

# 4) Determine Node and Python binaries
$nodeExe = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $nodeExe) {
    Write-Host "[install-service] ERROR: node not found in PATH. Install Node.js 20+." -ForegroundColor Red
    exit 1
}
$pythonExe = (Get-Command python -ErrorAction SilentlyContinue).Source
if (-not $pythonExe) {
    Write-Host "[install-service] ERROR: python not found in PATH. Install Python 3.10+." -ForegroundColor Red
    exit 1
}
$npmExe = (Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
if (-not $npmExe) {
    Write-Host "[install-service] ERROR: npm not found in PATH." -ForegroundColor Red
    exit 1
}

# 5) Determine run-as account
if ($UseEnvCreds -and -not $RunAsPassword) {
    $RunAsPassword = $env:SERVICE_PASSWORD
    $RunAs = $env:SERVICE_USER
}
if ($RunAs -ne "LocalSystem" -and -not $RunAsPassword) {
    $cred = Get-Credential -UserName $RunAs -Message "Enter credentials for the Windows service account"
    if (-not $cred) {
        Write-Warn2 "No credentials provided. Falling back to LocalSystem."
        $RunAs = "LocalSystem"
    } else {
        $RunAs = $cred.UserName
        $RunAsPassword = $cred.GetNetworkCredential().Password
    }
}

# 6) Determine web app start command. Prefer a built .next/standalone,
#    fall back to `npm run start` (which runs the start script).
$standaloneServer = Join-Path $ProjectDir ".next\standalone\server.js"
if (Test-Path $standaloneServer) {
    $webAppPath = $standaloneServer
    $webAppArgs = ""
    $webAppDir = $ProjectDir
} else {
    Write-Warn2 ".next\standalone\server.js not found. Using 'npm run start' instead."
    Write-Warn2 "  Run 'npm run build' first to enable standalone output."
    $webAppPath = $npmExe
    $webAppArgs = "run start"
    $webAppDir = $ProjectDir
}

# 7) Bridge start command (use the .bat launcher; NSSM will track uvicorn)
$bridgeBat = Join-Path $bridgeDir "start_bridge.bat"
if (-not (Test-Path $bridgeBat)) {
    Write-Host "[install-service] ERROR: start_bridge.bat not found at $bridgeBat" -ForegroundColor Red
    exit 1
}
$bridgeAppPath = "cmd.exe"
$bridgeArgs = "/c `"$bridgeBat`""

# ------------------------------------------------------------
# Helper: install (or reconfigure) a single service
# ------------------------------------------------------------
function Install-FinexService {
    param(
        [string]$Name,
        [string]$AppPath,
        [string]$AppArgs,
        [string]$AppDir,
        [string]$LogFile
    )

    Write-Step "Installing service: $Name"
    $existing = Get-Service -Name $Name -ErrorAction SilentlyContinue
    if ($existing) {
        Write-Warn2 "Service $Name already exists. Stopping and reconfiguring."
        if ($existing.Status -eq "Running") {
            Stop-Service -Name $Name -Force -ErrorAction SilentlyContinue
            Start-Sleep -Seconds 2
        }
        # Remove and recreate to ensure clean config
        & $nssmExe remove $Name confirm
        Start-Sleep -Seconds 1
    }

    & $nssmExe install $Name $AppPath $AppArgs | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[install-service] ERROR: nssm install failed for $Name (exit $LASTEXITCODE)" -ForegroundColor Red
        exit 1
    }

    & $nssmExe set $Name AppDirectory $AppDir | Out-Null
    & $nssmExe set $Name AppStdout $LogFile | Out-Null
    & $nssmExe set $Name AppStderr $LogFile | Out-Null
    & $nssmExe set $Name AppStdoutCreationDisposition 4 | Out-Null  # append
    & $nssmExe set $Name AppStderrCreationDisposition 4  | Out-Null # append
    & $nssmExe set $Name AppRotateFiles 1 | Out-Null
    & $nssmExe set $Name AppRotateOnline 1 | Out-Null
    & $nssmExe set $Name AppRotateBytes 10485760 | Out-Null  # 10 MB rotation

    # Start type: Automatic (Delayed Start) - Windows boot performance + auto-up
    & $nssmExe set $Name Start SERVICE_DELAYED_AUTO_START | Out-Null

    # Restart policy: Restart=always with 10s cooldown
    & $nssmExe set $Name AppRestartDelay 10000 | Out-Null
    & $nssmExe set $Name AppThrottle 10000 | Out-Null
    & $nssmExe set $Name AppExit Default Restart | Out-Null
    & $nssmExe set $Name AppRestartPreemptThrottle 0 | Out-Null

    # Optional: pause throttle so the service doesn't suspend after rapid restarts
    & $nssmExe set $Name AppStopMethodSkip 0 | Out-Null
    & $nssmExe set $Name AppStopMethodConsole 5000 | Out-Null

    # Run-as account
    if ($RunAs -eq "LocalSystem") {
        & $nssmExe set $Name ObjectName LocalSystem | Out-Null
    } else {
        & $nssmExe set $Name ObjectName $RunAs $RunAsPassword | Out-Null
    }

    # Pass through project env file (if present) so DATABASE_URL etc. are available.
    if (Test-Path $envFile) {
        Get-Content $envFile | ForEach-Object {
            $line = $_.Trim()
            if (-not $line -or $line.StartsWith("#")) { return }
            $idx = $line.IndexOf("=")
            if ($idx -le 0) { return }
            $key = $line.Substring(0, $idx).Trim().Trim('"')
            $val = $line.Substring($idx + 1).Trim().Trim('"')
            if ($key -and $val) {
                & $nssmExe set $Name AppEnvironmentExtra "$key=$val" | Out-Null
            }
        }
    }

    # Common service env
    & $nssmExe set $Name AppEnvironmentExtra "NODE_ENV=production" | Out-Null
    & $nssmExe set $Name AppEnvironmentExtra "PORT=3000" | Out-Null

    Write-Ok "Service $Name installed and configured."
}

# 8) Install both services
$webLog = Join-Path $LogsDir "web-service.log"
$bridgeLog = Join-Path $LogsDir "bridge-service.log"

Install-FinexService -Name $WebServiceName `
    -AppPath $webAppPath -AppArgs $webAppArgs -AppDir $webAppDir -LogFile $webLog

Install-FinexService -Name $BridgeServiceName `
    -AppPath $bridgeAppPath -AppArgs $bridgeArgs -AppDir $bridgeDir -LogFile $bridgeLog

# 9) Start both services
Write-Step "Starting services..."
Start-Service -Name $WebServiceName -ErrorAction SilentlyContinue
Start-Service -Name $BridgeServiceName -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2

Get-Service -Name $WebServiceName, $BridgeServiceName | Format-Table Name, Status, StartType -AutoSize

Write-Ok "Installation complete."
Write-Host ""
Write-Host "Service names:" -ForegroundColor White
Write-Host "  Web:    $WebServiceName"
Write-Host "  Bridge: $BridgeServiceName"
Write-Host "Logs:"
Write-Host "  Web:    $webLog"
Write-Host "  Bridge: $bridgeLog"
Write-Host ""
Write-Host "Manage with:" -ForegroundColor White
Write-Host "  Start-Service $WebServiceName,$BridgeServiceName"
Write-Host "  Stop-Service  $WebServiceName,$BridgeServiceName"
Write-Host "  Get-Service   $WebServiceName,$BridgeServiceName"
Write-Host "  nssm edit     $WebServiceName   # opens NSSM GUI"
