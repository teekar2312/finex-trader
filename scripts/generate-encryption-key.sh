#!/usr/bin/env bash
# ============================================================
#  FINEX Indonesia Trader - ENCRYPTION_KEY generator
#  Generates a secure 32-character random string suitable for
#  use as ENCRYPTION_KEY in .env.local (AES-256-GCM keying).
#
#  IMPORTANT: Do NOT change ENCRYPTION_KEY after the first run.
#  All encrypted data (MT5 password, API keys, Telegram token)
#  is sealed with this key. Changing it will make all previously
#  encrypted values unreadable.
# ============================================================
set -euo pipefail

gen_key() {
  # Generate 24 bytes of random data, base64-encode -> 32 chars (no padding).
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -base64 24 | tr -d '/+=' | tr -d '\n' | head -c 32
  elif command -v head >/dev/null 2>&1 && [ -c /dev/urandom ]; then
    head -c 24 /dev/urandom | base64 | tr -d '/+=' | tr -d '\n' | head -c 32
  elif command -v python3 >/dev/null 2>&1; then
    python3 -c "import secrets, base64; print(base64.b64encode(secrets.token_bytes(24)).decode().rstrip('=').replace('/','').replace('+','')[:32], end='')"
  else
    echo "ERROR: no source of randomness found (need openssl, /dev/urandom, or python3)" >&2
    exit 1
  fi
}

KEY="$(gen_key)"
if [ ${#KEY} -ne 32 ]; then
  echo "ERROR: generated key has length ${#KEY}, expected 32" >&2
  exit 1
fi

cat <<EOF

============================================================
 FINEX Indonesia Trader - ENCRYPTION_KEY
============================================================

Add this to your .env.local file:

  ENCRYPTION_KEY=$KEY

------------------------------------------------------------
 WARNING: Do NOT change this value after the first run.
          All encrypted data (MT5 password, API keys, etc.)
          is sealed with this key. Changing it will make all
          previously encrypted values UNREADABLE.

          Back up this key somewhere safe (password manager,
          offline USB). If you lose it, you cannot decrypt
          existing secrets.
------------------------------------------------------------

To set it in the current shell:
  export ENCRYPTION_KEY="$KEY"

============================================================

EOF
