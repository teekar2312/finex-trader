# ============================================================
#  FINEX Indonesia Trader - NSSM (Non-Sucking Service Manager) installer
#  Downloads NSSM if not present and installs it to C:\nssm
# ============================================================
#Requires -Version 5.0
[CmdletBinding()]
param(
    [string]$InstallDir = "C:\nssm",
    [string]$NssmVersion = "2.24",
    [string]$DownloadBase = "https://nssm.cc/release/nssm-$($NssmVersion).zip"
)

$ErrorActionPreference = "Stop"

function Write-Step([string]$msg) {
    Write-Host "[install-nssm] $msg" -ForegroundColor Cyan
}

function Test-Administrator {
    $current = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($current)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (-not (Test-Administrator)) {
    Write-Host "[install-nssm] ERROR: This script must be run as Administrator." -ForegroundColor Red
    Write-Host "  Right-click PowerShell -> Run as Administrator, then re-run." -ForegroundColor Yellow
    exit 1
}

$nssmExe = Join-Path $InstallDir "nssm.exe"
if (Test-Path $nssmExe) {
    Write-Step "NSSM already present at $nssmExe"
    & $nssmExe version
    exit 0
}

Write-Step "Creating install directory: $InstallDir"
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

$tempZip = Join-Path $env:TEMP "nssm-$NssmVersion.zip"
Write-Step "Downloading NSSM $NssmVersion from $DownloadBase ..."
try {
    Invoke-WebRequest -Uri $DownloadBase -OutFile $tempZip -UseBasicParsing
} catch {
    Write-Host "[install-nssm] ERROR: Download failed: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}

Write-Step "Extracting NSSM archive..."
$extractRoot = Join-Path $env:TEMP "nssm-extract-$NssmVersion"
if (Test-Path $extractRoot) { Remove-Item $extractRoot -Recurse -Force }
Expand-Archive -Path $tempZip -DestinationPath $extractRoot -Force

# NSSM archive layout: nssm-<ver>\win64\nssm.exe
$candidates = @(
    Join-Path $extractRoot "nssm-$NssmVersion\win64\nssm.exe",
    Join-Path $extractRoot "nssm-$NssmVersion\win32\nssm.exe"
)
$src = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $src) {
    # Fallback: search recursively
    $src = Get-ChildItem -Path $extractRoot -Filter "nssm.exe" -Recurse | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $src) {
    Write-Host "[install-nssm] ERROR: nssm.exe not found in archive." -ForegroundColor Red
    exit 1
}

Copy-Item -Path $src -Destination $nssmExe -Force
Remove-Item $tempZip -Force -ErrorAction SilentlyContinue
Remove-Item $extractRoot -Recurse -Force -ErrorAction SilentlyContinue

# Add to PATH (machine) if not present
$path = [Environment]::GetEnvironmentVariable("PATH", "Machine")
if ($path -notlike "*$InstallDir*") {
    Write-Step "Adding $InstallDir to system PATH"
    [Environment]::SetEnvironmentVariable("PATH", "$path;$InstallDir", "Machine")
    $env:PATH = "$env:PATH;$InstallDir"
}

Write-Step "NSSM installed successfully at $nssmExe"
& $nssmExe version
Write-Host ""
Write-Host "Done. You can now run install-service.ps1 to install the FINEX services." -ForegroundColor Green
