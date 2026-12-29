import type { BridgeTrailingState, Candle, Mt5Account, Mt5Deal, Mt5Position, Mt5Tick, OrderSide, SymbolInfo } from "@/types";

/**
 * HTTP client for the Python MT5 bridge (FastAPI on port 8787, Windows side).
 * All calls degrade gracefully when the bridge is unreachable so the Next.js
 * app keeps working in the Linux preview sandbox with mock/empty data.
 */

export interface BridgeResponse<T> {
  ok: boolean;
  data?: T;
  error?: string;
  reachable: boolean;
}

async function call<T>(
  bridgeUrl: string,
  path: string,
  init?: RequestInit,
  timeoutMs = 8000
): Promise<BridgeResponse<T>> {
  const base = (bridgeUrl || "").replace(/\/$/, "");
  const url = `${base}${path}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    });
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}`, reachable: true };
    }
    return { ok: true, data: body as T, reachable: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, error: msg, reachable: false };
  } finally {
    clearTimeout(timer);
  }
}

export interface BridgeStatus {
  bridgeRunning: boolean;
  mt5Installed: boolean;
  mt5Running: boolean;
  connected: boolean;
  terminal?: unknown;
  login?: number;
  server?: string;
  version?: string;
}

export async function getBridgeStatus(bridgeUrl: string): Promise<BridgeResponse<BridgeStatus>> {
  const r = await call<BridgeStatus>(bridgeUrl, "/status", { method: "GET" });
  if (!r.reachable) {
    return {
      ok: false,
      reachable: false,
      error: r.error || "Bridge unreachable",
      data: { bridgeRunning: false, mt5Installed: false, mt5Running: false, connected: false },
    };
  }
  return r;
}

export async function launchMt5(bridgeUrl: string): Promise<BridgeResponse<{ launched: boolean }>> {
  return call<{ launched: boolean }>(bridgeUrl, "/launch", { method: "POST" });
}

export async function connectMt5(
  bridgeUrl: string,
  login: string,
  password: string,
  server: string
): Promise<BridgeResponse<{ connected: boolean }>> {
  return call<{ connected: boolean }>(bridgeUrl, "/connect", {
    method: "POST",
    body: JSON.stringify({ login, password, server }),
  });
}

export async function getAccount(bridgeUrl: string): Promise<BridgeResponse<Mt5Account | null>> {
  const r = await call<{ ok: boolean; account?: Mt5Account | null; error?: string }>(bridgeUrl, "/account", { method: "GET" });
  if (!r.reachable) return { ...r, data: null };
  if (!r.ok || !r.data) return { ok: false, reachable: true, error: r.error ?? "account unavailable", data: null };
  // Bridge shape: { ok, account: {...} } — unwrap.
  return { ok: !!r.data.ok, reachable: true, error: r.data.error, data: r.data.account ?? null };
}

export async function getPositions(bridgeUrl: string): Promise<BridgeResponse<Mt5Position[]>> {
  const r = await call<{ ok: boolean; positions?: Mt5Position[]; error?: string }>(bridgeUrl, "/positions", { method: "GET" });
  if (!r.reachable) return { ...r, data: [] };
  if (!r.ok || !r.data) return { ok: false, reachable: true, error: r.error ?? "positions unavailable", data: [] };
  return { ok: !!r.data.ok, reachable: true, error: r.data.error, data: r.data.positions ?? [] };
}

export async function getSymbols(bridgeUrl: string): Promise<BridgeResponse<SymbolInfo[]>> {
  const r = await call<{ ok: boolean; symbols?: SymbolInfo[]; error?: string }>(bridgeUrl, "/symbols", { method: "GET" });
  if (!r.reachable) return { ...r, data: [] };
  if (!r.ok || !r.data) return { ok: false, reachable: true, error: r.error ?? "symbols unavailable", data: [] };
  return { ok: !!r.data.ok, reachable: true, error: r.data.error, data: r.data.symbols ?? [] };
}

export async function getCandles(
  bridgeUrl: string,
  symbol: string,
  timeframe: string,
  count: number
): Promise<BridgeResponse<Candle[]>> {
  const r = await call<{ ok: boolean; candles?: Candle[]; error?: string }>(
    bridgeUrl,
    `/candles?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}&count=${count}`,
    { method: "GET" }
  );
  if (!r.reachable) return { ...r, data: [] };
  if (!r.ok || !r.data) return { ok: false, reachable: true, error: r.error ?? "candles unavailable", data: [] };
  return { ok: !!r.data.ok, reachable: true, error: r.data.error, data: r.data.candles ?? [] };
}

export async function getTick(bridgeUrl: string, symbol: string): Promise<BridgeResponse<Mt5Tick | null>> {
  const r = await call<{ ok: boolean; tick?: Mt5Tick | null; error?: string }>(
    bridgeUrl,
    `/tick?symbol=${encodeURIComponent(symbol)}`,
    { method: "GET" }
  );
  if (!r.reachable) return { ...r, data: null };
  if (!r.ok || !r.data) return { ok: false, reachable: true, error: r.error ?? "tick unavailable", data: null };
  return { ok: !!r.data.ok, reachable: true, error: r.data.error, data: r.data.tick ?? null };
}

export interface OrderRequest {
  symbol: string;
  type: OrderSide;
  lots: number;
  sl: number;
  tp: number;
  deviation?: number;
  magic?: number;
}

export async function sendOrder(
  bridgeUrl: string,
  order: OrderRequest
): Promise<BridgeResponse<{ ticket: number; price: number }>> {
  const r = await call<{ ok: boolean; ticket?: number; price?: number; error?: string; retcode?: number }>(
    bridgeUrl, "/order", { method: "POST", body: JSON.stringify(order) }
  );
  if (!r.reachable) return { ...r, data: undefined };
  if (!r.ok || !r.data) return { ok: false, reachable: true, error: r.error ?? "order failed", data: undefined };
  if (!r.data.ok) return { ok: false, reachable: true, error: r.data.error ?? `retcode=${r.data.retcode}`, data: undefined };
  return { ok: true, reachable: true, data: { ticket: r.data.ticket ?? 0, price: r.data.price ?? 0 } };
}

export async function closePosition(
  bridgeUrl: string,
  ticket: number
): Promise<BridgeResponse<{ closed: boolean }>> {
  const r = await call<{ ok: boolean; closed?: boolean; error?: string }>(bridgeUrl, "/close", {
    method: "POST",
    body: JSON.stringify({ ticket }),
  });
  if (!r.reachable) return { ...r, data: undefined };
  if (!r.ok || !r.data) return { ok: false, reachable: true, error: r.error ?? "close failed", data: undefined };
  return { ok: !!r.data.ok, reachable: true, error: r.data.error, data: { closed: !!r.data.closed } };
}

export async function closeAll(bridgeUrl: string, magic?: number): Promise<BridgeResponse<{ closed: number }>> {
  const r = await call<{ ok: boolean; closed?: number; error?: string }>(bridgeUrl, "/close-all", {
    method: "POST",
    body: JSON.stringify({ magic: magic ?? 0 }),
  });
  if (!r.reachable) return { ...r, data: undefined };
  if (!r.ok || !r.data) return { ok: false, reachable: true, error: r.error ?? "close-all failed", data: undefined };
  return { ok: !!r.data.ok, reachable: true, error: r.data.error, data: { closed: r.data.closed ?? 0 } };
}

/** Modify an open position's SL/TP. */
export async function modifyPosition(
  bridgeUrl: string,
  params: { ticket: number; sl: number; tp: number }
): Promise<BridgeResponse<{ modified: boolean }>> {
  const r = await call<{ ok: boolean; modified?: boolean; error?: string }>(bridgeUrl, "/modify", {
    method: "POST",
    body: JSON.stringify(params),
  });
  if (!r.reachable) return { ...r, data: undefined };
  if (!r.ok || !r.data) return { ok: false, reachable: true, error: r.error ?? "modify failed", data: undefined };
  return { ok: !!r.data.ok, reachable: true, error: r.data.error, data: { modified: !!r.data.modified } };
}

/** Place a pending order (stop/limit). */
export async function placePendingOrder(
  bridgeUrl: string,
  params: {
    symbol: string;
    type: "BUY_STOP" | "SELL_STOP" | "BUY_LIMIT" | "SELL_LIMIT";
    lots: number;
    price: number;
    sl: number;
    tp: number;
    expiration?: number; // unix seconds
  }
): Promise<BridgeResponse<{ ticket: number; price: number }>> {
  const r = await call<{ ok: boolean; ticket?: number; price?: number; error?: string; retcode?: number }>(
    bridgeUrl,
    "/pending-order",
    { method: "POST", body: JSON.stringify(params) }
  );
  if (!r.reachable) return { ...r, data: undefined };
  if (!r.ok || !r.data) return { ok: false, reachable: true, error: r.error ?? "pending-order failed", data: undefined };
  if (!r.data.ok) return { ok: false, reachable: true, error: r.data.error ?? `retcode=${r.data.retcode}`, data: undefined };
  return { ok: true, reachable: true, data: { ticket: r.data.ticket ?? 0, price: r.data.price ?? 0 } };
}

/** Cancel (delete) a pending order by ticket. */
export async function cancelPendingOrder(
  bridgeUrl: string,
  ticket: number
): Promise<BridgeResponse<{ cancelled: boolean }>> {
  const r = await call<{ ok: boolean; cancelled?: boolean; error?: string }>(bridgeUrl, "/cancel-pending", {
    method: "POST",
    body: JSON.stringify({ ticket }),
  });
  if (!r.reachable) return { ...r, data: undefined };
  if (!r.ok || !r.data) return { ok: false, reachable: true, error: r.error ?? "cancel-pending failed", data: undefined };
  return { ok: !!r.data.ok, reachable: true, error: r.data.error, data: { cancelled: !!r.data.cancelled } };
}

/** Get all active pending orders from the bridge. */
export async function getPendingOrders(bridgeUrl: string): Promise<BridgeResponse<Mt5PendingOrder[]>> {
  const r = await call<{ ok: boolean; orders?: Mt5PendingOrder[]; error?: string }>(bridgeUrl, "/pending-orders", {
    method: "GET",
  });
  if (!r.reachable) return { ...r, data: [] };
  if (!r.ok || !r.data) return { ok: false, reachable: true, error: r.error ?? "pending-orders unavailable", data: [] };
  return { ok: !!r.data.ok, reachable: true, error: r.data.error, data: r.data.orders ?? [] };
}

/** Partially close a position (reduce volume by `volume` lots). */
export async function partialClose(
  bridgeUrl: string,
  params: { ticket: number; volume: number }
): Promise<BridgeResponse<{ closed: boolean; closePrice: number; remainingVolume: number }>> {
  const r = await call<{ ok: boolean; closed?: boolean; closePrice?: number; remainingVolume?: number; error?: string }>(
    bridgeUrl,
    "/partial-close",
    { method: "POST", body: JSON.stringify(params) }
  );
  if (!r.reachable) return { ...r, data: undefined };
  if (!r.ok || !r.data) return { ok: false, reachable: true, error: r.error ?? "partial-close failed", data: undefined };
  return {
    ok: !!r.data.ok,
    reachable: true,
    error: r.data.error,
    data: {
      closed: !!r.data.closed,
      closePrice: r.data.closePrice ?? 0,
      remainingVolume: r.data.remainingVolume ?? 0,
    },
  };
}

/** Shape returned by the bridge for pending orders. */
export interface Mt5PendingOrder {
  ticket: number;
  symbol: string;
  type: string; // BUY_STOP | SELL_STOP | BUY_LIMIT | SELL_LIMIT
  volume: number;
  price: number;
  sl: number;
  tp: number;
  expiration: number | null;
  openTime?: string;
}

/**
 * Generate deterministic mock candles for preview when the bridge is unreachable.
 * Produces a realistic-looking random walk around a base price.
 */
export function mockCandles(symbol: string, count: number, timeframe: string): Candle[] {
  const base =
    symbol.startsWith("XAU") ? 2350 :
    symbol.startsWith("USDJPY") ? 156.5 :
    symbol.startsWith("GBP") ? 1.27 :
    1.085;
  const vol =
    symbol.startsWith("XAU") ? 1.5 :
    symbol.startsWith("USDJPY") ? 0.08 :
    0.0006;
  const stepSec =
    timeframe === "M1" ? 60 :
    timeframe === "M5" ? 300 :
    timeframe === "M15" ? 900 :
    timeframe === "H1" ? 3600 : 900;
  const now = Math.floor(Date.now() / 1000);
  const start = now - count * stepSec;
  const out: Candle[] = [];
  let price = base;
  // simple PRNG for deterministic output
  let seed = symbol.split("").reduce((a, c) => a + c.charCodeAt(0), 0) + count;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  for (let i = 0; i < count; i++) {
    const open = price;
    const drift = (rnd() - 0.5) * vol * 2;
    const close = Math.max(0.0001, open + drift);
    const high = Math.max(open, close) + rnd() * vol;
    const low = Math.min(open, close) - rnd() * vol;
    out.push({
      time: start + i * stepSec,
      open: round(open, base),
      high: round(high, base),
      low: round(low, base),
      close: round(close, base),
      volume: Math.floor(rnd() * 1000) + 100,
    });
    price = close;
  }
  return out;
}

function round(v: number, base: number): number {
  const decimals = base > 100 ? 2 : base > 10 ? 3 : 5;
  return Number(v.toFixed(decimals));
}

export function mockTick(symbol: string): Mt5Tick {
  const c = mockCandles(symbol, 3, "M1");
  const last = c[c.length - 1];
  const spread = symbol.startsWith("XAU") ? 0.3 : symbol.startsWith("USDJPY") ? 0.01 : 0.00003;
  return {
    symbol,
    bid: last.close,
    ask: Number((last.close + spread).toFixed(5)),
    last: last.close,
    time: new Date(),
  };
}

export const MAGIC_NUMBER = 88421; // FINEX magic for orders placed by this bot

// ---------------------------------------------------------------------------
// Bridge-side engine endpoints (trailing/BE loop + deal history)
// ---------------------------------------------------------------------------

/** Fetch closed deals (DEAL_ENTRY_OUT) for reconciliation. */
export async function getDeals(
  bridgeUrl: string,
  fromUnix: number,
  toUnix: number
): Promise<BridgeResponse<Mt5Deal[]>> {
  const r = await call<{ ok: boolean; deals?: Mt5Deal[]; error?: string }>(
    bridgeUrl,
    `/deals?from_unix=${fromUnix}&to_unix=${toUnix}`,
    { method: "GET" }
  );
  if (!r.reachable) return { ...r, data: [] };
  if (!r.ok || !r.data) return { ok: false, reachable: true, error: r.error ?? "deals unavailable", data: [] };
  return { ok: !!r.data.ok, reachable: true, error: r.data.error, data: r.data.deals ?? [] };
}

/** Enable/disable bridge-side trailing for one ticket (5s fast loop). */
export async function setBridgeTrailing(
  bridgeUrl: string,
  params: { ticket: number; symbol: string; enabled: boolean; trailingPips: number; activationPips: number }
): Promise<BridgeResponse<{ tracked: number }>> {
  const r = await call<{ ok: boolean; tracked?: number; error?: string }>(bridgeUrl, "/trailing/set", {
    method: "POST",
    body: JSON.stringify(params),
  });
  if (!r.reachable) return { ...r, data: undefined };
  if (!r.ok || !r.data) return { ok: false, reachable: true, error: r.error ?? "trailing/set failed", data: undefined };
  return { ok: !!r.data.ok, reachable: true, error: r.data.error, data: { tracked: r.data.tracked ?? 0 } };
}

/** Read the bridge-side trailing/BE engine state. */
export async function getBridgeTrailingState(
  bridgeUrl: string
): Promise<BridgeResponse<BridgeTrailingState>> {
  const r = await call<{ ok: boolean; trailing?: BridgeTrailingState["trailing"]; breakEven?: BridgeTrailingState["breakEven"]; error?: string }>(
    bridgeUrl,
    "/trailing/state",
    { method: "GET" }
  );
  if (!r.reachable) return { ...r, data: { trailing: {}, breakEven: { enabled: false, triggerPips: 10, offsetPips: 1 } } };
  if (!r.ok || !r.data) return { ok: false, reachable: true, error: r.error ?? "trailing/state failed", data: { trailing: {}, breakEven: { enabled: false, triggerPips: 10, offsetPips: 1 } } };
  return {
    ok: !!r.data.ok,
    reachable: true,
    error: r.data.error,
    data: { trailing: r.data.trailing ?? {}, breakEven: r.data.breakEven ?? { enabled: false, triggerPips: 10, offsetPips: 1 } },
  };
}

/** Push auto break-even configuration to the bridge-side engine. */
export async function pushBreakEvenConfig(
  bridgeUrl: string,
  cfg: { enabled: boolean; triggerPips: number; offsetPips: number }
): Promise<BridgeResponse<unknown>> {
  const r = await call<{ ok: boolean; error?: string }>(bridgeUrl, "/config/be", {
    method: "POST",
    body: JSON.stringify(cfg),
  });
  if (!r.reachable) return { ...r, data: undefined };
  return { ok: r.ok && !!r.data?.ok, reachable: true, error: r.data?.error, data: r.data };
}
