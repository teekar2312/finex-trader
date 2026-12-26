# FINEX Indonesia Trader

A production-ready full-stack **forex trading platform** for the FINEX Indonesia broker — **REAL account only, no simulation**. Built with Next.js 16 (App Router), TypeScript, Prisma (SQLite), shadcn/ui, and a Python (FastAPI + MetaTrader5) bridge to MetaTrader 5.

> Designed for Windows 11 deployment with VS Code. The web app + Python MT5 bridge run on the Windows PC that hosts the FINEX Indonesia MT5 terminal.

---

## Features

- **Real account only** — clearly labelled in the UI; no demo/simulation path.
- **Session engine (UTC, displayed Asia/Jakarta GMT+7)**: Sydney 22-07, Tokyo 00-09, London 08-17, New York 13-22, with overlaps (Sydney-Tokyo 00-07, London-New York 13-17). No trading on weekends (UTC). Trades blocked outside active sessions with the reason shown.
- **Auto-close all positions** at session end / on weekend (configurable).
- **Auto-launch MT5** via the Python bridge.
- **3 display modes**: `compact` (default), `dense` (max data), `minimal` (spacious, focus). Switch in the topbar; density changes via CSS variables.
- **3 trading modes**: Manual, Semi-Auto (AI suggests, you confirm), Full-Auto (AI executes with all guards).
- **AI signals**: Groq (cloud) + Ollama (local) + Ensemble. Provider + model selectable per request; models manually editable.
- **Economic calendar**: ForexFactory weekly JSON feed (free, no token) with Previous / Forecast / Actual ("Tiga Angka Emas"), deviation detection and 3-phase timing; Tiingo news as fallback commentary. High-impact USD releases drive the per-pair news blackout.
- **4 strategies**: 15-min Breakout (B), Fade the Spike (A), Trend Follow (EMA 9/21 + ATR), News-only. Multi-select active.
- **Risk management (scalper preset)**: 0.5% per trade, 2% daily stop, 5% weekly stop, 5x max leverage, 30% max margin, 4% max aggregate open risk, drawdown ladder (-5% → ×0.5, -10% → ×0.25). Position sizing `Lots = (Equity × Risk%) / (stop_pips × pip_value)`. Broker-side stops mandatory.
- **Entry guards (server-side)**: spread guard (max spread as % of target pips), per-pair news blackout (30 min before / 2 min after high-impact events), max holding time auto-close, weekend gap protection (auto-flatten Friday ~21:30 UTC), correlation guard, optional ATR-based dynamic SL/TP.
- **Candle persistence**: M15 history accumulated in SQLite (`CandleBar`) via manual sync or background cron; backtest and walk-forward run on your broker's real prices.
- **Analytics**: attribution matrix (strategy × session × pair), Monte Carlo risk-of-ruin simulation, discipline score (session/SL/hold-time/news-phase compliance), AI auto-journal after every close, CSV export per period.
- **Walk-forward optimization**: sequential train/test folds pick the best strategy in-sample and grade it out-of-sample (R-multiples) to expose overfitting.
- **Security**: order PIN (scrypt), TOTP 2FA for session unlock (Google Authenticator compatible, QR setup, AES-256-GCM encrypted secret), session idle lock, rate limiting, immutable SHA-256 hash-chained audit log.
- **PWA / mobile companion**: installable on phones (manifest + service worker); read-only monitoring cached when offline, kill switch always live — trading mutations are never cached or replayed.
- **Pairs (editable)**: XAU/USD, EUR/USD, GBP/USD, USD/JPY with per-pair target/SL pips.
- **Live dashboard**: equity, daily P&L, open risk, leverage; candlestick chart with trade markers; order form with auto lot calc; AI signal card; positions table; news calendar; risk panel; MT5 status.
- **Realtime** via Server-Sent Events (ticks, position updates).
- **Audit logs** of every trade, signal, session and risk event in the DB.

---

## Architecture

```
+--------------------------+        HTTP/JSON         +---------------------------+
|  Next.js 16 web app      |  =====================>  |  Python MT5 Bridge        |
|  (TypeScript, Prisma,    |   /api/mt5/* (relative)  |  (FastAPI, MetaTrader5)   |
|   shadcn/ui, TanStack    |  <=====================  |  port 8787, Windows only  |
|   Query, Zustand, SSE)   |   SSE /api/ws            |                           |
|  port 3000               |                          |  v  MetaTrader 5 terminal |
+--------------------------+                          |  v  FINEX Indonesia REAL  |
        | SQLite (Prisma)                             +---------------------------+
        v
   dev.db (trades, signals, news, logs, settings)
```

- The **web app** is the only thing the user interacts with. It enforces session + risk guards server-side before forwarding orders to the bridge.
- The **Python bridge** is the only component that touches the broker. Run it on the Windows PC that has MT5 installed.
- The web app degrades gracefully when the bridge is offline (mock candles/ticks, "MT5 Off" badge), so you can configure everything first.

---

## Project structure

```
finex-trader/                       (this repository root)
├── prisma/schema.prisma            Setting, Trade, Signal, NewsEvent, Log, DailyStats
├── bridge/                         Python MT5 bridge (Windows)
│   ├── mt5_bridge.py               FastAPI server
│   ├── requirements.txt
│   ├── start_bridge.bat            Windows launcher (auto-installs deps)
│   └── README.md
├── scripts/init-db.ts              seed default settings
├── src/
│   ├── app/
│   │   ├── layout.tsx, page.tsx, globals.css
│   │   └── api/                    health, session/*, mt5/*, ai/*, news/*,
│   │                               settings, risk/*, auto/close-check, ws (SSE),
│   │                               logs, signals, trades
│   ├── components/
│   │   ├── layout/                 Sidebar, Topbar, Providers, DisplayModeProvider
│   │   ├── trading/                SessionClock, Mt5Status, PositionTable, OrderForm,
│   │   │                           ChartPanel, AiSignalCard, NewsCalendar, RiskPanel,
│   │   │                           TradeModeSwitch
│   │   ├── settings/               ApiKeysForm, AiModelForm, RiskForm, SessionForm,
│   │   │                           StrategyForm
│   │   └── views/                  Dashboard, Chart, Positions, Signals, News,
│   │                               Settings, Logs
│   ├── hooks/                      useDisplayMode, useMt5Status, useSession,
│   │                               useWebSocket, useSettings
│   ├── lib/                        db, sessions, mt5-client, crypto, risk, tiingo,
│   │                               settings, log, ws, store
│   │   ├── ai/                     groq, ollama, prompt, index
│   │   └── strategies/             breakout15, fade-spike, trend-follow, news-only, index
│   └── types/index.ts
├── .env.local.example
└── README.md
```

> The 7 "pages" (Dashboard, Chart, Positions, AI Signals, News, Settings, Logs) are rendered as views inside the single `/` route and switched via the sidebar (client-side state in Zustand, persisted). All API routes are real REST endpoints under `/api`.

---

## Windows 11 deployment (VS Code)

### 1. Install prerequisites

- **Node.js 20+** and **npm** — https://nodejs.org/
- **Python 3.10+ (64-bit)** — https://www.python.org/downloads/windows/ (tick "Add Python to PATH")
- **MetaTrader 5** terminal from FINEX Indonesia, logged into your REAL account once
- **VS Code** + the official Python + ESLint extensions

### 2. Get the code

```powershell
git clone <your-repo> finex-trader
cd finex-trader
code .
```

### 3. Configure environment

Copy `.env.local.example` to `.env.local` and fill in real values:

```bash
DATABASE_URL="file:./dev.db"
ENCRYPTION_KEY="generate-a-32-char-random-string"
MT5_BRIDGE_URL="http://localhost:8787"
MT5_LOGIN="12345678"
MT5_PASSWORD="your-password"
MT5_SERVER="Finex-indo"
MT5_PATH="C:\\Program Files\\Finex Indonesia MT5\\terminal64.exe"
GROQ_API_KEY="gsk_xxx"
OLLAMA_URL="http://localhost:11434"
TIINGO_API_TOKEN="your-tiingo-token"
TRADING_MODE="manual"
DISPLAY_MODE="compact"
AUTO_CLOSE_SESSION_END="true"
DEFAULT_RISK_PERCENT="0.5"
```

You can also set everything later in the **Settings** page (secrets are AES-256 encrypted before storage).

### 4. Install & seed the web app

```powershell
npm install
npx prisma generate
npx prisma db push
npm run db:seed        # or: bun run scripts/init-db.ts
```

### 5. Start the MT5 bridge (Windows)

Edit `bridge/start_bridge.bat` credentials (or rely on env vars), then double-click it. It auto-installs Python deps and runs the bridge on `http://0.0.0.0:8787`. Keep the console open.

### 6. Start the web app

```powershell
npm run dev
```

Open http://localhost:3000. The topbar shows the MT5 status dot; click it (or the "Launch & Connect MT5" button on the dashboard) to connect.

### 7. Production build (optional)

```powershell
npm run build
npm start
```

---

## API reference (under `/api`)

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/health` | liveness |
| GET | `/session/current` | current session + trading allowed flag |
| GET | `/session/all` | all sessions, overlaps, bands |
| GET/POST | `/mt5/status` | bridge status |
| POST | `/mt5/launch` | launch MT5 & connect |
| GET | `/mt5/account` | balance/equity/margin/leverage |
| GET | `/mt5/positions` | open positions |
| POST | `/mt5/order` | market order (server-side session+risk guards) |
| POST | `/mt5/close` | close one position |
| POST | `/mt5/close-all` | close all (magic 88421) |
| GET | `/mt5/symbols` | available symbols |
| GET | `/mt5/candles?symbol=&tf=&count=` | OHLCV |
| GET | `/mt5/tick?symbol=` | latest bid/ask |
| POST | `/ai/ask` | AI signal (provider/model/strategy) |
| GET | `/ai/models?provider=` | available models |
| GET | `/news/calendar` | Tiingo calendar (7d) |
| GET | `/news/high-impact` | USD high-impact only |
| GET/POST | `/settings` | settings (secrets masked on GET) |
| GET | `/risk/status` | daily/weekly P&L, leverage, drawdown ladder |
| POST | `/auto/close-check` | cron (every minute): session-end / daily-stop flatten |
| GET | `/ws` | SSE stream (tick, position, session) |
| GET | `/logs` | recent logs |
| GET | `/signals` | AI signal history |
| GET | `/trades` | trade history |

---

## Trading rules enforced server-side

1. **Weekend block** (Sat/Sun UTC) — no new orders.
2. **Session-only** — orders outside an active session window are rejected with the reason.
3. **Daily stop** — at -2% (scalper preset) all positions are flattened and new trades blocked until the next UTC day.
4. **Weekly stop** — at -5%, blocked until the next Monday UTC.
5. **Max leverage 5x**, **max margin usage 30%**, **max aggregate open risk 4%** — checked pre-trade.
6. **Drawdown ladder** — size auto-scaled (×0.5 at -5%, ×0.25 at -10% from peak).
7. **Broker-side SL/TP mandatory** on every order sent to MT5.
8. **Auto-close at session end** — flatten all when the session window closes (toggle in Settings).

---

## Safety notes

- This trades a **REAL account**. Always test the bridge connection and review AI signals in **Manual** mode first.
- Start with the default **0.5% risk per trade**.
- Keep MT5 logged in and the Market Watch populated with XAUUSD, EURUSD, GBPUSD, USDJPY.
- The web app persists settings, trades, signals, news and logs to a local SQLite file (`dev.db`). Back it up.

---

## License

Proprietary — FINEX Indonesia internal use.
