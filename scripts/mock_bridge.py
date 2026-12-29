"""Mock MT5 bridge to verify Next.js <-> Python bridge integration.
Simulates the real bridge responses so we can catch shape mismatches.
Updated with all new endpoints: /modify, /pending-order, /cancel-pending,
/pending-orders, /partial-close.
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import time
import os
from datetime import datetime, timezone

app = FastAPI()
# Respect ALLOWED_ORIGINS like the real bridge
allowed = os.environ.get("ALLOWED_ORIGINS", "*")
origins = [o.strip() for o in allowed.split(",")] if allowed != "*" else ["*"]
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["*"], allow_headers=["*"])

# In-memory state for pending orders and positions
_pending_orders = []
_positions = [
    {"ticket": 1001, "symbol": "XAUUSD", "type": "BUY", "volume": 0.10,
     "openPrice": 2345.50, "sl": 2341.50, "tp": 2350.50, "profit": 25.0,
     "openTime": "2026-12-08T10:00:00Z", "swap": 0.0, "comment": "FINEX-trader"}
]
_next_ticket = 100002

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

class ModifyReq(BaseModel):
    ticket: int
    sl: float = 0.0
    tp: float = 0.0

class PendingOrderReq(BaseModel):
    symbol: str
    type: str  # BUY_STOP | SELL_STOP | BUY_LIMIT | SELL_LIMIT
    lots: float
    price: float
    sl: float = 0.0
    tp: float = 0.0
    expiration: int | None = None  # unix seconds (matches bridge/mt5_bridge.py)

class CancelPendingReq(BaseModel):
    ticket: int

class PartialCloseReq(BaseModel):
    ticket: int
    volume: float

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
    return {"ok": True, "account": {
        "login": 12345, "name": "Test User", "server": "Finex-indo",
        "currency": "USD", "leverage": 100, "balance": 10000.0,
        "equity": 10050.0, "margin": 200.0, "freeMargin": 9850.0,
        "marginLevel": 5025.0, "profit": 50.0
    }}

@app.get("/positions")
def positions():
    return {"ok": True, "positions": _positions}

@app.get("/symbols")
def symbols():
    return {"ok": True, "symbols": [
        {"name": "XAUUSD", "digits": 2, "point": 0.01, "bid": 2345.20, "ask": 2345.50, "description": "Gold vs USD"},
        {"name": "EURUSD", "digits": 5, "point": 0.00001, "bid": 1.08500, "ask": 1.08520, "description": "EUR vs USD"},
        {"name": "GBPUSD", "digits": 5, "point": 0.00001, "bid": 1.27000, "ask": 1.27020, "description": "GBP vs USD"},
        {"name": "USDJPY", "digits": 3, "point": 0.001, "bid": 156.500, "ask": 156.520, "description": "USD vs JPY"},
    ]}

@app.get("/candles")
def candles(symbol: str, timeframe: str = "M15", count: int = 200):
    out = []
    base = 2345.0 if symbol.startswith("XAU") else 1.085 if symbol.startswith("EUR") else 1.270 if symbol.startswith("GBP") else 156.5
    now = int(time.time())
    step = 60 if timeframe == "M1" else 300 if timeframe == "M5" else 900 if timeframe == "M15" else 3600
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
    spread = 0.30 if symbol.startswith("XAU") else 0.0002 if symbol.startswith("EUR") else 0.0002 if symbol.startswith("GBP") else 0.020
    bid = 2345.20 if symbol.startswith("XAU") else 1.08500 if symbol.startswith("EUR") else 1.27000 if symbol.startswith("GBP") else 156.500
    return {"ok": True, "tick": {
        "symbol": symbol, "bid": bid, "ask": bid + spread, "last": bid + spread/2,
        "time": "2026-12-08T11:00:00Z"
    }}

def _price_for(symbol: str) -> float:
    if symbol.startswith("XAU"):
        return 2345.50
    if symbol.startswith("USDJPY"):
        return 156.500
    if symbol.startswith("GBP"):
        return 1.27000
    return 1.08500  # EURUSD default

@app.post("/order")
def order(req: OrderReq):
    global _next_ticket
    ticket = _next_ticket
    _next_ticket += 1
    price = _price_for(req.symbol)
    _positions.append({
        "ticket": ticket, "symbol": req.symbol, "type": req.type, "volume": req.lots,
        "openPrice": price, "sl": req.sl, "tp": req.tp, "profit": 0.0,
        "openTime": datetime.now(timezone.utc).isoformat(), "swap": 0.0, "comment": "FINEX-trader"
    })
    return {"ok": True, "ticket": ticket, "price": price}

@app.post("/close")
def close(req: CloseReq):
    global _positions
    _positions = [p for p in _positions if p["ticket"] != req.ticket]
    return {"ok": True, "closed": True}

@app.post("/close-all")
def close_all(req: CloseAllReq):
    global _positions
    n = len(_positions)
    _positions = []
    return {"ok": True, "closed": n}

# === NEW ENDPOINTS ===

@app.post("/modify")
def modify(req: ModifyReq):
    for p in _positions:
        if p["ticket"] == req.ticket:
            p["sl"] = req.sl
            p["tp"] = req.tp
            return {"ok": True, "modified": True, "ticket": req.ticket, "sl": req.sl, "tp": req.tp}
    return {"ok": False, "error": f"position {req.ticket} not found"}

@app.post("/pending-order")
def pending_order(req: PendingOrderReq):
    global _next_ticket
    ticket = _next_ticket
    _next_ticket += 1
    _pending_orders.append({
        "ticket": ticket, "symbol": req.symbol, "type": req.type, "volume": req.lots,
        "price": req.price, "sl": req.sl, "tp": req.tp,
        "expiration": req.expiration, "comment": "FINEX-trader"
    })
    return {"ok": True, "ticket": ticket, "price": req.price}

@app.post("/cancel-pending")
def cancel_pending(req: CancelPendingReq):
    global _pending_orders
    before = len(_pending_orders)
    _pending_orders = [o for o in _pending_orders if o["ticket"] != req.ticket]
    if len(_pending_orders) < before:
        return {"ok": True, "cancelled": True, "ticket": req.ticket}
    return {"ok": False, "error": f"pending order {req.ticket} not found"}

@app.get("/pending-orders")
def pending_orders():
    return {"ok": True, "orders": _pending_orders}

@app.post("/partial-close")
def partial_close(req: PartialCloseReq):
    global _positions
    for p in _positions:
        if p["ticket"] == req.ticket:
            if req.volume >= p["volume"]:
                return {"ok": False, "error": "partial volume must be < position volume"}
            remaining = p["volume"] - req.volume
            p["volume"] = remaining
            close_price = _price_for(p["symbol"])
            return {"ok": True, "closed": True, "closePrice": close_price, "remainingVolume": remaining, "closedVolume": req.volume}
    return {"ok": False, "error": f"position {req.ticket} not found"}

@app.get("/")
def root():
    return {"service": "Mock FINEX MT5 Bridge", "endpoints": [
        "/status", "/launch", "/connect", "/account", "/positions", "/symbols",
        "/candles", "/tick", "/order", "/close", "/close-all",
        "/modify", "/pending-order", "/cancel-pending", "/pending-orders", "/partial-close"
    ]}

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8787)
