import type { Candle, Mt5Account, Mt5Position, Mt5Tick, OrderSide, SymbolInfo } from "@/types";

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
  const r = await call<Mt5Account | null>(bridgeUrl, "/account", { method: "GET" });
  if (!r.reachable) return { ...r, data: null };
  return r;
}

export async function getPositions(bridgeUrl: string): Promise<BridgeResponse<Mt5Position[]>> {
  const r = await call<Mt5Position[]>(bridgeUrl, "/positions", { method: "GET" });
  if (!r.reachable) return { ...r, data: [] };
  return r;
}

export async function getSymbols(bridgeUrl: string): Promise<BridgeResponse<SymbolInfo[]>> {
  const r = await call<SymbolInfo[]>(bridgeUrl, "/symbols", { method: "GET" });
  if (!r.reachable) return { ...r, data: [] };
  return r;
}

export async function getCandles(
  bridgeUrl: string,
  symbol: string,
  timeframe: string,
  count: number
): Promise<BridgeResponse<Candle[]>> {
  const r = await call<Candle[]>(
    bridgeUrl,
    `/candles?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}&count=${count}`,
    { method: "GET" }
  );
  if (!r.reachable) return { ...r, data: [] };
  return r;
}

export async function getTick(bridgeUrl: string, symbol: string): Promise<BridgeResponse<Mt5Tick | null>> {
  const r = await call<Mt5Tick | null>(
    bridgeUrl,
    `/tick?symbol=${encodeURIComponent(symbol)}`,
    { method: "GET" }
  );
  if (!r.reachable) return { ...r, data: null };
  return r;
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
  return call<{ ticket: number; price: number }>(bridgeUrl, "/order", {
    method: "POST",
    body: JSON.stringify(order),
  });
}

export async function closePosition(
  bridgeUrl: string,
  ticket: number
): Promise<BridgeResponse<{ closed: boolean }>> {
  return call<{ closed: boolean }>(bridgeUrl, "/close", {
    method: "POST",
    body: JSON.stringify({ ticket }),
  });
}

export async function closeAll(bridgeUrl: string, magic?: number): Promise<BridgeResponse<{ closed: number }>> {
  return call<{ closed: number }>(bridgeUrl, "/close-all", {
    method: "POST",
    body: JSON.stringify({ magic: magic ?? 0 }),
  });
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
