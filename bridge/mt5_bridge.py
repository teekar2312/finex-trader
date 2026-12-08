"""
FINEX Indonesia Trader - MT5 Bridge
====================================

FastAPI service that bridges the Next.js web app to MetaTrader 5 (Windows only).
Run on the same Windows machine that runs the FINEX Indonesia MT5 terminal.

Usage:
    python mt5_bridge.py
    # or
    uvicorn mt5_bridge:app --host 0.0.0.0 --port 8787

Environment variables (set in start_bridge.bat or a .env next to this file):
    MT5_LOGIN     FINEX Indonesia account login
    MT5_PASSWORD  account password
    MT5_SERVER    broker server, e.g. Finex-indo
    MT5_PATH      full path to terminal64.exe

The MetaTrader5 package is Windows-only. start_bridge.bat auto-installs it.
"""

from __future__ import annotations

import os
import sys
import time
import subprocess
from typing import Any, Dict, List, Optional

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

# ---------------------------------------------------------------------------
# MetaTrader5 import (Windows only). On other platforms the bridge still
# starts so the web app can detect "bridge up, MT5 not available".
# ---------------------------------------------------------------------------
MT5_AVAILABLE = False
mt5: Any = None
try:
    import MetaTrader5 as _mt5  # type: ignore

    mt5 = _mt5
    MT5_AVAILABLE = True
except Exception as _e:  # pragma: no cover
    print(f"[bridge] MetaTrader5 not available: {_e}", file=sys.stderr)

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------
MT5_LOGIN = int(os.environ.get("MT5_LOGIN", "0") or 0)
MT5_PASSWORD = os.environ.get("MT5_PASSWORD", "")
MT5_SERVER = os.environ.get("MT5_SERVER", "Finex-indo")
MT5_PATH = os.environ.get("MT5_PATH", "")
MAGIC_NUMBER = int(os.environ.get("MAGIC_NUMBER", "88421"))

# Timeframe map (MT5 constants) - defined lazily after mt5 import success.
TF_MAP: Dict[str, int] = {}


def _build_tf_map() -> None:
    global TF_MAP
    if mt5 is None:
        TF_MAP = {}
        return
    TF_MAP = {
        "M1": mt5.TIMEFRAME_M1,
        "M5": mt5.TIMEFRAME_M5,
        "M15": mt5.TIMEFRAME_M15,
        "M30": mt5.TIMEFRAME_M30,
        "H1": mt5.TIMEFRAME_H1,
        "H4": mt5.TIMEFRAME_H4,
        "D1": mt5.TIMEFRAME_D1,
    }


_build_tf_map()

app = FastAPI(title="FINEX MT5 Bridge", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# State
_connected = False


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
def _ensure_init() -> bool:
    """Initialize MT5 (sets path if provided). Returns True if terminal reachable."""
    global _connected
    if not MT5_AVAILABLE:
        return False
    if mt5 is None:
        return False
    if MT5_PATH and os.path.exists(MT5_PATH):
        try:
            if not mt5.initialize(path=MT5_PATH, login=MT5_LOGIN, password=MT5_PASSWORD, server=MT5_SERVER):
                # try without path
                if not mt5.initialize():
                    return False
        except Exception:
            try:
                mt5.initialize()
            except Exception:
                return False
    else:
        try:
            if not mt5.initialize():
                return False
        except Exception:
            return False
    _connected = True
    return True


def _login() -> bool:
    if not _ensure_init():
        return False
    if MT5_LOGIN and MT5_PASSWORD:
        info = mt5.login(MT5_LOGIN, password=MT5_PASSWORD, server=MT5_SERVER)
        if not info:
            return False
    return True


def _term_info() -> Optional[Dict[str, Any]]:
    if not MT5_AVAILABLE or mt5 is None:
        return None
    try:
        t = mt5.terminal_info()
        if t is None:
            return None
        return {
            "name": getattr(t, "name", ""),
            "path": getattr(t, "path", ""),
            "data_path": getattr(t, "data_path", ""),
            "trade_allowed": getattr(t, "trade_allowed", False),
            "connected": getattr(t, "connected", False),
            "community_account": getattr(t, "community_account", False),
            "community_connection": getattr(t, "community_connection", False),
        }
    except Exception:
        return None


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------
class ConnectReq(BaseModel):
    login: str
    password: str
    server: str


class OrderReq(BaseModel):
    symbol: str
    type: str  # BUY | SELL
    lots: float
    sl: float = 0.0
    tp: float = 0.0
    deviation: int = 20
    magic: int = MAGIC_NUMBER


class CloseReq(BaseModel):
    ticket: int


class CloseAllReq(BaseModel):
    magic: int = MAGIC_NUMBER


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------
@app.get("/status")
def status() -> Dict[str, Any]:
    installed = MT5_AVAILABLE
    running = False
    terminal = _term_info()
    if terminal is not None:
        running = bool(terminal.get("connected", False))
    version = None
    if installed and mt5 is not None:
        try:
            v = mt5.version()
            version = list(v) if v else None
        except Exception:
            version = None
    return {
        "bridgeRunning": True,
        "mt5Installed": installed,
        "mt5Running": running,
        "connected": _connected and running,
        "terminal": terminal,
        "login": MT5_LOGIN or None,
        "server": MT5_SERVER,
        "version": version,
    }


@app.post("/launch")
def launch() -> Dict[str, Any]:
    """Launch the MT5 terminal.exe if a path is configured."""
    if not MT5_PATH or not os.path.exists(MT5_PATH):
        return {"launched": False, "error": f"MT5_PATH not found: {MT5_PATH!r}"}
    try:
        subprocess.Popen([MT5_PATH])
        # give it a moment
        time.sleep(3)
        return {"launched": True}
    except Exception as e:
        return {"launched": False, "error": str(e)}


@app.post("/connect")
def connect(req: ConnectReq) -> Dict[str, Any]:
    global MT5_LOGIN, MT5_PASSWORD, MT5_SERVER
    MT5_LOGIN = int(req.login)
    MT5_PASSWORD = req.password
    MT5_SERVER = req.server
    ok = _login()
    return {"connected": ok}


@app.get("/account")
def account() -> Dict[str, Any]:
    if not _login():
        return {"ok": False, "error": "MT5 not connected", "account": None}
    info = mt5.account_info()
    if info is None:
        return {"ok": False, "error": "account_info() returned None", "account": None}
    return {
        "ok": True,
        "account": {
            "login": info.login,
            "name": info.name,
            "server": info.server,
            "currency": info.currency,
            "leverage": info.leverage,
            "balance": info.balance,
            "equity": info.equity,
            "margin": info.margin,
            "freeMargin": info.margin_free,
            "marginLevel": info.margin_level if info.margin_level > 0 else None,
            "profit": info.profit,
        },
    }


@app.get("/positions")
def positions() -> Dict[str, Any]:
    if not _login():
        return {"ok": False, "positions": []}
    pos = mt5.positions_get() or []
    out = []
    for p in pos:
        out.append(
            {
                "ticket": p.ticket,
                "symbol": p.symbol,
                "type": "BUY" if p.type == mt5.POSITION_TYPE_BUY else "SELL",
                "volume": p.volume,
                "openPrice": p.price_open,
                "sl": p.sl,
                "tp": p.tp,
                "profit": p.profit,
                "openTime": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(p.time)),
                "swap": p.swap,
                "comment": p.comment,
            }
        )
    return {"ok": True, "positions": out}


@app.get("/symbols")
def symbols() -> Dict[str, Any]:
    if not _login():
        return {"ok": False, "symbols": []}
    syms = mt5.symbols_get() or []
    out = []
    for s in syms[:500]:
        out.append(
            {
                "name": s.name,
                "digits": s.digits,
                "point": s.point,
                "bid": s.bid,
                "ask": s.ask,
                "description": s.description,
            }
        )
    return {"ok": True, "symbols": out}


@app.get("/candles")
def candles(symbol: str, timeframe: str = "M15", count: int = 200) -> Dict[str, Any]:
    if not _login():
        return {"ok": False, "candles": []}
    tf = TF_MAP.get(timeframe, mt5.TIMEFRAME_M15)
    rates = mt5.copy_rates_from_pos(symbol, tf, 0, count) or []
    out = []
    for r in rates:
        out.append(
            {
                "time": int(r["time"]),
                "open": float(r["open"]),
                "high": float(r["high"]),
                "low": float(r["low"]),
                "close": float(r["close"]),
                "volume": int(r.get("tick_volume", r.get("spread", 0))) if isinstance(r, dict) else 0,
            }
        )
    return {"ok": True, "candles": out}


@app.get("/tick")
def tick(symbol: str) -> Dict[str, Any]:
    if not _login():
        return {"ok": False, "tick": None}
    info = mt5.symbol_info_tick(symbol)
    if info is None:
        return {"ok": False, "tick": None}
    return {
        "ok": True,
        "tick": {
            "symbol": symbol,
            "bid": info.bid,
            "ask": info.ask,
            "last": info.last,
            "time": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(info.time)),
        },
    }


@app.post("/order")
def order(req: OrderReq) -> Dict[str, Any]:
    if not _login():
        return {"ok": False, "error": "MT5 not connected"}
    info = mt5.symbol_info(req.symbol)
    if info is None:
        return {"ok": False, "error": f"symbol {req.symbol} not found"}
    if not info.visible:
        if not mt5.symbol_select(req.symbol, True):
            return {"ok": False, "error": f"cannot select {req.symbol}"}
    point = info.point
    tick = mt5.symbol_info_tick(req.symbol)
    if tick is None:
        return {"ok": False, "error": "no tick"}
    if req.type == "BUY":
        price = tick.ask
        order_type = mt5.ORDER_TYPE_BUY
    else:
        price = tick.bid
        order_type = mt5.ORDER_TYPE_SELL
    request = {
        "action": mt5.TRADE_ACTION_DEAL,
        "symbol": req.symbol,
        "volume": float(req.lots),
        "type": order_type,
        "price": price,
        "sl": float(req.sl),
        "tp": float(req.tp),
        "deviation": req.deviation,
        "magic": req.magic,
        "comment": "FINEX-trader",
        "type_time": mt5.ORDER_TIME_GTC,
        "type_filling": mt5.ORDER_FILLING_IOC,
    }
    result = mt5.order_send(request)
    if result is None:
        return {"ok": False, "error": "order_send returned None"}
    if result.retcode != mt5.TRADE_RETCODE_DONE:
        return {"ok": False, "error": f"retcode={result.retcode} comment={result.comment}", "retcode": result.retcode}
    return {"ok": True, "ticket": result.order, "price": result.price}


@app.post("/close")
def close(req: CloseReq) -> Dict[str, Any]:
    if not _login():
        return {"ok": False, "error": "MT5 not connected"}
    pos = mt5.positions_get(ticket=req.ticket)
    if not pos:
        return {"ok": False, "error": f"position {req.ticket} not found"}
    p = pos[0]
    info = mt5.symbol_info(p.symbol)
    tick = mt5.symbol_info_tick(p.symbol)
    if tick is None or info is None:
        return {"ok": False, "error": "no market data"}
    if p.type == mt5.POSITION_TYPE_BUY:
        order_type = mt5.ORDER_TYPE_SELL
        price = tick.bid
    else:
        order_type = mt5.ORDER_TYPE_BUY
        price = tick.ask
    request = {
        "action": mt5.TRADE_ACTION_DEAL,
        "symbol": p.symbol,
        "volume": p.volume,
        "type": order_type,
        "position": req.ticket,
        "price": price,
        "deviation": 20,
        "magic": p.magic,
        "comment": "FINEX-close",
        "type_time": mt5.ORDER_TIME_GTC,
        "type_filling": mt5.ORDER_FILLING_IOC,
    }
    result = mt5.order_send(request)
    if result is None or result.retcode != mt5.TRADE_RETCODE_DONE:
        return {"ok": False, "error": f"close failed retcode={getattr(result,'retcode',None)}"}
    return {"ok": True, "closed": True}


@app.post("/close-all")
def close_all(req: CloseAllReq) -> Dict[str, Any]:
    if not _login():
        return {"ok": False, "error": "MT5 not connected", "closed": 0}
    positions = mt5.positions_get(magic=req.magic) or []
    closed = 0
    for p in positions:
        info = mt5.symbol_info(p.symbol)
        tick = mt5.symbol_info_tick(p.symbol)
        if tick is None or info is None:
            continue
        if p.type == mt5.POSITION_TYPE_BUY:
            order_type = mt5.ORDER_TYPE_SELL
            price = tick.bid
        else:
            order_type = mt5.ORDER_TYPE_BUY
            price = tick.ask
        request = {
            "action": mt5.TRADE_ACTION_DEAL,
            "symbol": p.symbol,
            "volume": p.volume,
            "type": order_type,
            "position": p.ticket,
            "price": price,
            "deviation": 20,
            "magic": p.magic,
            "comment": "FINEX-close-all",
            "type_time": mt5.ORDER_TIME_GTC,
            "type_filling": mt5.ORDER_FILLING_IOC,
        }
        result = mt5.order_send(request)
        if result is not None and result.retcode == mt5.TRADE_RETCODE_DONE:
            closed += 1
    return {"ok": True, "closed": closed}


@app.get("/")
def root() -> Dict[str, Any]:
    return {"service": "FINEX MT5 Bridge", "mt5Available": MT5_AVAILABLE, "endpoints": ["/status", "/launch", "/connect", "/account", "/positions", "/symbols", "/candles", "/tick", "/order", "/close", "/close-all"]}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8787)
