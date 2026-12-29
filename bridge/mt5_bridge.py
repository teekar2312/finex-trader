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
import threading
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

# Optional CORS allowlist: comma-separated list of origins. If unset, allow all
# (backward-compat). When set, only those origins may call the bridge.
_ALLOWED_ORIGINS_ENV = os.environ.get("ALLOWED_ORIGINS", "").strip()
if _ALLOWED_ORIGINS_ENV:
    ALLOWED_ORIGINS = [o.strip() for o in _ALLOWED_ORIGINS_ENV.split(",") if o.strip()]
else:
    ALLOWED_ORIGINS = ["*"]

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

app = FastAPI(title="FINEX MT5 Bridge", version="1.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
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
    expiration: Optional[int] = None  # unix seconds


class CancelPendingReq(BaseModel):
    ticket: int


class PartialCloseReq(BaseModel):
    ticket: int
    volume: float


class TrailingSetReq(BaseModel):
    ticket: int
    symbol: str = ""
    enabled: bool = True
    trailingPips: float = 15.0
    activationPips: float = 10.0


class BEConfigReq(BaseModel):
    enabled: bool = True
    triggerPips: float = 10.0
    offsetPips: float = 1.0


# ---------------------------------------------------------------------------
# Bridge-side trailing stop + auto break-even engine (Tier-1/2 features).
#
# The Next.js trailing-check cron runs at best once every ~15s — too slow for
# XAU scalps. This background thread runs every 5 seconds INSIDE the bridge
# process, so trailing/BE keep working even when the web app is closed.
#
# State (guarded by _TRAIL_LOCK):
#   _TRAILING: {ticket: {symbol, trailingPips, activationPips}}
#   _BE_CFG:   {enabled, triggerPips, offsetPips}
# ---------------------------------------------------------------------------
_TRAIL_LOCK = threading.Lock()
_TRAILING: Dict[int, Dict[str, Any]] = {}
_BE_CFG: Dict[str, Any] = {"enabled": False, "triggerPips": 10.0, "offsetPips": 1.0}
_TRAIL_THREAD_STARTED = False


def _pip_size(symbol: str) -> Optional[float]:
    """Pip size from symbol digits (pip = 10 * point for FX/JPY/gold)."""
    if mt5 is None:
        return None
    try:
        info = mt5.symbol_info(symbol)
        if info is None:
            return None
        return 10.0 * info.point
    except Exception:
        return None


def _modify_sl(ticket: int, symbol: str, sl: float, tp: float) -> bool:
    """Send TRADE_ACTION_SLTP; returns True on success."""
    if mt5 is None:
        return False
    request = {
        "action": mt5.TRADE_ACTION_SLTP,
        "symbol": symbol,
        "position": ticket,
        "sl": float(sl),
        "tp": float(tp),
    }
    result = mt5.order_send(request)
    return result is not None and result.retcode == mt5.TRADE_RETCODE_DONE


def _trail_loop() -> None:
    """Every 5s: apply break-even + trailing to our positions."""
    while True:
        time.sleep(5)
        if not MT5_AVAILABLE or mt5 is None:
            continue
        try:
            if not _login():
                continue
            positions = mt5.positions_get() or []
            with _TRAIL_LOCK:
                trail_map = dict(_TRAILING)
                be_cfg = dict(_BE_CFG)
            for p in positions:
                if p.magic != MAGIC_NUMBER:
                    continue
                pip = _pip_size(p.symbol)
                if not pip or pip <= 0:
                    continue
                is_buy = p.type == mt5.POSITION_TYPE_BUY
                # Current profit in pips (mark price = bid for BUY, ask for SELL).
                tick = mt5.symbol_info_tick(p.symbol)
                if tick is None:
                    continue
                mark = tick.bid if is_buy else tick.ask
                open_price = p.price_open
                profit_pips = ((mark - open_price) if is_buy else (open_price - mark)) / pip

                # ---- Auto break-even (applies to ALL our positions). ----
                if be_cfg.get("enabled") and profit_pips >= float(be_cfg.get("triggerPips", 10)):
                    offset = float(be_cfg.get("offsetPips", 1)) * pip
                    be_price = open_price + offset if is_buy else open_price - offset
                    # Only ever move SL in the position's favour (BUY: up).
                    if p.sl == 0 or (is_buy and be_price > p.sl) or (not is_buy and be_price < p.sl):
                        _modify_sl(p.ticket, p.symbol, be_price, p.tp)

                # ---- Trailing stop (opt-in per ticket via /trailing/set). ----
                tcfg = trail_map.get(p.ticket)
                if not tcfg or not tcfg.get("enabled", True):
                    continue
                act = float(tcfg.get("activationPips", 10))
                dist = float(tcfg.get("trailingPips", 15))
                if profit_pips < act:
                    continue
                new_sl = (mark - dist * pip) if is_buy else (mark + dist * pip)
                # Only tighten, never loosen.
                if p.sl == 0 or (is_buy and new_sl > p.sl) or (not is_buy and new_sl < p.sl):
                    _modify_sl(p.ticket, p.symbol, new_sl, p.tp)
        except Exception as e:  # pragma: no cover
            print(f"[bridge] trail loop error: {e}", file=sys.stderr)


def _start_trail_thread() -> None:
    global _TRAIL_THREAD_STARTED
    if _TRAIL_THREAD_STARTED:
        return
    _TRAIL_THREAD_STARTED = True
    t = threading.Thread(target=_trail_loop, name="finex-trail", daemon=True)
    t.start()


@app.post("/trailing/set")
def trailing_set(req: TrailingSetReq) -> Dict[str, Any]:
    """Enable/disable bridge-side trailing for a position ticket."""
    with _TRAIL_LOCK:
        if req.enabled:
            _TRAILING[req.ticket] = {
                "symbol": req.symbol,
                "trailingPips": req.trailingPips,
                "activationPips": req.activationPips,
                "enabled": True,
            }
        else:
            _TRAILING.pop(req.ticket, None)
    return {"ok": True, "ticket": req.ticket, "active": req.enabled, "tracked": len(_TRAILING)}


@app.get("/trailing/state")
def trailing_state() -> Dict[str, Any]:
    with _TRAIL_LOCK:
        return {
            "ok": True,
            "trailing": {str(k): dict(v) for k, v in _TRAILING.items()},
            "breakEven": dict(_BE_CFG),
        }


@app.post("/config/be")
def config_be(req: BEConfigReq) -> Dict[str, Any]:
    """Configure the bridge-side auto break-even engine (pushed from Next.js)."""
    with _TRAIL_LOCK:
        _BE_CFG["enabled"] = req.enabled
        _BE_CFG["triggerPips"] = req.triggerPips
        _BE_CFG["offsetPips"] = req.offsetPips
    return {"ok": True, "breakEven": dict(_BE_CFG)}


@app.get("/deals")
def deals(from_unix: int = 0, to_unix: int = 0) -> Dict[str, Any]:
    """Closed-deal history (DEAL_ENTRY_OUT) for reconciliation.

    Used by the Next.js reconcile job to fetch real exit price / profit for
    positions closed broker-side (SL/TP hit while the app was away).
    """
    if not _login():
        return {"ok": False, "deals": []}
    to_ts = to_unix if to_unix > 0 else int(time.time())
    from_ts = from_unix if from_unix > 0 else to_ts - 7 * 86400
    try:
        raw = mt5.history_deals_get(from_ts, to_ts) or []
    except Exception as e:
        return {"ok": False, "error": str(e), "deals": []}
    out = []
    for d in raw:
        try:
            if getattr(d, "entry", 0) != mt5.DEAL_ENTRY_OUT:
                continue
            reason_map = {
                getattr(mt5, "DEAL_REASON_SL", 4): "SL",
                getattr(mt5, "DEAL_REASON_TP", 5): "TP",
                getattr(mt5, "DEAL_REASON_SO", 6): "SO",
                getattr(mt5, "DEAL_REASON_CLIENT", 0): "CLIENT",
                getattr(mt5, "DEAL_REASON_MOBILE", 1): "MOBILE",
                getattr(mt5, "DEAL_REASON_WEB", 2): "WEB",
                getattr(mt5, "DEAL_REASON_EXPERT", 3): "EXPERT",
            }
            out.append(
                {
                    "ticket": d.ticket,
                    "positionTicket": d.position_id,
                    "symbol": d.symbol,
                    "type": "BUY" if d.type == mt5.DEAL_TYPE_BUY else "SELL",
                    "volume": d.volume,
                    "price": d.price,
                    "profit": d.profit,
                    "commission": getattr(d, "commission", 0.0) or 0.0,
                    "swap": getattr(d, "swap", 0.0) or 0.0,
                    "time": int(d.time),
                    "reason": reason_map.get(getattr(d, "reason", -1), "OTHER"),
                    "comment": getattr(d, "comment", "") or "",
                }
            )
        except Exception:
            continue
    return {"ok": True, "deals": out}


# Start the trailing/BE engine with the bridge itself.
_start_trail_thread()


# Pending-order type map (defined lazily after mt5 import success).
PENDING_TYPE_MAP: Dict[str, Any] = {}


def _build_pending_type_map() -> None:
    global PENDING_TYPE_MAP
    if mt5 is None:
        PENDING_TYPE_MAP = {}
        return
    PENDING_TYPE_MAP = {
        "BUY_STOP": mt5.ORDER_TYPE_BUY_STOP,
        "SELL_STOP": mt5.ORDER_TYPE_SELL_STOP,
        "BUY_LIMIT": mt5.ORDER_TYPE_BUY_LIMIT,
        "SELL_LIMIT": mt5.ORDER_TYPE_SELL_LIMIT,
    }


_build_pending_type_map()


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


@app.post("/modify")
def modify(req: ModifyReq) -> Dict[str, Any]:
    """Modify an open position's SL/TP via TRADE_ACTION_SLTP."""
    if not _login():
        return {"ok": False, "error": "MT5 not connected"}
    pos = mt5.positions_get(ticket=req.ticket)
    if not pos:
        return {"ok": False, "error": f"position {req.ticket} not found"}
    p = pos[0]
    request = {
        "action": mt5.TRADE_ACTION_SLTP,
        "symbol": p.symbol,
        "position": req.ticket,
        "sl": float(req.sl),
        "tp": float(req.tp),
    }
    result = mt5.order_send(request)
    if result is None:
        return {"ok": False, "error": "order_send returned None"}
    if result.retcode != mt5.TRADE_RETCODE_DONE:
        return {"ok": False, "error": f"retcode={result.retcode} comment={result.comment}", "retcode": result.retcode}
    return {"ok": True, "modified": True}


@app.post("/pending-order")
def pending_order(req: PendingOrderReq) -> Dict[str, Any]:
    """Place a pending (stop/limit) order."""
    if not _login():
        return {"ok": False, "error": "MT5 not connected"}
    info = mt5.symbol_info(req.symbol)
    if info is None:
        return {"ok": False, "error": f"symbol {req.symbol} not found"}
    if not info.visible:
        if not mt5.symbol_select(req.symbol, True):
            return {"ok": False, "error": f"cannot select {req.symbol}"}
    order_type = PENDING_TYPE_MAP.get(req.type.upper())
    if order_type is None:
        return {"ok": False, "error": f"unknown pending type {req.type}"}
    request = {
        "action": mt5.TRADE_ACTION_PENDING,
        "symbol": req.symbol,
        "volume": float(req.lots),
        "type": order_type,
        "price": float(req.price),
        "sl": float(req.sl),
        "tp": float(req.tp),
        "magic": MAGIC_NUMBER,
        "comment": "FINEX-pending",
        "type_time": mt5.ORDER_TIME_GTC,
        "type_filling": mt5.ORDER_FILLING_RETURN,
    }
    if req.expiration:
        request["type_time"] = mt5.ORDER_TIME_SPECIFIED
        request["expiration"] = int(req.expiration)
    result = mt5.order_send(request)
    if result is None:
        return {"ok": False, "error": "order_send returned None"}
    if result.retcode != mt5.TRADE_RETCODE_DONE:
        return {"ok": False, "error": f"retcode={result.retcode} comment={result.comment}", "retcode": result.retcode}
    return {"ok": True, "ticket": result.order, "price": result.price}


@app.post("/cancel-pending")
def cancel_pending(req: CancelPendingReq) -> Dict[str, Any]:
    """Cancel (delete) a pending order by ticket via TRADE_ACTION_REMOVE."""
    if not _login():
        return {"ok": False, "error": "MT5 not connected"}
    request = {
        "action": mt5.TRADE_ACTION_REMOVE,
        "order": int(req.ticket),
    }
    result = mt5.order_send(request)
    if result is None:
        return {"ok": False, "error": "order_send returned None"}
    if result.retcode != mt5.TRADE_RETCODE_DONE:
        return {"ok": False, "error": f"retcode={result.retcode} comment={result.comment}", "retcode": result.retcode}
    return {"ok": True, "cancelled": True}


@app.get("/pending-orders")
def pending_orders() -> Dict[str, Any]:
    """Return all active pending orders placed by this terminal."""
    if not _login():
        return {"ok": False, "orders": []}
    orders = mt5.orders_get() or []
    out = []
    for o in orders:
        type_name = "UNKNOWN"
        for name, val in PENDING_TYPE_MAP.items():
            if val == o.type:
                type_name = name
                break
        out.append(
            {
                "ticket": o.ticket,
                "symbol": o.symbol,
                "type": type_name,
                "volume": o.volume_current,
                "price": o.price_open,
                "sl": o.sl,
                "tp": o.tp,
                "expiration": o.time_expiration if o.time_expiration else None,
                "openTime": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(o.time_setup)),
            }
        )
    return {"ok": True, "orders": out}


@app.post("/partial-close")
def partial_close(req: PartialCloseReq) -> Dict[str, Any]:
    """Partially close a position by sending an opposite deal for `volume` lots."""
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
    close_vol = float(req.volume)
    if close_vol >= p.volume:
        return {"ok": False, "error": f"volume {close_vol} must be less than position volume {p.volume}"}
    request = {
        "action": mt5.TRADE_ACTION_DEAL,
        "symbol": p.symbol,
        "volume": close_vol,
        "type": order_type,
        "position": req.ticket,
        "price": price,
        "deviation": 20,
        "magic": p.magic,
        "comment": "FINEX-partial-close",
        "type_time": mt5.ORDER_TIME_GTC,
        "type_filling": mt5.ORDER_FILLING_IOC,
    }
    result = mt5.order_send(request)
    if result is None or result.retcode != mt5.TRADE_RETCODE_DONE:
        return {"ok": False, "error": f"partial close failed retcode={getattr(result,'retcode',None)}"}
    # Re-fetch position to get remaining volume.
    remaining = 0.0
    after = mt5.positions_get(ticket=req.ticket)
    if after:
        remaining = float(after[0].volume)
    return {
        "ok": True,
        "closed": True,
        "closePrice": float(result.price) if result.price else float(price),
        "remainingVolume": remaining,
    }


@app.get("/")
def root() -> Dict[str, Any]:
    return {"service": "FINEX MT5 Bridge", "mt5Available": MT5_AVAILABLE, "endpoints": ["/status", "/launch", "/connect", "/account", "/positions", "/symbols", "/candles", "/tick", "/order", "/close", "/close-all", "/modify", "/pending-order", "/cancel-pending", "/pending-orders", "/partial-close"]}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8787)
