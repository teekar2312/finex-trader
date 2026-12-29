// FINEX Indonesia Trader - shared types

export type DisplayMode = "compact" | "dense" | "minimal";
export type TradingMode = "manual" | "semi-auto" | "full-auto";
export type AiProvider = "groq" | "ollama" | "ensemble";
export type OrderSide = "BUY" | "SELL";
export type StrategyId = "breakout15" | "fade-spike" | "trend-follow" | "news-only";

export interface SessionInfo {
  id: "sydney" | "tokyo" | "london" | "newyork";
  name: string;
  region: string;
  startUtc: number; // hour 0-23
  endUtc: number;   // hour 0-23 (may be < start for overnight)
  color: string;
}

export interface SessionState {
  nowUtc: Date;
  nowJakarta: Date;
  utcHour: number;       // 0-24 (decimal)
  isWeekend: boolean;    // Sat/Sun in UTC
  activeSessions: SessionInfo[];
  overlaps: { id: string; name: string; sessions: string[]; startUtc: number; endUtc: number; color: string }[];
  tradingAllowed: boolean;
  blockReason: string | null;
  nextSession: { name: string; opensAtUtc: Date } | null;
}

export interface Mt5Account {
  login: number;
  name: string;
  server: string;
  currency: string;
  leverage: number;
  balance: number;
  equity: number;
  margin: number;
  freeMargin: number;
  marginLevel: number | null;
  profit: number;
}

export interface Mt5Position {
  ticket: number;
  symbol: string;
  type: OrderSide;
  volume: number;
  openPrice: number;
  sl: number;
  tp: number;
  profit: number;
  openTime: Date;
  swap: number;
  comment: string;
}

export interface Mt5Tick {
  symbol: string;
  bid: number;
  ask: number;
  last: number;
  time: Date;
}

/** A closed deal from the broker's history (DEAL_ENTRY_OUT) — used by reconciliation. */
export interface Mt5Deal {
  ticket: number;
  positionTicket: number;
  symbol: string;
  type: OrderSide;
  volume: number;
  price: number;
  profit: number;
  commission: number;
  swap: number;
  time: number; // unix seconds
  reason: string; // SL | TP | SO | CLIENT | EXPERT | ...
  comment: string;
}

/** Bridge-side trailing/BE engine state (GET /trailing/state). */
export interface BridgeTrailingState {
  trailing: Record<string, { symbol: string; trailingPips: number; activationPips: number; enabled: boolean }>;
  breakEven: { enabled: boolean; triggerPips: number; offsetPips: number };
}

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface SymbolInfo {
  name: string;
  digits: number;
  point: number;
  bid: number;
  ask: number;
  description: string;
}

export interface AiSignal {
  action: "BUY" | "SELL" | "HOLD";
  confidence: number;
  entry: number;
  sl: number;
  tp: number;
  lots: number;
  reasoning: string;
  strategy_used: string;
}

export interface NewsEvent {
  id?: number;
  externalId: string;
  time: Date;
  country: string;
  event: string;
  impact: "high" | "medium" | "low";
  previous?: string | null;
  forecast?: string | null;
  actual?: string | null;
  deviation?: number | null;
  phase?: number;
}

export interface RiskStatus {
  equity: number;
  balance: number;
  dailyPnl: number;
  dailyPnlPct: number;
  weeklyPnl: number;
  weeklyPnlPct: number;
  openRiskPct: number;
  leverageUsed: number;
  maxLeverage: number;
  marginUsagePct: number;
  maxMarginUsagePct: number;
  maxAggregateRiskPct: number;
  dailyStopPct: number;
  weeklyStopPct: number;
  ddHalvePct: number;
  ddMinPct: number;
  dailyBlocked: boolean;
  weeklyBlocked: boolean;
  drawdownFromPeakPct: number;
  sizeMultiplier: number;
  riskPercent: number;
  peakEquity: number | null;
  // ---- Equity-based auto kill switch ----
  /** Live equity vs day-start equity, in %. Negative = down from day start. */
  equityVsStartPct: number;
  /** True when live equity dropped beyond equityKillPct from day start. */
  equityKillTriggered: boolean;
  /** Configured max intraday equity drawdown (%). */
  equityKillPct: number;
}

export interface PairConfig {
  symbol: string;
  display: string;
  targetPips: number;
  maxSlPips: number;
  pipValue: number;
  digits: number;
  active: boolean;
  /** Trailing stop distance in pips (0 or undefined = trailing disabled). */
  trailingStopPips?: number;
  /** Profit (in pips) at which trailing stop activates. */
  trailingActivationPips?: number;
}

export interface RiskConfig {
  riskPercent: number;
  dailyStopPct: number;
  weeklyStopPct: number;
  maxLeverage: number;
  maxMarginUsagePct: number;
  maxAggregateRiskPct: number;
  ddHalvePct: number;
  ddMinPct: number;
  /** Minimum AI confidence (0-100) required to auto-execute in full-auto mode. */
  aiMinConfidence: number;
  // ---- Spread guard ----
  /** Max spread as % of target profit pips (0 = disabled). Default 30. */
  maxSpreadPctOfTarget?: number;
  // ---- Max holding time ----
  /** Auto-close positions older than N minutes (0 = disabled). Default 60. */
  maxHoldMinutes?: number;
  // ---- Weekend gap protection ----
  /** Flatten all positions before the weekend (Friday cutoff). Default true. */
  weekendFlatEnabled?: boolean;
  /** Friday UTC hour (decimal) after which positions are flattened. Default 21.5 (21:30). */
  weekendFlatHourUtc?: number;
  // ---- ATR-based dynamic SL/TP ----
  /** Use ATR-based SL/TP instead of fixed pips. Default false. */
  atrSlEnabled?: boolean;
  /** ATR lookback period (candles). Default 14. */
  atrPeriod?: number;
  /** SL = ATR x multiplier, clamped to [5, maxSlPips]. Default 1.5. */
  atrSlMultiplier?: number;
  /** TP = ATR x multiplier, clamped to [8, targetPips x 1.5]. Default 1.0. */
  atrTpMultiplier?: number;
  // ---- News blackout ----
  /** Block entries near high-impact news affecting the pair's currencies. Default true. */
  newsBlackoutEnabled?: boolean;
  /** Minutes before a high-impact event when entries are blocked. Default 30. */
  newsBlackoutBeforeMin?: number;
  /** Minutes after release still blocked (Phase 1 no-entry zone). Default 2. */
  newsBlackoutAfterMin?: number;
  // ---- Auto break-even (executed by the bridge-side loop every 5s) ----
  /** Move SL to entry+offset once profit reaches beTriggerPips. Default true. */
  beEnabled?: boolean;
  /** Profit (pips) required before SL moves to break-even. Default 10. */
  beTriggerPips?: number;
  /** SL offset beyond entry when BE triggers, to cover spread/commission. Default 1. */
  beOffsetPips?: number;
  // ---- Equity-based auto kill switch (last line of defense) ----
  /** Auto-activate kill switch + flatten when live equity drops this far below day-start equity. Default true. */
  equityKillEnabled?: boolean;
  /** Max intraday equity drawdown (%) from day-start before auto kill. Default 3. */
  equityKillPct?: number;
  // ---- News protection for OPEN positions ----
  /** Move profitable positions to break-even shortly before high-impact news. Default true. */
  newsTightenEnabled?: boolean;
  /** Minutes before a high-impact event to tighten open positions. Default 5. */
  newsTightenBeforeMin?: number;
  // ---- Strategy cooldown ----
  /** Block a strategy after N consecutive losing trades. Default true. */
  strategyCooldownEnabled?: boolean;
  /** Consecutive losses before the strategy is parked for the day. Default 3. */
  strategyMaxConsecutiveLosses?: number;
}

export interface SessionConfig {
  autoCloseAtSessionEnd: boolean;
  weekendBlock: boolean;
  /** Sessions the user has manually enabled. Trading is only allowed when at
   *  least one of these enabled sessions is within its UTC window (and not weekend).
   *  Default: all four enabled. An empty array means "all enabled" (backward-compat). */
  enabledSessions: ("sydney" | "tokyo" | "london" | "newyork")[];
  /** Overlap windows the user has manually enabled. Trading is allowed when at
   *  least one enabled overlap is within its UTC window. Default: both enabled.
   *  This lets the user restrict trading to high-liquidity windows only (e.g.
   *  enable only "london-newyork" to trade 13:00-17:00 UTC). */
  enabledOverlaps: ("sydney-tokyo" | "london-newyork")[];
}

export interface StrategyConfig {
  id: StrategyId;
  name: string;
  enabled: boolean;
}

export interface Settings {
  mt5BridgeUrl: string;
  mt5Login: string;
  mt5Password: string;
  mt5Server: string;
  mt5Path: string;
  groqApiKey: string;
  groqDefaultModel: string;
  ollamaUrl: string;
  ollamaDefaultModel: string;
  tiingoToken: string;
  tradingMode: TradingMode;
  displayMode: DisplayMode;
  risk: RiskConfig;
  pairs: PairConfig[];
  strategies: StrategyConfig[];
  session: SessionConfig;
  // ---- Frontend extensions (added by FE agent) ----
  /** Require explicit confirmation dialog before sending any order. */
  confirmOrders?: boolean;
  /** AI minimum confidence threshold (0-100). Below this, signals warn/reject. */
  aiMinConfidence?: number;
  /** PIN required for order execution (2FA-lite). */
  pinEnabled?: boolean;
  /** Rate limiting on/off + max orders per minute. */
  rateLimitEnabled?: boolean;
  maxOrdersPerMinute?: number;
  /** Session auto-lock after N minutes idle. */
  sessionTimeoutMin?: number;
  /** Global trailing-stop toggle + per-pair params. */
  trailingGlobalEnabled?: boolean;
  trailingPairs?: { symbol: string; trailingPips: number; activationPips: number }[];
  /** Telegram notifications. */
  telegramBotToken?: string;
  telegramChatId?: string;
  /** Events that should trigger a notification. */
  telegramEvents?: string[];
  /** Inbound Telegram commands (/status, /flatten, /kill...). Default false. */
  telegramCommandsEnabled?: boolean;
  /** In-process scheduler for the /api/auto/* safety jobs. Default true. */
  schedulerEnabled?: boolean;
}

// ---- New shared types (FE agent) ----

/** Spread guard check result. */
export interface SpreadCheck {
  ok: boolean;
  spreadPips: number;
  maxAllowedPips: number;
  reason?: string;
}

/** ATR-based dynamic stop result (pips). */
export interface DynamicStops {
  slPips: number;
  tpPips: number;
  atrPips: number;
}

/** One row of the attribution matrix (strategy x session x symbol). */
export interface AttributionRow {
  key: string;
  strategy: string;
  session: string;
  symbol: string;
  trades: number;
  wins: number;
  winRate: number; // 0-1
  pnl: number;
}

/** Monte Carlo risk-of-ruin simulation result. */
export interface MonteCarloResult {
  simulations: number;
  tradesPerSim: number;
  riskPerTradePct: number;
  winRate: number;
  avgWinPct: number;
  avgLossPct: number;
  riskOfRuinPct: number;
  medianReturnPct: number;
  meanReturnPct: number;
  p5ReturnPct: number;
  p95ReturnPct: number;
  probProfitPct: number;
}

/** Discipline score breakdown. */
export interface DisciplineReport {
  score: number; // 0-100
  tradesChecked: number;
  breakdown: { label: string; pass: number; total: number }[];
}

/** Walk-forward fold result. */
export interface WalkForwardFold {
  fold: number;
  trainTrades: number;
  testTrades: number;
  bestStrategy: string;
  trainProfit: number;
  testProfit: number;
}

export interface WalkForwardResult {
  folds: WalkForwardFold[];
  oosTotalTrades: number;
  oosWinRate: number; // 0-1
  oosProfit: number;
  oosProfitFactor: number;
  perStrategy: { strategy: string; picked: number; testProfit: number }[];
  symbol: string;
  candlesUsed: number;
}

/** Candle coverage info for the DB store. */
export interface CandleCoverage {
  symbol: string;
  timeframe: string;
  count: number;
  earliest: string | null;
  latest: string | null;
}

export interface KillSwitchState {
  active: boolean;
  reason?: string | null;
  activatedAt?: string | null;
  activatedBy?: string | null;
}

export interface BridgeHealth {
  status: "connected" | "reconnecting" | "disconnected";
  uptimePct?: number;
  avgLatencyMs?: number;
  avgSlippagePips?: number;
  lastError?: string | null;
  retryInSec?: number;
}

export interface LatencySummary {
  avgLatencyMs: number;
  p95LatencyMs?: number;
  avgSlippagePips: number;
  successRate: number; // 0-1
  bridgeUptimePct: number;
  samples?: number;
  recent?: { timestamp: string; endpoint: string; latencyMs: number; slippagePips?: number; success: boolean }[];
}

export interface AiPerformanceRow {
  provider: string;
  model: string;
  strategy?: string;
  total: number;
  wins: number;
  losses: number;
  winRate: number; // 0-1
  avgConfidence: number; // 0-100
  calibrationError?: number;
}

export interface PriceAlertRow {
  id: number;
  symbol: string;
  condition: "ABOVE" | "BELOW";
  price: number;
  note?: string | null;
  active: boolean;
  triggered: boolean;
  triggeredAt?: string | null;
  createdAt: string;
}

export type PendingOrderType = "BUY_STOP" | "SELL_STOP" | "BUY_LIMIT" | "SELL_LIMIT";
/** Alias matching PendingOrderType, used by some backend modules. */
export type PendingType = PendingOrderType;

/** A simulated trade in a backtest (BE-side). */
export interface SimTrade {
  side: "BUY" | "SELL";
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  exitPrice: number;
  lots: number;
  profit: number;
  pips: number;
  reason: string;
}

/** Aggregate stats from a backtest (BE-side). */
export interface BacktestStats {
  initialCapital: number;
  finalCapital: number;
  totalReturnPct: number;
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  maxDrawdownPct: number;
  profitFactor: number;
  sharpeRatio: number;
}

/** Aggregated AI performance report (groups rows + best model). */
export interface AiPerformanceReport {
  rows: AiPerformanceRow[];
  bestModel: AiPerformanceRow | null;
  /** Alias of bestModel — the field the UI banner reads. */
  bestThisWeek?: AiPerformanceRow | null;
}

export interface PendingOrderRow {
  ticket: number;
  symbol: string;
  type: PendingOrderType;
  lots: number;
  price: number;
  sl: number;
  tp: number;
  expiration?: string | null;
  status: "ACTIVE" | "TRIGGERED" | "CANCELLED" | "EXPIRED";
  strategy?: string | null;
}

export interface TradeJournalRow {
  id?: number;
  ticket?: number | null;
  symbol: string;
  entryDate?: string;
  setup: string;
  emotion: "disciplined" | "fomo" | "revenge" | "patient" | "greedy" | "fearful";
  lessons: string;
  tags: string;
  rating?: number | null; // 1-5
}

export interface BacktestTrade {
  time: string;
  side: "BUY" | "SELL";
  lots: number;
  entry: number;
  exit: number;
  profit: number;
}

export interface BacktestResult {
  strategy: string;
  symbol: string;
  startDate: string;
  endDate: string;
  initialCapital: number;
  finalCapital: number;
  totalTrades: number;
  winRate: number; // 0-1
  maxDrawdown: number; // %
  profitFactor: number;
  sharpeRatio?: number;
  equityCurve: { time: string; equity: number }[];
  trades: BacktestTrade[];
  /** Where the candle data came from: accumulated DB history or live bridge. */
  source?: "db" | "bridge";
}
