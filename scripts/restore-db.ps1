# ============================================================
#  FINEX Indonesia Trader - SQLite DB restore (Windows)
#  Usage:
#    powershell -File scripts\restore-db.ps1 <backup-file>
#
#  - Prompts for confirmation before overwriting the live DB
#  - Stops services, replaces db\custom.db, restarts services
#  - Takes a pre-restore safety snapshot first
# ============================================================
#Requires -Version 5.0
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [string]$BackupFile,
    [string]$ProjectDir = (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path))
)

$ErrorActionPreference = "Stop"

function Write-Log([string]$msg) {
    $ts = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    $line = "[$ts] $msg"
    Write-Host $line
    Add-Content -Path $script:LogFile -Value $line -ErrorAction SilentlyContinue
}

$DbPath = Join-Path $ProjectDir "db\custom.db"
$DbJournal = Join-Path $ProjectDir "db\custom.db-journal"
$BackupDir = Join-Path $ProjectDir "backups"
$LogFile = Join-Path $BackupDir "restore.log"

# Resolve backup file (absolute or relative to backups dir)
if (-not (Test-Path $BackupFile)) {
    $candidate = Join-Path $BackupDir $BackupFile
    if (Test-Path $candidate) {
        $BackupFile = $candidate
    } else {
        Write-Host "ERROR: backup file not found: $BackupFile" -ForegroundColor Red
        exit 1
    }
}
$BackupFile = (Resolve-Path $BackupFile).Path

if (-not (Test-Path $BackupDir)) {
    New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
}

Write-Log "=== Restore start ==="
Write-Log "Backup file: $BackupFile"
Write-Log "Target DB:   $DbPath"

# 1) Verify the backup with sqlite3 if available
$sqliteExe = (Get-Command sqlite3 -ErrorAction SilentlyContinue).Source
if ($sqliteExe) {
    $integrity = (& $sqliteExe $BackupFile "PRAGMA integrity_check;" 2>$null) -join "`n"
    if ($integrity -ne "ok") {
        Write-Log "ERROR: backup integrity check failed: $integrity"
        Write-Log "Refusing to restore a corrupt backup."
        exit 1
    }
    Write-Log "Backup integrity: OK"
} else {
    Write-Log "WARN: sqlite3 not available; skipping integrity check."
}

# 2) Confirm with the user (skip if -NonInteractive is implied)
if ($Host.Name -eq "ConsoleHost") {
    Write-Host ""
    Write-Host "WARNING: this will OVERWRITE the live database at:" -ForegroundColor Yellow
    Write-Host "  $DbPath"
    Write-Host "with the contents of:" -ForegroundColor Yellow
    Write-Host "  $BackupFile"
    Write-Host ""
    Write-Host "A pre-restore snapshot will be saved to backups\ as a safety net."
    Write-Host ""
    $ans = Read-Host "Type RESTORE to continue"
    if ($ans -ne "RESTORE") {
        Write-Log "Aborted by user."
        exit 0
    }
}

# 3) Pre-restore safety snapshot
if (Test-Path $DbPath) {
    $preTs = (Get-Date).ToString("yyyy-MM-dd-HHmmss")
    $preFile = Join-Path $BackupDir "pre-restore-$preTs.db"
    Write-Log "Saving pre-restore snapshot -> $preFile"
    Copy-Item -Path $DbPath -Destination $preFile -Force
}

# 4) Stop services
$StoppedVia = ""
$webService = Get-Service -Name "FinexTraderWeb" -ErrorAction SilentlyContinue
if ($webService -and $webService.Status -eq "Running") {
    Write-Log "Stopping FinexTraderWeb service..."
    Stop-Service -Name "FinexTraderWeb" -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
    $StoppedVia = "service"
} elseif (Get-Command pm2 -ErrorAction SilentlyContinue) {
    $pm2List = (pm2 list 2>$null) -join "`n"
    if ($pm2List -match "finex-web") {
        Write-Log "Stopping PM2 finex-web process..."
        pm2 stop finex-web 2>$null | Out-Null
        $StoppedVia = "pm2"
    }
}

# 5) Replace the DB
Write-Log "Replacing $DbPath with $BackupFile"
if (Test-Path $DbJournal) {
    Remove-Item -Path $DbJournal -Force -ErrorAction SilentlyContinue
}
Copy-Item -Path $BackupFile -Destination $DbPath -Force

# 6) Restart services
switch ($StoppedVia) {
    "service" {
        Write-Log "Restarting FinexTraderWeb service..."
        Start-Service -Name "FinexTraderWeb" -ErrorAction SilentlyContinue
    }
    "pm2" {
        Write-Log "Restarting PM2 finex-web process..."
        pm2 start finex-web 2>$null | Out-Null
    }
}

Write-Log "=== Restore complete ==="
Write-Log "If anything looks wrong, restore the pre-restore snapshot from backups\."
