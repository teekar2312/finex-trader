import type { Candle, NewsEvent, RiskStatus, SessionState, StrategyId } from "@/types";

export interface MarketContext {
  symbol: string;
  display: string;
  currentPrice: number;
  candlesM1: Candle[];
  candlesM5: Candle[];
  candlesM15: Candle[];
  session: SessionState;
  risk: RiskStatus;
  news: NewsEvent[];
  strategy: StrategyId;
  riskPercent: number;
  maxSlPips: number;
  targetPips: number;
  pipValue: number;
  equity: number;
}

export const STRATEGY_RULES: Record<StrategyId, string> = {
  "breakout15":
    "Strategi B - 15-min Breakout: Wait 15 minutes after a high-impact news release. Mark the high and low of the M15 candle that formed during/after the news. Enter on a break of that high (BUY) or low (SELL). Place SL on the opposite side of the range. Target the configured pip target.",
  "fade-spike":
    "Strategi A - Fade the Spike: After an initial spike hits clear support/resistance AND RSI/Stochastic is extreme (overbought >70 / oversold <30), enter counter-trend. Target 10-15 pips. SL beyond the spike extreme.",
  "trend-follow":
    "Trend Follow: EMA 9/21 crossover with ATR filter. When EMA9 crosses above EMA21 and ATR confirms expanding volatility, BUY. When EMA9 crosses below EMA21, SELL. Only for non-news periods.",
  "news-only":
    "News-only: Only trade when a high-impact USD news event has just released (Actual known). Apply Tiga Angka Emas logic: compare Previous/Forecast/Actual. For USD-paired assets: NFP/Retail/CPI/PPI/GDP/PMI Actual>Forecast => USD up => XAU/EUR/GBP down, USDJPY up. Unemployment Actual>Forecast => USD down. Respect 3-phase timing: no entry 0-2min (phase 1), primary entry 2-15min (phase 2), stabilization 15+min (phase 3).",
};

function summarize(c: Candle[]): string {
  if (!c.length) return "no data";
  const last = c[c.length - 1];
  const prev = c[c.length - 2] ?? last;
  const highs = c.map((x) => x.high);
  const lows = c.map((x) => x.low);
  const max = Math.max(...highs);
  const min = Math.min(...lows);
  return `last(O=${last.open} H=${last.high} L=${last.low} C=${last.close} V=${last.volume}); prevClose=${prev.close}; rangeHi=${max}; rangeLo=${min}; n=${c.length}`;
}

export function buildPrompt(ctx: MarketContext): string {
  const sessionNames = ctx.session.activeSessions.map((s) => s.name).join(", ") || "none";
  const newsBlock =
    ctx.news.length === 0
      ? "No high-impact USD news in the active window."
      : ctx.news
          .slice(0, 5)
          .map((n) => `- ${n.event} (${n.country}, ${n.impact}) prev=${n.previous ?? "n/a"} fcst=${n.forecast ?? "n/a"} actual=${n.actual ?? "pending"} at ${n.time.toISOString()}`)
          .join("\n");

  const rules = STRATEGY_RULES[ctx.strategy];

  return `You are a disciplined forex scalping analyst for FINEX Indonesia (REAL account, MetaTrader 5).
Analyze the market for ${ctx.display} (${ctx.symbol}) and return ONE JSON signal.

CURRENT MARKET
- Price (last): ${ctx.currentPrice}
- M1 candles: ${summarize(ctx.candlesM1)}
- M5 candles: ${summarize(ctx.candlesM5)}
- M15 candles: ${summarize(ctx.candlesM15)}

SESSION (server time UTC)
- Active sessions: ${sessionNames}
- Weekend: ${ctx.session.isWeekend ? "YES (no trading)" : "no"}
- Trading allowed: ${ctx.session.tradingAllowed ? "YES" : "NO - " + (ctx.session.blockReason ?? "")}

NEWS (Tiga Angka Emas - Previous/Forecast/Actual)
${newsBlock}

RISK BUDGET
- Equity: ${ctx.equity} ${ctx.risk}
- Risk per trade: ${ctx.riskPercent}%
- Max SL: ${ctx.maxSlPips} pips | Target: ${ctx.targetPips} pips
- Pip value/lot: ${ctx.pipValue}
- Open risk now: ${ctx.risk.openRiskPct.toFixed(2)}% (max ${ctx.risk.maxAggregateRiskPct === 0 ? 4 : 4}%)
- Leverage used: ${ctx.risk.leverageUsed.toFixed(1)}x (max ${ctx.risk.maxLeverage}x)
- Daily P&L: ${ctx.risk.dailyPnlPct.toFixed(2)}% (stop at -${ctx.risk.dailyStopPct}%)
- Drawdown from peak: ${ctx.risk.drawdownFromPeakPct.toFixed(2)}% (size multiplier ${ctx.risk.sizeMultiplier})

STRATEGY IN USE
${rules}

POSITION SIZING
Lots = (Equity * Risk%) / (stop_pips * pip_value). Apply size multiplier ${ctx.risk.sizeMultiplier} from the drawdown ladder.

OUTPUT FORMAT (JSON only, no markdown, no prose)
{
  "action": "BUY" | "SELL" | "HOLD",
  "confidence": 0-100,
  "entry": <number>,
  "sl": <number>,
  "tp": <number>,
  "lots": <number, 2 decimals>,
  "reasoning": "<concise explanation referencing the strategy and data>",
  "strategy_used": "${ctx.strategy}"
}
Rules: If trading is not allowed or risk is exhausted, return HOLD with confidence <= 20. SL must respect max ${ctx.maxSlPips} pips. Lots must use the drawdown multiplier. Respond with JSON only.`;
}

export function parseAiResponse(raw: string): Record<string, unknown> | null {
  // Extract the first JSON object from the text.
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  const slice = raw.slice(start, end + 1);
  try {
    return JSON.parse(slice);
  } catch {
    return null;
  }
}
