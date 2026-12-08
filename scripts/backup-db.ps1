# ============================================================
#  FINEX Indonesia Trader - SQLite DB backup (Windows)
#  - Stops the web app service if available (or uses online backup)
#  - Copies db\custom.db to backups\custom-YYYY-MM-DD-HHMM.db
#  - Keeps the last 30 backups (deletes older)
#  - Verifies backup integrity via sqlite3 PRAGMA integrity_check
#    (falls back to a file-size sanity check if sqlite3 is absent)
#  - Logs to backups\backup.log
#
#  Task Scheduler example (daily at 02:30):
#    schtasks /create /tn "FinexTraderBackup" /tr "powershell -File C:\path\to\backup-db.ps1" /sc daily /st 02:30 /rl HIGHEST
#
#  Optional cloud upload: search for the TODO block at the bottom.
# ============================================================
#Requires -Version 5.0
[CmdletBinding()]
param(
    [string]$ProjectDir = (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)),
    [int]$MaxBackups = 30
)

$ErrorActionPreference = "Stop"

function Write-Log([string]$msg) {
    $ts = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    $line = "[$ts] $msg"
    Write-Host $line
    Add-Content -Path $script:LogFile -Value $line -ErrorAction SilentlyContinue
}

$DbPath = Join-Path $ProjectDir "db\custom.db"
$BackupDir = Join-Path $ProjectDir "backups"
$LogFile = Join-Path $BackupDir "backup.log"
$Timestamp = (Get-Date).ToString("yyyy-MM-dd-HHmm")
$BackupFile = Join-Path $BackupDir "custom-$Timestamp.db"

if (-not (Test-Path $BackupDir)) {
    New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
}

Write-Log "=== Backup start ==="

# 1) Verify source DB exists
if (-not (Test-Path $DbPath)) {
    Write-Log "ERROR: source DB not found at $DbPath"
    exit 1
}

# 2) Stop the web service (NSSM or PM2) if running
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

if (-not $StoppedVia) {
    Write-Log "WARN: no running service detected. Attempting SQLite online backup."
}

# 3) Perform the backup. Prefer sqlite3 .backup (online, transaction-safe).
$sqliteExe = (Get-Command sqlite3 -ErrorAction SilentlyContinue).Source
if ($sqliteExe) {
    Write-Log "Using sqlite3 .backup (online, transaction-safe)..."
    & $sqliteExe $DbPath ".backup `"$BackupFile`""
    if ($LASTEXITCODE -eq 0 -and (Test-Path $BackupFile)) {
        Write-Log "sqlite3 .backup OK -> $BackupFile"
    } else {
        Write-Log "sqlite3 .backup failed; falling back to Copy-Item"
        Copy-Item -Path $DbPath -Destination $BackupFile -Force
    }
} else {
    Write-Log "sqlite3 not available; using Copy-Item (brief race risk if service is still running)."
    Copy-Item -Path $DbPath -Destination $BackupFile -Force
}

# 4) Restart the web service if we stopped it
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

# 5) Verify backup integrity
if ($sqliteExe) {
    Write-Log "Running PRAGMA integrity_check on backup..."
    $integrity = (& $sqliteExe $BackupFile "PRAGMA integrity_check;" 2>$null) -join "`n"
    if ($integrity -eq "ok") {
        Write-Log "Integrity check: OK"
    } else {
        Write-Log "ERROR: integrity check failed: $integrity"
        Write-Log "Removing corrupt backup."
        Remove-Item -Path $BackupFile -Force -ErrorAction SilentlyContinue
        exit 1
    }
} else {
    # Fallback: file-size sanity check
    if (-not (Test-Path $BackupFile)) {
        Write-Log "ERROR: backup file was not created."
        exit 1
    }
    $srcSize = (Get-Item $DbPath).Length
    $bkSize = (Get-Item $BackupFile).Length
    if ($bkSize -lt 1024) {
        Write-Log "ERROR: backup file is too small ($bkSize bytes) - likely corrupt."
        Remove-Item -Path $BackupFile -Force -ErrorAction SilentlyContinue
        exit 1
    }
    if ($srcSize -gt 0 -and $bkSize -lt ($srcSize * 0.9)) {
        Write-Log "ERROR: backup size $bkSize < 90% of source $srcSize - likely incomplete."
        Remove-Item -Path $BackupFile -Force -ErrorAction SilentlyContinue
        exit 1
    }
    Write-Log "File-size sanity check: OK ($bkSize bytes)"
}

# 6) Rotate: keep only the last $MaxBackups backups
Write-Log "Pruning backups older than the most recent $MaxBackups..."
Get-ChildItem -Path $BackupDir -Filter "custom-*.db" |
    Sort-Object LastWriteTime -Descending |
    Select-Object -Skip $MaxBackups |
    ForEach-Object {
        Write-Log "Deleting old backup: $($_.FullName)"
        Remove-Item -Path $_.FullName -Force -ErrorAction SilentlyContinue
    }

Write-Log "=== Backup complete: $BackupFile ==="

# ============================================================
# TODO (optional cloud upload):
# Uncomment + fill in your bucket/path to enable S3 sync.
#
#   $awsExe = (Get-Command aws -ErrorAction SilentlyContinue).Source
#   if ($awsExe) {
#     $S3Bucket = "your-bucket/finex-trader-backups"
#     Write-Log "Uploading to s3://$S3Bucket/..."
#     & $awsExe s3 cp $BackupFile "s3://$S3Bucket/$(Split-Path -Leaf $BackupFile)" --sse AES256 --no-progress
#   }
#
# Google Drive (via rclone):
#   $rcloneExe = (Get-Command rclone -ErrorAction SilentlyContinue).Source
#   if ($rcloneExe) {
#     Write-Log "Uploading to Google Drive..."
#     & $rcloneExe copy $BackupFile "gdrive:finex-trader-backups/" --progress
#   }
# ============================================================
