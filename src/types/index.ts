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
}

export interface PairConfig {
  symbol: string;
  display: string;
  targetPips: number;
  maxSlPips: number;
  pipValue: number;
  digits: number;
  active: boolean;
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
}
