import type { Mt5Position, OrderSide, PairConfig } from "@/types";

/** Hardcoded correlation matrix between the four supported pairs. */
export const CORRELATION_MATRIX: Record<string, Record<string, number>> = {
  XAUUSD: { XAUUSD: 1, EURUSD: 0.45, GBPUSD: 0.5, USDJPY: -0.55 },
  EURUSD: { XAUUSD: 0.45, EURUSD: 1, GBPUSD: 0.85, USDJPY: -0.65 },
  GBPUSD: { XAUUSD: 0.5, EURUSD: 0.85, GBPUSD: 1, USDJPY: -0.6 },
  USDJPY: { XAUUSD: -0.55, EURUSD: -0.65, GBPUSD: -0.6, USDJPY: 1 },
};

/** Get correlation between two symbols (0 when unknown). */
export function correlation(a: string, b: string): number {
  if (a === b) return 1;
  return CORRELATION_MATRIX[a]?.[b] ?? 0;
}

/**
 * Currency exposure from a set of open positions. Each pair contributes signed
 * notional to two currencies. Returns net exposure per currency in % of equity.
 *
 * BUY XAUUSD => +XAU -USD
 * SELL XAUUSD => -XAU +USD
 * BUY EURUSD => +EUR -USD
 * BUY USDJPY => +USD -JPY
 */
export function currencyExposure(
  positions: Mt5Position[],
  pairs: PairConfig[],
  equity: number
): { USD: number; EUR: number; GBP: number; JPY: number; XAU: number } {
  const out = { USD: 0, EUR: 0, GBP: 0, JPY: 0, XAU: 0 };
  if (equity <= 0) return out;
  for (const p of positions) {
    const pair = pairs.find((x) => x.symbol === p.symbol);
    const contractSize = p.symbol.startsWith("XAU") ? 100 : 100000;
    const notional = p.openPrice * p.volume * contractSize;
    const sign = p.type === "BUY" ? 1 : -1;
    const pct = (notional * sign / equity) * 100;
    if (p.symbol === "XAUUSD") {
      out.XAU += pct;
      out.USD -= pct;
    } else if (p.symbol === "EURUSD") {
      out.EUR += pct;
      out.USD -= pct;
    } else if (p.symbol === "GBPUSD") {
      out.GBP += pct;
      out.USD -= pct;
    } else if (p.symbol === "USDJPY") {
      out.USD += pct;
      out.JPY -= pct;
    }
  }
  // round to 2 decimals
  for (const k of Object.keys(out) as (keyof typeof out)[]) {
    out[k] = Math.round(out[k] * 100) / 100;
  }
  return out;
}

/**
 * Check whether opening a new position would create a correlated cluster.
 * Returns a human-readable warning string when:
 *  - a position exists in a different symbol with |correlation| > 0.7, AND
 *  - the new position's directional bias matches the existing one (both
 *    USD-bullish or both USD-bearish).
 *
 * Otherwise returns null.
 */
export function correlationWarning(
  positions: Mt5Position[],
  newSymbol: string,
  newSide: OrderSide,
  _pairs: PairConfig[]
): string | null {
  for (const p of positions) {
    if (p.symbol === newSymbol) continue;
    const c = correlation(p.symbol, newSymbol);
    if (Math.abs(c) < 0.7) continue;
    // Determine USD bias: for USD-quoted pairs (XAU/EUR/GBP vs USD), BUY = USD-bearish.
    // For USDJPY, BUY = USD-bullish. So align by sign of correlation:
    //  - correlation > 0 means the two pairs move together. Same side = same bias.
    //  - correlation < 0 means opposite. Opposite side = same bias.
    const sameBias = c > 0 ? p.type === newSide : p.type !== newSide;
    if (sameBias) {
      const dir = c > 0 ? "positive" : "negative";
      return `High ${dir} correlation (${c.toFixed(2)}) with existing ${p.symbol} ${p.type} position (${p.ticket}). Concentrated risk.`;
    }
  }
  return null;
}
