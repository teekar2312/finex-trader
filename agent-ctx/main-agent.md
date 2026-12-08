# FINEX Indonesia Trader - Work Record

**Agent**: main-agent (Z.ai Code)
**Task**: Build a production-ready full-stack forex trading platform (FINEX Indonesia, REAL account) with Next.js 16, Prisma, and a Python MT5 bridge.
**Date**: 2026-12-08

## What was built

A complete single-deployment Next.js 16 app (App Router, TypeScript, Prisma/SQLite, shadcn/ui, TanStack Query, Zustand, SSE) plus a Python FastAPI MT5 bridge.

### Foundation
- `prisma/schema.prisma` — models: `Setting`, `Trade`, `Signal`, `NewsEvent`, `Log`, `DailyStats`. Pushed to SQLite; seeded defaults via `scripts/init-db.ts`.
- `.env.local` + `.env.local.example` — all config keys.
- `src/lib/crypto.ts` — AES-256-GCM encrypt/decrypt + masking for stored secrets.
- `src/lib/settings.ts` — load (decrypt) / save (encrypt) settings; masked getter for the browser; default pairs/strategies/risk (scalper preset).
- `src/lib/log.ts` — DB-backed logger (never throws).
- `src/types/index.ts` — full shared type set.

### Domain libs
- `src/lib/sessions.ts` — UTC session engine (Sydney/Tokyo/London/New York + overlaps), weekend block, trading-allowed flag, next-session calc, band geometry.
- `src/lib/risk.ts` — position sizing `Lots = (Equity×Risk%)/(stop_pips×pip_value)`, daily/weekly P&L, open-risk %, effective leverage, margin usage, drawdown ladder, pre-trade guard.
- `src/lib/mt5-client.ts` — HTTP client to the Python bridge with **graceful fallback** (mock candles/ticks when unreachable). Used everywhere.
- `src/lib/tiingo.ts` — Tiingo news + calendar (USD high-impact), "Tiga Angka Emas" USD-bias derivation, 3-phase news timing.
- `src/lib/ws.ts` — in-memory SSE broadcast bus.
- `src/lib/ai/` — `prompt.ts` (builds market context prompt with candles/news/session/risk/strategy rules + JSON output schema), `groq.ts`, `ollama.ts`, `index.ts` (router + ensemble).
- `src/lib/strategies/` — 4 strategies (`breakout15`, `fade-spike`, `trend-follow`, `news-only`) with local signal computation (EMA/ATR/RSI/news-bias) used both as AI context and as a no-AI fallback. `index.ts` is the registry + shared helpers.

### API routes (all under `/api`, force-dynamic)
health, session/current, session/all, mt5/{status,launch,account,positions,order,close,close-all,symbols,candles,tick}, ai/{ask,models}, news/{calendar,high-impact}, settings (GET masked / POST encrypted), risk/status, auto/close-check (cron), ws (SSE), logs, signals, trades.

Server-side guards on `/api/mt5/order`: session + weekend + daily/weekly stop + leverage + margin + aggregate-risk + drawdown ladder, then broker-side SL/TP mandatory via the bridge.

### Frontend
- `src/app/layout.tsx` + `globals.css` — light FINEX theme (bg `#FAFBFC`, cards `#FFF`, text `#0F172A`, accent blue `#2563EB`, success/danger/warning), display-mode CSS variables (`[data-display=compact|dense|minimal]`), custom scrollbars, candlestick styles, live-dot pulse.
- `src/components/layout/` — `Providers` (QueryClient + next-themes forced light + sonner), `DisplayModeProvider`, `Sidebar` (7 views + mobile bottom nav), `Topbar` (session badge, MT5 status dot+launch, equity, trading-mode + display-mode switches).
- `src/components/trading/` — `SessionClock` (24h UTC bar with 4 session bands + overlap bands + current marker + ALLOWED/BLOCKED), `Mt5Status`, `RiskPanel`, `PositionTable` (close + close-all), `OrderForm` (lot calc from risk %), `ChartPanel` (custom SVG candlestick), `AiSignalCard` (provider/model/strategy + Ask + Confirm-execute), `NewsCalendar`, `TradeModeSwitch`.
- `src/components/settings/` — `ApiKeysForm`, `AiModelForm`, `RiskForm`, `SessionForm`, `StrategyForm`.
- `src/components/views/` — Dashboard, Chart, Positions, Signals, News, Settings, Logs.
- `src/app/page.tsx` — single `/` route; switches between the 7 views via Zustand store (persisted); sticky footer; SSE live indicator.
- `src/hooks/` — `useDisplayMode`, `useMt5Status`, `useSession`, `useWebSocket` (EventSource reconnect), `useSettings`.
- `src/lib/store.ts` — Zustand store (displayMode, tradingMode, view, symbol).

### Python bridge (`bridge/`)
- `mt5_bridge.py` — FastAPI on port 8787; endpoints: `/status /launch /connect /account /positions /symbols /candles /tick /order /close /close-all`. Graceful when `MetaTrader5` not importable (non-Windows). Magic 88421. **Syntax validated** with `python3 -c "import ast; ast.parse(...)"`.
- `requirements.txt`, `start_bridge.bat` (auto-installs deps, runs uvicorn --reload), `README.md` (Windows setup + troubleshooting).

### Docs
- Root `README.md` — architecture, full project structure, Windows 11 + VS Code deployment steps, API reference, enforced trading rules, safety notes.

## Verification
- `bun run lint` — passes (0 errors).
- `npx tsc --noEmit` — passes for all app code (only pre-existing scaffold errors in `examples/` and `skills/`, unrelated to the app).
- Preview check: `{"status":"ready","port":3000,"httpStatus":200}`.
- `/` returns 200 and renders FINEX Trader / Session Clock / Manajemen Risiko / Order Form / Posisi Terbuka / Sinyal AI / REAL ACCOUNT.
- All 17 GET API endpoints return 200 (health, session/*, mt5/*, ai/models, news/*, settings, risk/status, logs, signals, trades).
- `/api/session/current` correctly reports the active UTC session (London at ~11:00 UTC) with `tradingAllowed:true`.
- `/api/settings` returns 4 pairs, 4 strategies, riskPercent 0.5.
- `/api/risk/status` returns the full risk structure (incl. maxMarginUsagePct, maxAggregateRiskPct, ddHalvePct, ddMinPct).
- `/api/ws` SSE endpoint returns 200 with `content-type: text/event-stream`.
- Python bridge syntax validated (`ast.parse` → OK).
- **Headless browser check (agent-browser)**: opened `/`, then clicked through all 7 views (Dashboard, Chart, Positions, AI Signals, News, Settings, Logs). Zero page errors and zero console errors/warnings across every view.
- **Display mode switch**: verified `data-display` attribute changes `compact → dense → minimal` on the `<html>` element (drives the CSS density variables). Screenshots saved to `/home/z/my-project/download/`.
- Bug fixed during verification: the SSE route referenced the `stream` const inside its own `start()` callback (temporal-dead-zone `ReferenceError: Cannot access 'stream' before initialization`, surfaced as repeated 500s when the browser's EventSource connected). Refactored to a `let cleanup` closure assigned in `start()` and called from `cancel()`.

## Bugs found & fixed during verification
1. `src/app/api/ws/route.ts` — TDZ `ReferenceError: Cannot access 'stream' before initialization`. Refactored to avoid self-reference (closure pattern).
2. `RiskStatus` type was missing `maxMarginUsagePct`, `maxAggregateRiskPct`, `ddHalvePct`, `ddMinPct` (used by RiskPanel, DashboardView, prompt). Added to the type and returned from `computeRiskStatus`.
3. `/api/ai/ask` referenced `result.strategy_used` (doesn't exist on `AskResult`) → fixed to `result.signal.strategy_used`.
4. `/api/risk/status` passed `Mt5Account | null | undefined` to `computeRiskStatus` → fixed null coalescing.
5. `/src/lib/log.ts` `meta` Json field type → cast to `Prisma.InputJsonValue`.
6. `OrderForm.tsx` `setState` inside `useEffect` (lint error) → switched to the render-time "reset state on prop change" pattern.

## Assumptions / deviations from the spec

1. **Project location**: The spec asked to create the app at `/home/z/my-project/finex-trader/`. The sandbox already had a running Next.js 16 dev server bound to **port 3000** at `/home/z/my-project`, and the sandbox only exposes port 3000. Creating a second project would have collided with the running server. The system instructions also state "the nextjs project has already been initialized, you should just start to develop the project." Therefore the app was built **inside the existing `/home/z/my-project` project**, organised exactly per the spec's `src/` structure. The `bridge/` folder, `README.md`, `.env.local*`, `scripts/`, `prisma/` all match the spec layout at the repo root.
2. **Single `/` route**: The sandbox constraint "User can only see the `/` route — do NOT write any other route" conflicts with the spec's 7 separate `page.tsx` files. Resolved by implementing the 7 "pages" as **view components** switched client-side via a Zustand store (sidebar nav). All API routes are real REST endpoints under `/api`. This satisfies both the sandbox constraint and the spec's UX (sidebar: Dashboard, Chart, Positions, AI Signals, News, Settings, Logs).
3. **WebSocket → SSE**: The spec allowed SSE as a fallback. Implemented a single `/api/ws` SSE endpoint (EventSource on the client) instead of Socket.IO to avoid a second mini-service/port and keep everything on the single port-3000 origin.
4. **Tiingo calendar**: Tiingo does not expose a public economic-calendar endpoint. The client fetches `/tiingo/news` (forex/macro tags) and derives a lightweight calendar from high/medium-impact articles, persisting them as `NewsEvent` rows with Previous/Forecast/Actual when available in article metadata. The "Tiga Angka Emas" reaction rules are implemented in `tiingo.usdBias()` and the `news-only` strategy.
5. **Real broker calls**: No real MT5/Groq/Tiingo calls happen without credentials (sandbox has none). All API routes handle missing creds / unreachable bridge gracefully (mock candles/ticks, "no token" notices, curated default model lists).
6. **Chart**: Custom SVG candlestick renderer (no extra dependency) instead of `lightweight-charts` to avoid an install step and keep full control of the light theme.

## TODOs / future work

- **Full-Auto loop**: `/api/ai/ask` + `/api/mt5/order` are wired; a scheduler that runs the full-auto loop on an interval (e.g. every 30s per enabled pair) is not yet implemented. The manual + semi-auto flows are complete. A small cron hitting `/api/auto/close-check` (every minute) plus an `/api/auto/run-loop` is the natural next step.
- **Prisma migrate**: `db push` is used for the dev SQLite DB. For production, switch to `prisma migrate`.
- **Auth**: NextAuth is available but not wired (single-user Windows deployment assumed). Add an auth layer if exposed beyond localhost.
- **Ollama/Groq live testing**: only the request/response shape and JSON parsing are exercised; live model calls require real keys on the Windows host.
- **Logs clear endpoint**: the Logs view "clear" button just refetches; add a `DELETE /api/logs` route if purging is needed.
- **News Previous/Forecast/Actual**: Tiingo news articles don't reliably carry numeric econ values; for a true calendar, integrate a dedicated calendar provider (e.g. ForexFactory/Investing scrape or a paid Tiingo/other feed) and map to `NewsEvent`.

## File count
~55 source files written (lib, api, components, views, hooks, bridge, docs).
