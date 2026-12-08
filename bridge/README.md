# FINEX MT5 Bridge (Windows)

Python FastAPI service that connects the Next.js web app to **MetaTrader 5** on a Windows machine. This is the ONLY component that talks to the broker — the web app never touches MT5 directly.

> REAL ACCOUNT ONLY. The bridge runs on the same Windows PC that has the FINEX Indonesia MT5 terminal installed and logged in.

## Requirements

- Windows 10/11 (64-bit)
- Python 3.10+ (64-bit) — https://www.python.org/downloads/windows/
- MetaTrader 5 terminal installed (FINEX Indonesia), logged into your REAL account at least once
- The `MetaTrader5` Python package is Windows-only

## Setup

1. Open `start_bridge.bat` in a text editor and set your credentials (or set them as Windows environment variables):
   ```bat
   set MT5_LOGIN=12345678
   set MT5_PASSWORD=your-password
   set MT5_SERVER=Finex-indo
   set MT5_PATH=C:\Program Files\Finex Indonesia MT5\terminal64.exe
   ```
2. Double-click `start_bridge.bat`. It will:
   - install Python dependencies (fastapi, uvicorn, pydantic, MetaTrader5),
   - start the bridge on `http://0.0.0.0:8787`.
3. Keep the console window open while trading.

## How the web app reaches the bridge

In the web app **Settings → API Keys**, set **Bridge URL** to:

- same machine: `http://localhost:8787`
- remote PC: `http://<windows-pc-ip>:8787` (allow port 8787 through the Windows firewall)

The web app degrades gracefully when the bridge is unreachable (mock data for charts/ticks, "MT5 Off" status), so you can configure everything before starting MT5.

## Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| GET  | `/status` | MT5 installed? running? terminal info |
| POST | `/launch` | launch `terminal64.exe` |
| POST | `/connect` | login with credentials |
| GET  | `/account` | balance, equity, margin, leverage |
| GET  | `/positions` | open positions |
| GET  | `/symbols` | available symbols |
| GET  | `/candles?symbol=XAUUSD&timeframe=M15&count=200` | historical OHLCV |
| GET  | `/tick?symbol=XAUUSD` | latest bid/ask |
| POST | `/order` | market buy/sell (JSON body) |
| POST | `/close` | close one position by ticket |
| POST | `/close-all` | close all positions for the magic number |

All orders are sent with magic number `88421` (configurable via `MAGIC_NUMBER`) so the bot only manages its own trades.

## Troubleshooting

- **`MetaTrader5 not available`**: you are not on Windows, or Python is 32-bit. Use 64-bit Python on Windows.
- **`order_send returned None` / retcode errors**: the terminal is not connected to the broker, or the symbol is not visible in Market Watch. Open MT5, log in, and add the symbol to Market Watch.
- **`cannot select XAUUSD`**: enable the symbol in MT5 Market Watch first.
- Firewall blocks the web app: allow inbound TCP 8787, or run the web app on the same PC.
