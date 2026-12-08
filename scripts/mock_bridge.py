"""Mock MT5 bridge to verify Next.js <-> Python bridge integration.
Simulates the real bridge responses so we can catch shape mismatches.
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import time

app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

class OrderReq(BaseModel):
    symbol: str
    type: str
    lots: float
    sl: float = 0.0
    tp: float = 0.0
    deviation: int = 20
    magic: int = 88421

class CloseReq(BaseModel):
    ticket: int

class CloseAllReq(BaseModel):
    magic: int = 88421

@app.get("/status")
def status():
    return {"bridgeRunning": True, "mt5Installed": True, "mt5Running": True,
            "connected": True, "terminal": {"name": "Finex MT5"}, "login": 12345,
            "server": "Finex-indo", "version": [5, 0, 5000]}

@app.post("/launch")
def launch():
    return {"launched": True}

@app.post("/connect")
def connect():
    return {"connected": True}

@app.get("/account")
def account():
    # SHAPE: { ok, account: {...} }
    return {"ok": True, "account": {
        "login": 12345, "name": "Test User", "server": "Finex-indo",
        "currency": "USD", "leverage": 100, "balance": 10000.0,
        "equity": 10050.0, "margin": 200.0, "freeMargin": 9850.0,
        "marginLevel": 5025.0, "profit": 50.0
    }}

@app.get("/positions")
def positions():
    # SHAPE: { ok, positions: [...] }
    return {"ok": True, "positions": [
        {"ticket": 1001, "symbol": "XAUUSD", "type": "BUY", "volume": 0.10,
         "openPrice": 2345.50, "sl": 2341.50, "tp": 2350.50, "profit": 25.0,
         "openTime": "2026-12-08T10:00:00Z", "swap": 0.0, "comment": "FINEX-trader"}
    ]}

@app.get("/symbols")
def symbols():
    return {"ok": True, "symbols": [
        {"name": "XAUUSD", "digits": 2, "point": 0.01, "bid": 2345.20, "ask": 2345.50, "description": "Gold vs USD"}
    ]}

@app.get("/candles")
def candles(symbol: str, timeframe: str = "M15", count: int = 200):
    # SHAPE: { ok, candles: [...] }
    out = []
    base = 2345.0
    now = int(time.time())
    step = 60 if timeframe == "M1" else 300 if timeframe == "M5" else 900
    for i in range(count):
        t = now - (count - i) * step
        o = base + (i % 5) * 0.5
        c = o + 0.3
        h = max(o, c) + 0.2
        l = min(o, c) - 0.2
        out.append({"time": t, "open": o, "high": h, "low": l, "close": c, "volume": 500 + i})
    return {"ok": True, "candles": out}

@app.get("/tick")
def tick(symbol: str):
    # SHAPE: { ok, tick: {...} }
    return {"ok": True, "tick": {
        "symbol": symbol, "bid": 2345.20, "ask": 2345.50, "last": 2345.35,
        "time": "2026-12-08T11:00:00Z"
    }}

@app.post("/order")
def order(req: OrderReq):
    return {"ok": True, "ticket": 99999, "price": 2345.50}

@app.post("/close")
def close(req: CloseReq):
    return {"ok": True, "closed": True}

@app.post("/close-all")
def close_all(req: CloseAllReq):
    return {"ok": True, "closed": 1}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8787)
