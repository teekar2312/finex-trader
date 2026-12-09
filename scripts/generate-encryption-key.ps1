# ============================================================
#  FINEX Indonesia Trader - ENCRYPTION_KEY generator (Windows)
#  Generates a secure 32-character random string suitable for
#  use as ENCRYPTION_KEY in .env.local (AES-256-GCM keying).
#
#  IMPORTANT: Do NOT change ENCRYPTION_KEY after the first run.
#  All encrypted data (MT5 password, API keys, Telegram token)
#  is sealed with this key. Changing it will make all previously
#  encrypted values unreadable.
# ============================================================
#Requires -Version 5.0
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

# Generate 24 random bytes, base64-encode, strip non-alphanumeric, take 32 chars.
$bytes = New-Object byte[] 24
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$b64 = [Convert]::ToBase64String($bytes)
# Remove +, /, = so the key is URL-safe in env files
$key = ($b64 -replace '[+/=]', '').Substring(0, 32)

if ($key.Length -ne 32) {
    Write-Host "ERROR: generated key has length $($key.Length), expected 32" -ForegroundColor Red
    exit 1
}

Write-Host ""
Write-Host "============================================================"
Write-Host " FINEX Indonesia Trader - ENCRYPTION_KEY"
Write-Host "============================================================"
Write-Host ""
Write-Host "Add this to your .env.local file:"
Write-Host ""
Write-Host "  ENCRYPTION_KEY=$key"
Write-Host ""
Write-Host "------------------------------------------------------------"
Write-Host " WARNING: Do NOT change this value after the first run."
Write-Host "          All encrypted data (MT5 password, API keys, etc.)"
Write-Host "          is sealed with this key. Changing it will make all"
Write-Host "          previously encrypted values UNREADABLE."
Write-Host ""
Write-Host "          Back up this key somewhere safe (password manager,"
Write-Host "          offline USB). If you lose it, you cannot decrypt"
Write-Host "          existing secrets."
Write-Host "------------------------------------------------------------"
Write-Host ""
Write-Host "To set it in the current shell (PowerShell):"
Write-Host "  `$env:ENCRYPTION_KEY = `"$key`""
Write-Host ""
Write-Host "============================================================"
Write-Host ""
