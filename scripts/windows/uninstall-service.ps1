# ============================================================
#  FINEX Indonesia Trader - Windows Service uninstaller
#  Stops and removes both the Web and Bridge Windows Services.
# ============================================================
#Requires -Version 5.0
[CmdletBinding()]
param(
    [string]$InstallDir = "C:\nssm",
    [string]$WebServiceName   = "FinexTraderWeb",
    [string]$BridgeServiceName = "FinexTraderBridge",
    [switch]$KeepLogs
)

$ErrorActionPreference = "Stop"

function Write-Step([string]$msg) { Write-Host "[uninstall-service] $msg" -ForegroundColor Cyan }
function Write-Ok([string]$msg)   { Write-Host "[uninstall-service] $msg" -ForegroundColor Green }
function Write-Warn2([string]$msg){ Write-Host "[uninstall-service] $msg" -ForegroundColor Yellow }

function Test-Administrator {
    $current = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($current)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (-not (Test-Administrator)) {
    Write-Host "[uninstall-service] ERROR: Run this script as Administrator." -ForegroundColor Red
    exit 1
}

$nssmExe = Join-Path $InstallDir "nssm.exe"
$hasNssm = Test-Path $nssmExe

function Remove-FinexService {
    param([string]$Name)
    $svc = Get-Service -Name $Name -ErrorAction SilentlyContinue
    if (-not $svc) {
        Write-Warn2 "Service '$Name' is not installed. Skipping."
        return
    }
    Write-Step "Stopping service: $Name"
    if ($svc.Status -eq "Running") {
        Stop-Service -Name $Name -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 2
    }
    Write-Step "Removing service: $Name"
    if ($hasNssm) {
        & $nssmExe remove $Name confirm
        if ($LASTEXITCODE -ne 0) {
            Write-Warn2 "NSSM remove returned exit $LASTEXITCODE for $Name. Trying sc.exe..."
            sc.exe delete $Name | Out-Null
        }
    } else {
        sc.exe delete $Name | Out-Null
    }
    Start-Sleep -Seconds 1
    Write-Ok "Service '$Name' removed."
}

Remove-FinexService -Name $WebServiceName
Remove-FinexService -Name $BridgeServiceName

# Optional: clean up logs directory
if (-not $KeepLogs) {
    $logsDir = "C:\finex-trader\logs"
    if (Test-Path $logsDir) {
        Write-Step "Removing logs directory: $logsDir"
        Remove-Item $logsDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}

Write-Ok "Uninstall complete."
Write-Host ""
Write-Host "Note: NSSM remains installed at $InstallDir. Remove manually if no longer needed:" -ForegroundColor White
Write-Host "  Remove-Item '$InstallDir' -Recurse -Force"
