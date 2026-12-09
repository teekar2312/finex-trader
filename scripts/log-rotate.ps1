# ============================================================
#  FINEX Indonesia Trader - Log rotation (Windows)
#  - Compresses logs older than 7 days (zip)
#  - Deletes logs older than 30 days
#  - Keeps dev.log under 10MB (truncate if larger, keep last 1000 lines)
#
#  Task Scheduler example (daily at 03:15):
#    schtasks /create /tn "FinexTraderLogRotate" /tr "powershell -File C:\path\to\log-rotate.ps1" /sc daily /st 03:15 /rl HIGHEST
# ============================================================
#Requires -Version 5.0
[CmdletBinding()]
param(
    [string]$ProjectDir = (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)),
    [int]$CompressAgeDays = 7,
    [int]$DeleteAgeDays = 30,
    [long]$MaxDevLogBytes = 10485760  # 10 MB
)

$ErrorActionPreference = "Stop"

function Write-Step([string]$msg) { Write-Host "[log-rotate] $msg" }

$LogsDir = Join-Path $ProjectDir "logs"
$DevLog = Join-Path $ProjectDir "dev.log"
$ServerLog = Join-Path $ProjectDir "server.log"
$CompressCutoff = (Get-Date).AddDays(-$CompressAgeDays)
$DeleteCutoff = (Get-Date).AddDays(-$DeleteAgeDays)

if (-not (Test-Path $LogsDir)) {
    New-Item -ItemType Directory -Force -Path $LogsDir | Out-Null
}

# 1) Compress logs older than $CompressAgeDays (zip)
Write-Step "Compressing logs older than $CompressAgeDays days in $LogsDir ..."
Get-ChildItem -Path $LogsDir -Recurse -File -ErrorAction SilentlyContinue |
    Where-Object {
        ($_.Name -match '\.(log|out|err)$') -and
        ($_.LastWriteTime -lt $CompressCutoff) -and
        ($_.Name -notmatch '\.(zip|gz)$')
    } |
    ForEach-Object {
        $file = $_
        $zipPath = $file.FullName + ".zip"
        Write-Step "zip $($file.FullName)"
        try {
            Compress-Archive -Path $file.FullName -DestinationPath $zipPath -Force -ErrorAction Stop
            Remove-Item -Path $file.FullName -Force -ErrorAction SilentlyContinue
        } catch {
            Write-Step "WARN: zip failed for $($file.FullName): $($_.Exception.Message)"
        }
    }

# 2) Delete logs older than $DeleteAgeDays (compressed or not)
Write-Step "Deleting logs older than $DeleteAgeDays days in $LogsDir ..."
Get-ChildItem -Path $LogsDir -Recurse -File -ErrorAction SilentlyContinue |
    Where-Object {
        ($_.Name -match '\.(log|out|err|zip|gz)$') -and
        ($_.LastWriteTime -lt $DeleteCutoff)
    } |
    ForEach-Object {
        Write-Step "rm $($_.FullName)"
        Remove-Item -Path $_.FullName -Force -ErrorAction SilentlyContinue
    }

# 3) Truncate dev.log / server.log if larger than 10MB (keep last 1000 lines)
function Truncate-File {
    param([string]$Path, [long]$MaxBytes, [int]$KeepLines = 1000)
    if (-not (Test-Path $Path)) { return }
    $size = (Get-Item $Path).Length
    if ($size -gt $MaxBytes) {
        Write-Step "Truncating $Path (size=$size B > $MaxBytes B). Keeping last $KeepLines lines."
        try {
            $lines = Get-Content -Path $Path -Tail $KeepLines -ErrorAction Stop
            $tmp = "$Path.truncated.tmp"
            Set-Content -Path $tmp -Value $lines -Encoding UTF8
            Move-Item -Path $tmp -Destination $Path -Force
        } catch {
            Write-Step "WARN: truncate failed for $Path: $($_.Exception.Message)"
        }
    }
}

Truncate-File -Path $DevLog    -MaxBytes $MaxDevLogBytes -KeepLines 1000
Truncate-File -Path $ServerLog -MaxBytes $MaxDevLogBytes -KeepLines 1000

Write-Step "Done."
