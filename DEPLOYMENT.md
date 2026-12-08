# Deployment Guide — FINEX Indonesia Trader

Panduan lengkap untuk men-deploy aplikasi trading forex real-account di Windows 11 untuk produksi.

## Prasyarat

### Software yang Harus Diinstall

1. **Node.js 20+** — https://nodejs.org/ (pilih LTS)
2. **Python 3.10+ (64-bit)** — https://www.python.org/downloads/windows/
   - Saat install, centang "Add Python to PATH"
3. **MetaTrader 5** terminal dari FINEX Indonesia
   - Login sekali secara manual untuk simpan credentials
   - Catat: login number, password, server name (e.g. "Finex-indo")
4. **VS Code** (opsional, untuk editing) — https://code.visualstudio.com/
5. **Git** — https://git-scm.com/download/win
6. **NSSM** (untuk Windows Service) — install otomatis via script kita

### Hardware Minimum
- CPU: Dual-core 2.0 GHz
- RAM: 4 GB (8 GB recommended untuk Ollama lokal)
- Disk: 5 GB free
- Internet: Stabil, latency < 100ms ke broker

---

## Langkah 1: Clone Repository

```powershell
git clone https://github.com/teekar2312/finex-trader.git
cd finex-trader
code .  # buka di VS Code
```

---

## Langkah 2: Generate ENCRYPTION_KEY (WAJIB sebelum first run)

**Penting:** Jangan pakai default key dari `.env.local.example`. Generate key sendiri.

```powershell
# Jalankan script generator
powershell -ExecutionPolicy Bypass -File scripts\generate-encryption-key.ps1
```

Atau manual di PowerShell:
```powershell
# Generate 32-char random string
-add-type -AssemblyName System.Web
[System.Web.Security.Membership]::GeneratePassword(32, 8)
```

**Catat key ini** — akan dimasukkan ke `.env.local`. **JANGAN diubah** setelah first run (data terenkripsi akan tidak terbaca).

---

## Langkah 3: Konfigurasi Environment

### 3a. Web App (.env.local)

```powershell
Copy-Item .env.local.example .env.local
notepad .env.local
```

Isi dengan nilai real Anda:

```env
# Database (relative path — portable)
DATABASE_URL="file:./db/custom.db"

# ENCRYPTION — paste key dari Langkah 2
ENCRYPTION_KEY="YOUR_GENERATED_32_CHAR_KEY_HERE"

# MT5 Bridge (Python FastAPI di Windows)
MT5_BRIDGE_URL="http://localhost:8787"
MT5_LOGIN="12345678"              # FINEX Indonesia login number
MT5_PASSWORD="your-real-password"
MT5_SERVER="Finex-indo"
MT5_PATH="C:\Program Files\Finex Indonesia MT5\terminal64.exe"

# AI Providers
GROQ_API_KEY="gsk_your_groq_key"
GROQ_DEFAULT_MODEL="llama-3.3-70b-versatile"
OLLAMA_URL="http://localhost:11434"
OLLAMA_DEFAULT_MODEL="llama3.1:8b"

# News
TIINGO_API_TOKEN="your-tiingo-token"

# Trading defaults
TRADING_MODE="manual"             # manual | semi-auto | full-auto
DISPLAY_MODE="compact"            # compact | dense | minimal
AUTO_CLOSE_SESSION_END="true"
DEFAULT_RISK_PERCENT="0.5"

# Production security
ALLOWED_ORIGINS="http://localhost:3000"
NODE_ENV="production"

# Optional: Sentry error tracking
SENTRY_DSN=""
```

### 3b. Python Bridge (bridge/.env)

```powershell
Copy-Item bridge\.env.example bridge\.env
notepad bridge\.env
```

Isi (sama dengan MT5 creds di atas):
```env
MT5_LOGIN=12345678
MT5_PASSWORD=your-real-password
MT5_SERVER=Finex-indo
MT5_PATH=C:\Program Files\Finex Indonesia MT5\terminal64.exe
ALLOWED_ORIGINS=http://localhost:3000
```

---

## Langkah 4: Install Dependencies

### Web App
```powershell
npm install
npx prisma generate
npx prisma db push
npm run db:seed
```

### Python Bridge
```powershell
cd bridge
pip install -r requirements.txt
cd ..
```

Atau biarkan `start_bridge.bat` yang auto-install dependencies.

---

## Langkah 5: Verifikasi Bridge Connection

### 5a. Start Bridge Manual (untuk testing pertama)

```powershell
cd bridge
start_bridge.bat
```

Biarkan window terbuka. Anda akan melihat log:
```
[bridge] Starting FINEX MT5 Bridge on port 8787...
[bridge] MetaTrader5 initialized
[bridge] Connected to server: Finex-indo
[bridge] Account: 12345678
```

### 5b. Test Bridge Endpoints

Buka PowerShell baru:
```powershell
# Test status
curl http://localhost:8787/status

# Test account info
curl http://localhost:8787/account

# Test positions
curl http://localhost:8787/positions

# Test tick
curl "http://localhost:8787/tick?symbol=XAUUSD"
```

Jika semua return `{"ok": true, ...}`, bridge berfungsi. Lanjut ke Langkah 6.

Jika error, lihat [Troubleshooting](#troubleshooting) di bawah.

---

## Langkah 6: Start Web App (Development Mode)

```powershell
npm run dev
```

Buka browser: http://localhost:3000

### Verifikasi UI:
1. Dashboard menampilkan: Watchlist, Session Clock, Chart, Order Form, Position Table
2. Topbar menunjukkan "MT5 Live" (green dot) dan Equity real
3. Klik "Launch & Connect MT5" jika belum connected
4. Buka Settings → isi API keys yang masih kosong
5. Set PIN di Settings → Security (untuk 2FA order execution)

---

## Langkah 7: Production Build Test

Sebelum install sebagai service, verifikasi production build:

```powershell
npm run build
npm start
```

Buka http://localhost:3000 — pastikan semua fitur bekerja (sama dengan dev mode tapi lebih cepat).

Jika ada error, fix sebelum lanjut. Jangan deploy build yang error.

---

## Langkah 8: Install sebagai Windows Service (Auto-start)

### Opsi A: NSSM (Recommended untuk Windows)

```powershell
# Install NSSM (sekali saja)
powershell -ExecutionPolicy Bypass -File scripts\windows\install-nssm.ps1

# Install services
powershell -ExecutionPolicy Bypass -File scripts\windows\install-service.ps1
```

Script ini akan:
- Install 2 Windows Services: `FinexTraderWeb` dan `FinexTraderBridge`
- Auto-start saat Windows boot (Delayed Start)
- Auto-restart jika crash (10 detik delay)
- Log ke `C:\finex-trader\logs\`

### Opsi B: PM2 (Cross-platform)

```powershell
# Install PM2 globally
npm install -g pm2 pm2-windows-startup

# Start ecosystem
npm run pm2:start

# Save process list untuk auto-respawn on reboot
pm2 save
pm2-startup install
```

### Verifikasi Services Berjalan

```powershell
# NSSM
sc query FinexTraderWeb
sc query FinexTraderBridge

# PM2
pm2 status
```

Buka http://localhost:3000 — pastikan app berjalan.

---

## Langkah 9: Setup Backup Otomatis

### Manual Backup (sekali)
```powershell
npm run db:backup
```

### Schedule Backup Harian via Task Scheduler

```powershell
# Buat scheduled task yang run setiap hari jam 02:00
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-ExecutionPolicy Bypass -File `"$PWD\scripts\backup-db.ps1`""
$trigger = New-ScheduledTaskTrigger -Daily -At 2AM
Register-ScheduledTask -TaskName "FinexTraderBackup" -Action $action -Trigger $trigger -Description "Daily backup of Finex Trader database"
```

Backup disimpan di `backups/custom-YYYY-MM-DD-HHMM.db`. Maksimal 30 backup (older auto-deleted).

---

## Langkah 10: Setup Log Rotation

```powershell
# Schedule log rotation weekly
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-ExecutionPolicy Bypass -File `"$PWD\scripts\log-rotate.ps1`""
$trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At 3AM
Register-ScheduledTask -TaskName "FinexTraderLogRotate" -Action $action -Trigger $trigger
```

Log older than 30 days akan dihapus. Log 7-30 hari di-compress.

---

## Langkah 11: (Opsional) Setup Sentry Error Tracking

1. Daftar di https://sentry.io/ (free tier OK)
2. Buat project baru → pilih "Node.js"
3. Copy DSN dari project settings
4. Tambahkan ke `.env.local`:
   ```env
   SENTRY_DSN="https://your-dsn@sentry.io/123"
   ```
5. Restart web app service

Error otomatis terkirim ke Sentry (dengan stack trace + context).

---

## Langkah 12: Testing dengan Akun Real (0.01 Lot)

**WAJIB sebelum trading dengan lot besar:**

### Minggu 1: Manual Trading Test
1. Buka http://localhost:3000
2. Set trading mode = **Manual**
3. Order BUY XAUUSD **0.01 lot** (minimal)
4. Verifikasi:
   - Order muncul di Position Table
   - SL/TP ter-set dengan benar
   - Modify SL/TP berfungsi
   - Partial close 50% berfungsi
   - Close All berfungsi
   - Trade tersimpan di DB (cek /api/trades)
5. Ulangi dengan SELL, EURUSD, GBPUSD, USDJPY
6. Test Kill Switch dengan posisi terbuka
7. Test PIN: set PIN, order tanpa PIN ditolak

### Minggu 2: Semi-Auto Test
1. Set trading mode = **Semi-Auto**
2. Klik "Ask AI" di Sinyal AI card
3. Verifikasi AI return signal (BUY/SELL/HOLD dengan confidence)
4. Klik "Confirm & Execute" pada signal non-HOLD
5. Verifikasi order ter-execute dengan parameter AI

### Minggu 3-4: Forward Test
- Lanjutkan trading 0.01 lot
- Catat: win rate, slippage, latency
- Jika konsisten profit, naikkan ke 0.05 lot
- Jika rugi, analisis dan jangan naikkan lot

---

## Monitoring & Maintenance

### Daily Check
- Buka http://localhost:3000 → pastikan dashboard normal
- Cek Logs view → pastikan tidak ada error berulang
- Cek equity → pastikan sesuai ekspektasi

### Weekly Check
- Jalankan `npm run db:backup` manual (selain auto-backup)
- Cek `backups/` folder → pastikan ada backup harian
- Cek log size → jika > 100MB, jalankan `scripts/log-rotate.ps1`
- Review trade history di Positions view → analisis performa

### Monthly Check
- Update dependencies: `npm audit`, `pip list --outdated`
- Update Windows
- Review dan rotate API keys (Groq, Tiingo) jika perlu
- Test disaster recovery (restore dari backup di mesin lain)

---

## Troubleshooting

### Bridge tidak bisa connect ke MT5

**Gejala:** `curl http://localhost:8787/status` return `connected: false`

**Solusi:**
1. Pastikan MT5 terminal sedang running dan logged in
2. Cek path MT5: `MT5_PATH` di `.env.local` harus benar
3. Cek login/password/server: harus sama dengan MT5 terminal
4. Restart bridge service
5. Lihat log bridge: `C:\finex-trader\logs\bridge-service.log`

### Web app tidak bisa connect ke bridge

**Gejala:** Dashboard menampilkan "MT5 Off" / "Bridge Disconnected"

**Solusi:**
1. Pastikan bridge running: `sc query FinexTraderBridge` (state: RUNNING)
2. Test manual: `curl http://localhost:8787/status`
3. Cek `MT5_BRIDGE_URL` di `.env.local` (harus `http://localhost:8787`)
4. Cek firewall Windows — allow port 8787 dan 3000

### Order ditolak dengan "Trading blocked"

**Kemungkinan penyebab:**
1. **Weekend** — trading diblokir Sabtu/Minggu UTC
2. **Outside session** — di luar jam sesi yang di-enable
3. **Daily stop hit** — loss harian melebihi 2%
4. **Weekly stop hit** — loss mingguan melebihi 5%
5. **Kill switch active** — cek topbar, ada badge merah
6. **PIN required** — masukkan PIN di form order

### Database corrupt

**Gejala:** App crash, error "database disk image is malformed"

**Solusi:**
1. Stop services: `sc stop FinexTraderWeb`, `sc stop FinexTraderBridge`
2. Restore dari backup terbaru:
   ```powershell
   npm run db:restore -- backups\custom-2026-12-08-0200.db
   ```
3. Start services: `sc start FinexTraderWeb`, `sc start FinexTraderBridge`

### Bridge crash berulang

**Gejala:** Bridge service stop-start terus menerus

**Solusi:**
1. Cek log: `C:\finex-trader\logs\bridge-service.log`
2. Common causes:
   - MT5 terminal tidak running → start MT5 manual
   - MetaTrader5 package not installed → `pip install MetaTrader5`
   - Python version salah (butuh 64-bit) → cek `python --version`
3. Jika persist, disable auto-restart sementara:
   ```powershell
   sc config FinexTraderBridge start= demand
   sc stop FinexTraderBridge
   ```
4. Start manual untuk debug: `cd bridge && python mt5_bridge.py`

---

## Disaster Recovery

### Skenario: App crash dengan posisi terbuka

1. **Jangan panik.** Posisi masih ada di broker (MT5), tidak hilang.
2. Buka MT5 terminal secara manual → cek tab "Trade" → lihat posisi
3. Jika perlu close darurat: klik kanan posisi di MT5 → "Close Position"
4. Restart app service: `sc start FinexTraderWeb`
5. Setelah app up, posisi akan sinkron otomatis dari broker
6. Jika tidak sinkron: klik "Refresh" di Position Table atau restart bridge

### Skenario: Komputer crash (power outage)

1. Nyalakan komputer
2. Services auto-start (jika installed dengan `start= auto`)
3. Tunggu 30-60 detik untuk full startup
4. Buka http://localhost:3000 → verifikasi
5. Cek posisi: mungkin ada SL/TP yang triggered saat downtime
6. Jika ada discrepancy, hubungi broker untuk konfirmasi

### Skenario: Database hilang/corrupt

1. Stop services
2. Cari backup terbaru di `backups/`
3. Restore: `npm run db:restore -- backups\custom-LATEST.db`
4. Start services
5. Verifikasi trade history ada
6. **Catatan:** Settings (API keys, dll) juga ada di DB — perlu re-configure jika backup lama

### Skenario: Akun broker di-hack / unauthorized access

1. **Segera** hubungi FINEX Indonesia untuk blok akun
2. Change password MT5
3. Update `.env.local` dengan password baru
4. Restart bridge service
5. Audit semua trade di DB: `curl http://localhost:3000/api/trades?status=CLOSED&limit=1000`
6. Jika ada trade mencurigakan, laporkan ke broker

---

## Security Checklist

- [ ] ENCRYPTION_KEY di-generate (bukan default)
- [ ] PIN set di Settings → Security
- [ ] ALLOWED_ORIGINS di-set (bukan `*`)
- [ ] Firewall: hanya port 3000 dan 8787 yang open untuk localhost
- [ ] Windows login dengan password kuat
- [ ] Auto-lock Windows setelah 15 menit idle
- [ ] Backup otomatis ter-schedule
- [ ] Sentry error tracking aktif (opsional tapi recommended)
- [ ] API keys (Groq, Tiingo) di-rotate setiap 3 bulan
- [ ] MT5 password di-change setiap 6 bulan

---

## Contact & Support

- **Repository:** https://github.com/teekar2312/finex-trader
- **Issues:** https://github.com/teekar2312/finex-trader/issues
- **Broker:** FINEX Indonesia support

---

## Changelog

| Version | Date | Changes |
|---------|------|---------|
| 1.0.0 | 2026-12-09 | Initial production release with 29 features, automated tests, Windows Service, backup, monitoring |
