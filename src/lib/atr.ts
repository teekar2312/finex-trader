import type { Candle, DynamicStops } from "@/types";

/**
 * ATR-based dynamic SL/TP.
 *
 * Fixed-pip stops are blind to volatility: 40 pips on XAUUSD is nothing during
 * NFP but generous in the Asian lull. When enabled, SL and TP are derived from
 * the Average True Range so the stop adapts to current conditions:
 *
 *   SL = ATR x atrSlMultiplier   (clamped to [5 pips, pair maxSlPips])
 *   TP = ATR x atrTpMultiplier   (clamped to [8 pips, pair targetPips x 1.5])
 */

/** True Range series for a candle list. */
export function trueRanges(candles: Candle[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const prev = candles[i - 1];
    out.push(Math.max(c.high - c.low, Math.abs(c.high - prev.close), Math.abs(c.low - prev.close)));
  }
  return out;
}

/** Simple ATR (mean of the last `period` true ranges), in PRICE units. */
export function atrPrice(candles: Candle[], period = 14): number {
  if (candles.length < 2) return 0;
  const trs = trueRanges(candles).slice(-Math.max(1, period));
  return trs.reduce((s, x) => s + x, 0) / trs.length;
}

/** ATR expressed in pips. */
export function atrPips(candles: Candle[], period: number, pipSize: number): number {
  if (pipSize <= 0) return 0;
  return atrPrice(candles, period) / pipSize;
}

/**
 * Derive SL/TP in pips from ATR. Falls back to the pair's fixed values when
 * ATR is unavailable (not enough candles).
 */
export function dynamicStops(params: {
  candles: Candle[];
  atrPeriod: number;
  atrSlMultiplier: number;
  atrTpMultiplier: number;
  pipSize: number;
  maxSlPips: number;
  targetPips: number;
}): DynamicStops {
  const atr = atrPips(params.candles, params.atrPeriod, params.pipSize);
  const fallbackSl = Math.min(params.maxSlPips, Math.max(5, params.maxSlPips));
  if (atr <= 0) {
    return { slPips: fallbackSl, tpPips: params.targetPips, atrPips: 0 };
  }
  const slPips = clamp(atr * params.atrSlMultiplier, 5, Math.max(5, params.maxSlPips));
  const tpPips = clamp(atr * params.atrTpMultiplier, 8, params.targetPips * 1.5);
  return {
    slPips: Math.round(slPips * 10) / 10,
    tpPips: Math.round(tpPips * 10) / 10,
    atrPips: Math.round(atr * 10) / 10,
  };
}

function clamp(v: number, lo: number, hi: number): number {
  if (hi < lo) hi = lo;
  return Math.min(hi, Math.max(lo, v));
}
