import type { AiSignal, Candle, NewsEvent } from "@/types";

export interface StrategyCtx {
  candlesM15: Candle[];
  candlesM5: Candle[];
  candlesM1: Candle[];
  news: NewsEvent[];
  currentPrice: number;
  maxSlPips: number;
  targetPips: number;
  pipSize: number; // price-per-pip
  digits: number;
  equity: number;
  riskPercent: number;
  pipValue: number;
  sizeMultiplier: number;
}

export interface StrategyOutput {
  signal: AiSignal;
  notes: string;
}

function round(v: number, digits: number): number {
  return Number(v.toFixed(digits));
}

function pipToPrice(pips: number, pipSize: number): number {
  return pips * pipSize;
}

function ema(values: number[], period: number): number[] {
  const out: number[] = [];
  const k = 2 / (period + 1);
  let prev = values[0] ?? 0;
  for (let i = 0; i < values.length; i++) {
    prev = i === 0 ? values[0] : values[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

function atr(candles: Candle[], period = 14): number {
  if (candles.length < 2) return 0;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const prev = candles[i - 1];
    const tr = Math.max(c.high - c.low, Math.abs(c.high - prev.close), Math.abs(c.low - prev.close));
    trs.push(tr);
  }
  const slice = trs.slice(-period);
  return slice.reduce((s, x) => s + x, 0) / slice.length;
}

function lotsFromRisk(ctx: StrategyCtx, stopPips: number): number {
  if (stopPips <= 0) return 0;
  const base = (ctx.equity * ctx.riskPercent) / 100 / (stopPips * ctx.pipValue);
  const adj = base * ctx.sizeMultiplier;
  return Math.max(0.01, Math.round(adj * 100) / 100);
}

/** Strategi B - 15-min Breakout. */
export function breakout15(ctx: StrategyCtx): StrategyOutput {
  const c = ctx.candlesM15;
  if (c.length < 2) {
    return { notes: "Not enough M15 candles", signal: hold(ctx) };
  }
  // find the most recent high-impact news within last 60 min
  const now = Date.now();
  const recentNews = ctx.news.find((n) => {
    const dt = now - n.time.getTime();
    return dt >= 0 && dt <= 60 * 60 * 1000;
  });
  const refCandles = recentNews
    ? c.slice(-4) // last hour of M15
    : c.slice(-2, -1);
  if (refCandles.length === 0) return { notes: "No reference candle", signal: hold(ctx) };

  const hi = Math.max(...refCandles.map((x) => x.high));
  const lo = Math.min(...refCandles.map((x) => x.low));
  const price = ctx.currentPrice;
  const breakoutUp = price > hi;
  const breakoutDown = price < lo;
  if (!breakoutUp && !breakoutDown) {
    return {
      notes: `Waiting for breakout of M15 range [${round(lo, ctx.digits)} - ${round(hi, ctx.digits)}]`,
      signal: hold(ctx),
    };
  }
  const side: "BUY" | "SELL" = breakoutUp ? "BUY" : "SELL";
  const stopPips = Math.min(ctx.maxSlPips, Math.max(5, Math.abs(hi - lo) / ctx.pipSize));
  const entry = price;
  const sl = side === "BUY" ? entry - pipToPrice(stopPips, ctx.pipSize) : entry + pipToPrice(stopPips, ctx.pipSize);
  const tp = side === "BUY" ? entry + pipToPrice(ctx.targetPips, ctx.pipSize) : entry - pipToPrice(ctx.targetPips, ctx.pipSize);
  return {
    notes: `15-min breakout ${side}. Range hi=${round(hi, ctx.digits)} lo=${round(lo, ctx.digits)}.`,
    signal: {
      action: side,
      confidence: 62,
      entry: round(entry, ctx.digits),
      sl: round(sl, ctx.digits),
      tp: round(tp, ctx.digits),
      lots: lotsFromRisk(ctx, stopPips),
      reasoning: `Breakout ${side === "BUY" ? "above" : "below"} the M15 range established ${recentNews ? "after news" : "in prior candles"}. SL ${stopPips.toFixed(1)} pips, target ${ctx.targetPips} pips.`,
      strategy_used: "breakout15",
    },
  };
}

/** Strategi A - Fade the Spike. */
export function fadeSpike(ctx: StrategyCtx): StrategyOutput {
  const c = ctx.candlesM5;
  if (c.length < 6) return { notes: "Not enough M5 candles", signal: hold(ctx) };
  // RSI(14) on closes
  const closes = c.map((x) => x.close);
  const rsi = rsiCalc(closes, 14);
  const last = c[c.length - 1];
  const lookback = c.slice(-6);
  const hi = Math.max(...lookback.map((x) => x.high));
  const lo = Math.min(...lookback.map((x) => x.low));
  const price = ctx.currentPrice;
  const nearHigh = Math.abs(price - hi) / hi < 0.0008;
  const nearLow = Math.abs(price - lo) / lo < 0.0008;

  if (rsi > 70 && nearHigh) {
    const stopPips = Math.min(ctx.maxSlPips, 12);
    const entry = price;
    const sl = hi + pipToPrice(2, ctx.pipSize);
    const tp = entry - pipToPrice(ctx.targetPips, ctx.pipSize);
    return {
      notes: `Fade spike: RSI ${rsi.toFixed(0)} overbought near range high`,
      signal: {
        action: "SELL",
        confidence: 58,
        entry: round(entry, ctx.digits),
        sl: round(sl, ctx.digits),
        tp: round(tp, ctx.digits),
        lots: lotsFromRisk(ctx, stopPips),
        reasoning: `Spike into resistance with RSI ${rsi.toFixed(0)} (>70). Fade with counter-trend SELL, target ${ctx.targetPips} pips.`,
        strategy_used: "fade-spike",
      },
    };
  }
  if (rsi < 30 && nearLow) {
    const stopPips = Math.min(ctx.maxSlPips, 12);
    const entry = price;
    const sl = lo - pipToPrice(2, ctx.pipSize);
    const tp = entry + pipToPrice(ctx.targetPips, ctx.pipSize);
    return {
      notes: `Fade spike: RSI ${rsi.toFixed(0)} oversold near range low`,
      signal: {
        action: "BUY",
        confidence: 58,
        entry: round(entry, ctx.digits),
        sl: round(sl, ctx.digits),
        tp: round(tp, ctx.digits),
        lots: lotsFromRisk(ctx, stopPips),
        reasoning: `Spike into support with RSI ${rsi.toFixed(0)} (<30). Fade with counter-trend BUY, target ${ctx.targetPips} pips.`,
        strategy_used: "fade-spike",
      },
    };
  }
  return { notes: `No fade setup: RSI ${rsi.toFixed(0)}, not at S/R extreme`, signal: hold(ctx) };
}

/** Trend Follow - EMA 9/21 crossover + ATR filter. */
export function trendFollow(ctx: StrategyCtx): StrategyOutput {
  const c = ctx.candlesM5;
  if (c.length < 25) return { notes: "Not enough M5 candles for EMA", signal: hold(ctx) };
  const closes = c.map((x) => x.close);
  const e9 = ema(closes, 9);
  const e21 = ema(closes, 21);
  const i = closes.length - 1;
  const a = atr(c, 14);
  const crossedUp = e9[i] > e21[i] && e9[i - 1] <= e21[i - 1];
  const crossedDown = e9[i] < e21[i] && e9[i - 1] >= e21[i - 1];
  const trendingUp = e9[i] > e21[i];
  const price = ctx.currentPrice;
  if (crossedUp && a > 0) {
    const stopPips = Math.min(ctx.maxSlPips, Math.max(8, (a / ctx.pipSize) * 1.2));
    const entry = price;
    const sl = entry - pipToPrice(stopPips, ctx.pipSize);
    const tp = entry + pipToPrice(ctx.targetPips, ctx.pipSize);
    return {
      notes: `EMA9 crossed above EMA21, ATR=${(a / ctx.pipSize).toFixed(1)} pips`,
      signal: {
        action: "BUY",
        confidence: 60,
        entry: round(entry, ctx.digits),
        sl: round(sl, ctx.digits),
        tp: round(tp, ctx.digits),
        lots: lotsFromRisk(ctx, stopPips),
        reasoning: `EMA9/EMA21 bullish crossover with ATR confirmation (${(a / ctx.pipSize).toFixed(1)} pips). Trend-follow BUY.`,
        strategy_used: "trend-follow",
      },
    };
  }
  if (crossedDown && a > 0) {
    const stopPips = Math.min(ctx.maxSlPips, Math.max(8, (a / ctx.pipSize) * 1.2));
    const entry = price;
    const sl = entry + pipToPrice(stopPips, ctx.pipSize);
    const tp = entry - pipToPrice(ctx.targetPips, ctx.pipSize);
    return {
      notes: `EMA9 crossed below EMA21, ATR=${(a / ctx.pipSize).toFixed(1)} pips`,
      signal: {
        action: "SELL",
        confidence: 60,
        entry: round(entry, ctx.digits),
        sl: round(sl, ctx.digits),
        tp: round(tp, ctx.digits),
        lots: lotsFromRisk(ctx, stopPips),
        reasoning: `EMA9/EMA21 bearish crossover with ATR confirmation. Trend-follow SELL.`,
        strategy_used: "trend-follow",
      },
    };
  }
  return {
    notes: `No crossover: EMA9 ${trendingUp ? ">" : "<"} EMA21, awaiting cross`,
    signal: hold(ctx),
  };
}

/** News-only - trade only when high-impact USD news just released. */
export function newsOnly(ctx: StrategyCtx): StrategyOutput {
  const now = Date.now();
  const ev = ctx.news
    .filter((n) => n.impact === "high" && (n.country === "USD" || /us|fed|dollar/i.test(n.country)))
    .map((n) => ({ n, mins: (now - n.time.getTime()) / 60000 }))
    .filter((x) => x.mins >= 0 && x.mins <= 30)
    .sort((a, b) => a.mins - b.mins)[0];

  if (!ev) return { notes: "No high-impact USD news in the last 30 min", signal: hold(ctx) };

  // Phase 1 (0-2 min): no entry
  if (ev.mins <= 2) {
    return { notes: `Phase 1 (no-entry zone) for ${ev.n.event}, ${ev.mins.toFixed(1)} min in`, signal: hold(ctx) };
  }

  // Use Tiga Angka Emas: derive USD bias
  const parse = (s?: string | null) => {
    if (!s) return null;
    const m = String(s).replace(/[^0-9.\-]/g, "");
    const v = Number(m);
    return Number.isFinite(v) ? v : null;
  };
  const f = parse(ev.n.forecast);
  const a = parse(ev.n.actual);
  if (f === null || a === null) {
    return { notes: `${ev.n.event}: actual/forecast not yet available`, signal: hold(ctx) };
  }
  const dev = a - f;
  const inverse = /unemploy|jobless|claims/i.test(ev.n.event);
  let usdUp = dev >= 0;
  if (inverse) usdUp = !usdUp;

  // For USD-quoted pairs: USD up => XAU/EUR/GBP down, USDJPY up
  const isJpy = ctx.candlesM5.length > 0; // not used for logic, placeholder
  void isJpy;
  const symbol = ctx.candlesM5[0] ? "" : "";
  void symbol;
  const price = ctx.currentPrice;
  // determine side from symbol: if symbol contains USD as quote (EURUSD, GBPUSD, XAUUSD) -> USD up means SELL
  // USDJPY -> USD up means BUY
  // We pass the symbol via ctx.digits heuristics? Better: caller sets pipSize; we infer JPY by digits==3 or price>100 gold
  const jpyLike = ctx.digits === 3;
  const side: "BUY" | "SELL" = usdUp ? (jpyLike ? "BUY" : "SELL") : (jpyLike ? "SELL" : "BUY");
  const stopPips = Math.min(ctx.maxSlPips, jpyLike ? 15 : 20);
  const entry = price;
  const sl = side === "BUY" ? entry - pipToPrice(stopPips, ctx.pipSize) : entry + pipToPrice(stopPips, ctx.pipSize);
  const tp = side === "BUY" ? entry + pipToPrice(ctx.targetPips, ctx.pipSize) : entry - pipToPrice(ctx.targetPips, ctx.pipSize);
  return {
    notes: `${ev.n.event}: Actual=${a} vs Forecast=${f} (dev ${dev >= 0 ? "+" : ""}${dev.toFixed(2)}) => USD ${usdUp ? "UP" : "DOWN"} => ${side}`,
    signal: {
      action: side,
      confidence: Math.min(80, 55 + Math.min(25, Math.abs(dev) * 10)),
      entry: round(entry, ctx.digits),
      sl: round(sl, ctx.digits),
      tp: round(tp, ctx.digits),
      lots: lotsFromRisk(ctx, stopPips),
      reasoning: `${ev.n.event} released: Actual ${a} vs Forecast ${f} (deviation ${dev >= 0 ? "+" : ""}${dev.toFixed(2)}). ${inverse ? "Inverse (unemployment) " : ""}USD bias ${usdUp ? "UP" : "DOWN"}. Phase ${ev.mins <= 15 ? "2 primary entry" : "3 stabilization"}. ${side}.`,
      strategy_used: "news-only",
    },
  };
}

function hold(ctx: StrategyCtx): AiSignal {
  return {
    action: "HOLD",
    confidence: 0,
    entry: ctx.currentPrice,
    sl: 0,
    tp: 0,
    lots: 0,
    reasoning: "No actionable setup.",
    strategy_used: "",
  };
}

function rsiCalc(closes: number[], period = 14): number {
  if (closes.length < period + 1) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  const avgG = gains / period;
  const avgL = losses / period;
  if (avgL === 0) return 100;
  const rs = avgG / avgL;
  return 100 - 100 / (1 + rs);
}
