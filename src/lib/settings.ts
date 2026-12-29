import { db } from "@/lib/db";
import { decrypt, encrypt } from "@/lib/crypto";
import type {
  DisplayMode,
  PairConfig,
  RiskConfig,
  Settings,
  StrategyConfig,
  StrategyId,
  TradingMode,
} from "@/types";

// Keys that are stored encrypted.
const ENCRYPTED_KEYS = new Set([
  "mt5_password",
  "groq_api_key",
  "tiingo_token",
  "telegram_bot_token",
]);

// Masked keys returned to the client (never expose real secrets to browser).
const SECRET_KEYS = new Set(["mt5_password", "groq_api_key", "tiingo_token", "telegram_bot_token"]);

export const DEFAULT_PAIRS: PairConfig[] = [
  { symbol: "XAUUSD", display: "XAU/USD", targetPips: 25, maxSlPips: 40, pipValue: 10, digits: 2, active: true },
  { symbol: "EURUSD", display: "EUR/USD", targetPips: 12, maxSlPips: 15, pipValue: 10, digits: 5, active: true },
  { symbol: "GBPUSD", display: "GBP/USD", targetPips: 20, maxSlPips: 15, pipValue: 10, digits: 5, active: true },
  { symbol: "USDJPY", display: "USD/JPY", targetPips: 18, maxSlPips: 15, pipValue: 9.1, digits: 3, active: true },
];

export const DEFAULT_STRATEGIES: StrategyConfig[] = [
  { id: "breakout15", name: "15-min Breakout (Strategi B)", enabled: true },
  { id: "fade-spike", name: "Fade the Spike (Strategi A)", enabled: true },
  { id: "trend-follow", name: "Trend Follow (EMA 9/21 + ATR)", enabled: false },
  { id: "news-only", name: "News-only (USD high-impact)", enabled: false },
];

export const DEFAULT_RISK: RiskConfig = {
  riskPercent: Number(process.env.DEFAULT_RISK_PERCENT) || 0.5,
  dailyStopPct: 2,
  weeklyStopPct: 5,
  maxLeverage: 5,
  maxMarginUsagePct: 30,
  maxAggregateRiskPct: 4,
  ddHalvePct: -5,
  ddMinPct: -10,
  aiMinConfidence: 65,
  // Spread guard: block entry when spread > 30% of target profit pips.
  maxSpreadPctOfTarget: 30,
  // Max holding time for scalps: auto-close after 60 minutes (0 = off).
  maxHoldMinutes: 60,
  // Weekend gap protection: flatten everything Friday 21:30 UTC.
  weekendFlatEnabled: true,
  weekendFlatHourUtc: 21.5,
  // ATR-based dynamic SL/TP (off by default; fixed pips per pair otherwise).
  atrSlEnabled: false,
  atrPeriod: 14,
  atrSlMultiplier: 1.5,
  atrTpMultiplier: 1.0,
  // News blackout: block entries 30 min before / 2 min after high-impact news.
  newsBlackoutEnabled: true,
  newsBlackoutBeforeMin: 30,
  newsBlackoutAfterMin: 2,
  // Auto break-even (bridge-side 5s loop): SL -> entry+1 pip at +10 pips.
  beEnabled: true,
  beTriggerPips: 10,
  beOffsetPips: 1,
  // Equity kill switch: auto kill+flatten at -3% equity from day start.
  equityKillEnabled: true,
  equityKillPct: 3,
  // News protection: profitable positions -> break-even 5 min before news.
  newsTightenEnabled: true,
  newsTightenBeforeMin: 5,
  // Strategy cooldown: park a strategy after 3 straight losses today.
  strategyCooldownEnabled: true,
  strategyMaxConsecutiveLosses: 3,
};

/** Telegram events enabled by default. */
export const DEFAULT_TELEGRAM_EVENTS = [
  "order_open",
  "order_close",
  "sl_hit",
  "tp_hit",
  "daily_stop",
  "bridge_disconnect",
  "news_upcoming",
  "ai_signal",
  "kill_switch",
];

async function loadRaw(): Promise<Record<string, string>> {
  const rows = await db.setting.findMany();
  const out: Record<string, string> = {};
  for (const r of rows) {
    out[r.key] = r.encrypted ? decrypt(r.value) : r.value;
  }
  return out;
}

function parseJson<T>(v: string | undefined, fallback: T): T {
  if (!v) return fallback;
  try {
    return JSON.parse(v) as T;
  } catch {
    return fallback;
  }
}

/** Full settings with secrets decrypted (server-side use only). */
export async function getSettings(): Promise<Settings> {
  const raw = await loadRaw();
  const risk: RiskConfig = {
    riskPercent: num(raw.risk_percent, DEFAULT_RISK.riskPercent),
    dailyStopPct: num(raw.risk_daily_stop, DEFAULT_RISK.dailyStopPct),
    weeklyStopPct: num(raw.risk_weekly_stop, DEFAULT_RISK.weeklyStopPct),
    maxLeverage: num(raw.risk_max_leverage, DEFAULT_RISK.maxLeverage),
    maxMarginUsagePct: num(raw.risk_max_margin_usage, DEFAULT_RISK.maxMarginUsagePct),
    maxAggregateRiskPct: num(raw.risk_max_aggregate_risk, DEFAULT_RISK.maxAggregateRiskPct),
    ddHalvePct: num(raw.risk_dd_halve, DEFAULT_RISK.ddHalvePct),
    ddMinPct: num(raw.risk_dd_min, DEFAULT_RISK.ddMinPct),
    aiMinConfidence: num(raw.risk_ai_min_confidence, DEFAULT_RISK.aiMinConfidence),
    maxSpreadPctOfTarget: num(raw.risk_max_spread_pct, DEFAULT_RISK.maxSpreadPctOfTarget ?? 30),
    maxHoldMinutes: num(raw.risk_max_hold_min, DEFAULT_RISK.maxHoldMinutes ?? 60),
    weekendFlatEnabled: (raw.risk_weekend_flat ?? String(DEFAULT_RISK.weekendFlatEnabled ?? true)) === "true",
    weekendFlatHourUtc: num(raw.risk_weekend_flat_hour, DEFAULT_RISK.weekendFlatHourUtc ?? 21.5),
    atrSlEnabled: (raw.risk_atr_sl_enabled ?? String(DEFAULT_RISK.atrSlEnabled ?? false)) === "true",
    atrPeriod: num(raw.risk_atr_period, DEFAULT_RISK.atrPeriod ?? 14),
    atrSlMultiplier: num(raw.risk_atr_sl_mult, DEFAULT_RISK.atrSlMultiplier ?? 1.5),
    atrTpMultiplier: num(raw.risk_atr_tp_mult, DEFAULT_RISK.atrTpMultiplier ?? 1.0),
    newsBlackoutEnabled: (raw.risk_news_blackout ?? String(DEFAULT_RISK.newsBlackoutEnabled ?? true)) === "true",
    newsBlackoutBeforeMin: num(raw.risk_news_blackout_before, DEFAULT_RISK.newsBlackoutBeforeMin ?? 30),
    newsBlackoutAfterMin: num(raw.risk_news_blackout_after, DEFAULT_RISK.newsBlackoutAfterMin ?? 2),
    beEnabled: (raw.risk_be_enabled ?? String(DEFAULT_RISK.beEnabled ?? true)) === "true",
    beTriggerPips: num(raw.risk_be_trigger, DEFAULT_RISK.beTriggerPips ?? 10),
    beOffsetPips: num(raw.risk_be_offset, DEFAULT_RISK.beOffsetPips ?? 1),
    equityKillEnabled: (raw.risk_equity_kill ?? String(DEFAULT_RISK.equityKillEnabled ?? true)) === "true",
    equityKillPct: num(raw.risk_equity_kill_pct, DEFAULT_RISK.equityKillPct ?? 3),
    newsTightenEnabled: (raw.risk_news_tighten ?? String(DEFAULT_RISK.newsTightenEnabled ?? true)) === "true",
    newsTightenBeforeMin: num(raw.risk_news_tighten_before, DEFAULT_RISK.newsTightenBeforeMin ?? 5),
    strategyCooldownEnabled: (raw.risk_strategy_cooldown ?? String(DEFAULT_RISK.strategyCooldownEnabled ?? true)) === "true",
    strategyMaxConsecutiveLosses: num(raw.risk_strategy_cooldown_n, DEFAULT_RISK.strategyMaxConsecutiveLosses ?? 3),
  };
  const pairs = parseJson<PairConfig[]>(raw.pairs, DEFAULT_PAIRS);
  const strategies = parseJson<StrategyConfig[]>(raw.strategies, DEFAULT_STRATEGIES);
  return {
    mt5BridgeUrl: raw.mt5_bridge_url || process.env.MT5_BRIDGE_URL || "http://localhost:8787",
    mt5Login: raw.mt5_login || process.env.MT5_LOGIN || "",
    mt5Password: raw.mt5_password || process.env.MT5_PASSWORD || "",
    mt5Server: raw.mt5_server || process.env.MT5_SERVER || "Finex-indo",
    mt5Path: raw.mt5_path || process.env.MT5_PATH || "",
    groqApiKey: raw.groq_api_key || process.env.GROQ_API_KEY || "",
    groqDefaultModel: raw.groq_default_model || process.env.GROQ_DEFAULT_MODEL || "llama-3.3-70b-versatile",
    ollamaUrl: raw.ollama_url || process.env.OLLAMA_URL || "http://localhost:11434",
    ollamaDefaultModel: raw.ollama_default_model || process.env.OLLAMA_DEFAULT_MODEL || "llama3.1:8b",
    tiingoToken: raw.tiingo_token || process.env.TIINGO_API_TOKEN || "",
    tradingMode: (raw.trading_mode || process.env.TRADING_MODE || "manual") as TradingMode,
    displayMode: (raw.display_mode || process.env.DISPLAY_MODE || "compact") as DisplayMode,
    risk,
    pairs,
    strategies,
    session: {
      autoCloseAtSessionEnd:
        (raw.session_auto_close ?? process.env.AUTO_CLOSE_SESSION_END ?? "true") === "true",
      weekendBlock: raw.session_weekend_block !== "false",
      // If the key has never been saved (undefined), default to all four. If it
      // exists but is an empty array, respect that — the user may want to trade
      // only during overlaps (no individual sessions).
      enabledSessions: raw.session_enabled_sessions === undefined
        ? ["sydney", "tokyo", "london", "newyork"] as ("sydney" | "tokyo" | "london" | "newyork")[]
        : parseJson<string[]>(raw.session_enabled_sessions, [])
            .filter((id) => id === "sydney" || id === "tokyo" || id === "london" || id === "newyork") as
              ("sydney" | "tokyo" | "london" | "newyork")[],
      enabledOverlaps: raw.session_enabled_overlaps === undefined
        ? ["sydney-tokyo", "london-newyork"] as ("sydney-tokyo" | "london-newyork")[]
        : parseJson<string[]>(raw.session_enabled_overlaps, [])
            .filter((id) => id === "sydney-tokyo" || id === "london-newyork") as
              ("sydney-tokyo" | "london-newyork")[],
    },
    telegramBotToken: raw.telegram_bot_token || "",
    telegramChatId: raw.telegram_chat_id || "",
    telegramEvents: parseJson<string[]>(
      raw.telegram_events ?? JSON.stringify(DEFAULT_TELEGRAM_EVENTS),
      DEFAULT_TELEGRAM_EVENTS
    ),
    // Inbound Telegram commands (/status, /flatten, /kill, ...). Opt-in.
    telegramCommandsEnabled: (raw.telegram_commands ?? "false") === "true",
    // In-process scheduler for the /api/auto/* safety jobs. Default ON —
    // this is what makes equity-kill / daily-stop / reconciliation run
    // without any external Windows Task Scheduler setup.
    schedulerEnabled: (raw.scheduler_enabled ?? "true") === "true",
  };
}

/** Masked settings safe to send to the browser. */
export async function getSettingsMasked(): Promise<Settings> {
  const s = await getSettings();
  return {
    ...s,
    mt5Password: maskIfSet(s.mt5Password),
    groqApiKey: maskIfSet(s.groqApiKey),
    tiingoToken: maskIfSet(s.tiingoToken),
    telegramBotToken: maskIfSet(s.telegramBotToken ?? ""),
  };
}

function maskIfSet(v: string | undefined): string {
  if (!v) return "";
  return "••••" + v.slice(-4);
}

function num(v: string | undefined, fallback: number): number {
  if (v === undefined || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** Persist a partial settings patch. Secrets are only overwritten when a non-masked value is sent. */
export async function saveSettings(patch: Partial<Settings>): Promise<void> {
  const map: Record<string, { value: string; encrypted: boolean } | null> = {};

  const set = (key: string, value: string | undefined, isSecret: boolean) => {
    if (value === undefined) return;
    if (isSecret && (value === "" || value.startsWith("••••"))) {
      // skip: keep existing secret when masked/empty submitted
      return;
    }
    map[key] = {
      value: isSecret ? encrypt(value) : value,
      encrypted: isSecret,
    };
  };

  set("mt5_bridge_url", patch.mt5BridgeUrl, false);
  set("mt5_login", patch.mt5Login, false);
  set("mt5_password", patch.mt5Password, true);
  set("mt5_server", patch.mt5Server, false);
  set("mt5_path", patch.mt5Path, false);
  set("groq_api_key", patch.groqApiKey, true);
  set("groq_default_model", patch.groqDefaultModel, false);
  set("ollama_url", patch.ollamaUrl, false);
  set("ollama_default_model", patch.ollamaDefaultModel, false);
  set("tiingo_token", patch.tiingoToken, true);
  set("trading_mode", patch.tradingMode, false);
  set("display_mode", patch.displayMode, false);
  set("telegram_bot_token", patch.telegramBotToken, true);
  set("telegram_chat_id", patch.telegramChatId, false);
  if (patch.telegramCommandsEnabled !== undefined)
    map["telegram_commands"] = { value: String(patch.telegramCommandsEnabled), encrypted: false };
  if (patch.schedulerEnabled !== undefined)
    map["scheduler_enabled"] = { value: String(patch.schedulerEnabled), encrypted: false };

  if (patch.risk) {
    map["risk_percent"] = { value: String(patch.risk.riskPercent), encrypted: false };
    map["risk_daily_stop"] = { value: String(patch.risk.dailyStopPct), encrypted: false };
    map["risk_weekly_stop"] = { value: String(patch.risk.weeklyStopPct), encrypted: false };
    map["risk_max_leverage"] = { value: String(patch.risk.maxLeverage), encrypted: false };
    map["risk_max_margin_usage"] = { value: String(patch.risk.maxMarginUsagePct), encrypted: false };
    map["risk_max_aggregate_risk"] = { value: String(patch.risk.maxAggregateRiskPct), encrypted: false };
    map["risk_dd_halve"] = { value: String(patch.risk.ddHalvePct), encrypted: false };
    map["risk_dd_min"] = { value: String(patch.risk.ddMinPct), encrypted: false };
    map["risk_ai_min_confidence"] = { value: String(patch.risk.aiMinConfidence), encrypted: false };
    if (patch.risk.maxSpreadPctOfTarget !== undefined)
      map["risk_max_spread_pct"] = { value: String(patch.risk.maxSpreadPctOfTarget), encrypted: false };
    if (patch.risk.maxHoldMinutes !== undefined)
      map["risk_max_hold_min"] = { value: String(patch.risk.maxHoldMinutes), encrypted: false };
    if (patch.risk.weekendFlatEnabled !== undefined)
      map["risk_weekend_flat"] = { value: String(patch.risk.weekendFlatEnabled), encrypted: false };
    if (patch.risk.weekendFlatHourUtc !== undefined)
      map["risk_weekend_flat_hour"] = { value: String(patch.risk.weekendFlatHourUtc), encrypted: false };
    if (patch.risk.atrSlEnabled !== undefined)
      map["risk_atr_sl_enabled"] = { value: String(patch.risk.atrSlEnabled), encrypted: false };
    if (patch.risk.atrPeriod !== undefined)
      map["risk_atr_period"] = { value: String(patch.risk.atrPeriod), encrypted: false };
    if (patch.risk.atrSlMultiplier !== undefined)
      map["risk_atr_sl_mult"] = { value: String(patch.risk.atrSlMultiplier), encrypted: false };
    if (patch.risk.atrTpMultiplier !== undefined)
      map["risk_atr_tp_mult"] = { value: String(patch.risk.atrTpMultiplier), encrypted: false };
    if (patch.risk.newsBlackoutEnabled !== undefined)
      map["risk_news_blackout"] = { value: String(patch.risk.newsBlackoutEnabled), encrypted: false };
    if (patch.risk.newsBlackoutBeforeMin !== undefined)
      map["risk_news_blackout_before"] = { value: String(patch.risk.newsBlackoutBeforeMin), encrypted: false };
    if (patch.risk.newsBlackoutAfterMin !== undefined)
      map["risk_news_blackout_after"] = { value: String(patch.risk.newsBlackoutAfterMin), encrypted: false };
    if (patch.risk.beEnabled !== undefined)
      map["risk_be_enabled"] = { value: String(patch.risk.beEnabled), encrypted: false };
    if (patch.risk.beTriggerPips !== undefined)
      map["risk_be_trigger"] = { value: String(patch.risk.beTriggerPips), encrypted: false };
    if (patch.risk.beOffsetPips !== undefined)
      map["risk_be_offset"] = { value: String(patch.risk.beOffsetPips), encrypted: false };
    if (patch.risk.equityKillEnabled !== undefined)
      map["risk_equity_kill"] = { value: String(patch.risk.equityKillEnabled), encrypted: false };
    if (patch.risk.equityKillPct !== undefined)
      map["risk_equity_kill_pct"] = { value: String(patch.risk.equityKillPct), encrypted: false };
    if (patch.risk.newsTightenEnabled !== undefined)
      map["risk_news_tighten"] = { value: String(patch.risk.newsTightenEnabled), encrypted: false };
    if (patch.risk.newsTightenBeforeMin !== undefined)
      map["risk_news_tighten_before"] = { value: String(patch.risk.newsTightenBeforeMin), encrypted: false };
    if (patch.risk.strategyCooldownEnabled !== undefined)
      map["risk_strategy_cooldown"] = { value: String(patch.risk.strategyCooldownEnabled), encrypted: false };
    if (patch.risk.strategyMaxConsecutiveLosses !== undefined)
      map["risk_strategy_cooldown_n"] = { value: String(patch.risk.strategyMaxConsecutiveLosses), encrypted: false };
  }

  if (patch.pairs) {
    map["pairs"] = { value: JSON.stringify(patch.pairs), encrypted: false };
  }
  if (patch.strategies) {
    map["strategies"] = { value: JSON.stringify(patch.strategies), encrypted: false };
  }
  if (patch.session) {
    map["session_auto_close"] = { value: String(patch.session.autoCloseAtSessionEnd), encrypted: false };
    map["session_weekend_block"] = { value: String(patch.session.weekendBlock), encrypted: false };
    // Persist the explicit list — including empty array. An empty array means
    // the user has disabled ALL individual sessions (they may still trade via overlaps).
    map["session_enabled_sessions"] = {
      value: JSON.stringify(patch.session.enabledSessions ?? []),
      encrypted: false,
    };
    map["session_enabled_overlaps"] = {
      value: JSON.stringify(patch.session.enabledOverlaps ?? []),
      encrypted: false,
    };
  }

  if (patch.telegramEvents !== undefined) {
    map["telegram_events"] = { value: JSON.stringify(patch.telegramEvents), encrypted: false };
  }

  for (const [key, entry] of Object.entries(map)) {
    if (!entry) continue;
    await db.setting.upsert({
      where: { key },
      create: { key, value: entry.value, encrypted: entry.encrypted },
      update: { value: entry.value, encrypted: entry.encrypted },
    });
  }
}

export function strategyName(id: StrategyId): string {
  const s = DEFAULT_STRATEGIES.find((x) => x.id === id);
  return s?.name ?? id;
}
