import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { askAi, resolveStrategy } from "@/lib/ai";
import type { MarketContext } from "@/lib/ai/prompt";
import { getAccount, getCandles, getPositions, mockCandles } from "@/lib/mt5-client";
import { getSessionState } from "@/lib/sessions";
import { computeRiskStatus } from "@/lib/risk";
import { getHighImpactUsd } from "@/lib/tiingo";
import { db } from "@/lib/db";
import { log } from "@/lib/log";
import { withErrorTracking } from "@/lib/error-tracking";
import type { AiProvider, StrategyId } from "@/types";

export const dynamic = "force-dynamic";

interface AskBody {
  provider: AiProvider;
  model?: string;
  symbol?: string;
  strategy?: StrategyId;
  temperature?: number;
  mode?: string; // manual | semi-auto | full-auto
  // allow local-only signal (no AI call) when no creds
  localFallback?: boolean;
}

export const POST = withErrorTracking(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as AskBody;
  const provider: AiProvider = body.provider === "ollama" || body.provider === "ensemble" ? body.provider : "groq";
  const s = await getSettings();
  const symbol = (body.symbol || s.pairs[0]?.symbol || "XAUUSD").toUpperCase();
  const pair = s.pairs.find((p) => p.symbol.toUpperCase() === symbol) ?? s.pairs[0]!;
  const enabledStrategies = s.strategies.filter((x) => x.enabled).map((x) => x.id);
  const strategy = resolveStrategy(body.strategy, enabledStrategies.length ? enabledStrategies : (["breakout15"] as StrategyId[]));

  // gather context
  const session = getSessionState(new Date(), s.session.enabledSessions, s.session.enabledOverlaps);
  const acctR = await getAccount(s.mt5BridgeUrl);
  const posR = await getPositions(s.mt5BridgeUrl);
  const account = acctR.ok ? acctR.data : null;
  const positions = posR.ok ? (posR.data ?? []) : [];
  const risk = await computeRiskStatus(account ?? null, positions, s.pairs, s.risk);

  const m1 = await getCandles(s.mt5BridgeUrl, symbol, "M1", 60);
  const m5 = await getCandles(s.mt5BridgeUrl, symbol, "M5", 100);
  const m15 = await getCandles(s.mt5BridgeUrl, symbol, "M15", 100);
  const candlesM1 = m1.ok && m1.data?.length ? m1.data : mockCandles(symbol, 60, "M1");
  const candlesM5 = m5.ok && m5.data?.length ? m5.data : mockCandles(symbol, 100, "M5");
  const candlesM15 = m15.ok && m15.data?.length ? m15.data : mockCandles(symbol, 100, "M15");
  const currentPrice = candlesM5[candlesM5.length - 1]?.close ?? 0;

  const newsR = await getHighImpactUsd(s.tiingoToken, 1);
  const news = newsR.events;

  const ctx: MarketContext = {
    symbol,
    display: pair.display,
    currentPrice,
    candlesM1,
    candlesM5,
    candlesM15,
    session,
    risk,
    news,
    strategy,
    riskPercent: s.risk.riskPercent,
    maxSlPips: pair.maxSlPips,
    targetPips: pair.targetPips,
    pipValue: pair.pipValue,
    equity: risk.equity || 10000,
  };

  // choose model
  const groqModel = body.provider === "ollama" ? "" : body.model || s.groqDefaultModel;
  const ollamaModel = body.provider === "groq" ? "" : body.model || s.ollamaDefaultModel;

  // If no creds for the chosen provider, fall back to local strategy signal
  const noGroqCreds = provider !== "ollama" && !s.groqApiKey;
  const noOllamaCreds = provider !== "groq" && !s.ollamaUrl;
  if (provider === "groq" && noGroqCreds) {
    return NextResponse.json({ ok: false, error: "Groq API key not configured. Add it in Settings, or use Ollama/local.", provider, model: groqModel }, { status: 400 });
  }
  if (provider === "ollama" && noOllamaCreds) {
    return NextResponse.json({ ok: false, error: "Ollama URL not configured. Add it in Settings, or use Groq.", provider, model: ollamaModel }, { status: 400 });
  }
  if (provider === "ensemble" && noGroqCreds && noOllamaCreds) {
    return NextResponse.json({ ok: false, error: "Neither Groq nor Ollama is configured.", provider, model: `${groqModel}+${ollamaModel}` }, { status: 400 });
  }

  const result = await askAi(provider, ctx, {
    groqKey: s.groqApiKey,
    groqModel,
    ollamaUrl: s.ollamaUrl,
    ollamaModel,
    temperature: body.temperature,
  });

  if (!result.ok || !result.signal) {
    await log("warn", "ai", `AI ask failed (${provider})`, { error: result.error });
    return NextResponse.json({ ok: false, error: result.error, provider, model: result.model, latencyMs: result.latencyMs }, { status: 502 });
  }

  // persist signal (capture id so the UI can rate it via /api/ai/feedback)
  let signalId: number | null = null;
  try {
    const created = await db.signal.create({
      data: {
        symbol,
        action: result.signal.action,
        confidence: result.signal.confidence,
        entry: result.signal.entry,
        sl: result.signal.sl,
        tp: result.signal.tp,
        lots: result.signal.lots,
        reasoning: result.signal.reasoning,
        strategy: result.signal.strategy_used || strategy,
        provider,
        model: result.model,
      },
    });
    signalId = created.id;
  } catch {
    // ignore
  }
  await log("info", "ai", `AI signal: ${symbol} ${result.signal.action} conf=${result.signal.confidence}`, { provider, model: result.model });

  // AI confidence threshold enforcement.
  const threshold = s.risk.aiMinConfidence ?? 65;
  const belowThreshold = result.signal.confidence < threshold;
  const mode = body.mode ?? s.tradingMode;
  if (belowThreshold && mode === "full-auto" && result.signal.action !== "HOLD") {
    return NextResponse.json({
      ok: false,
      error: `AI confidence ${result.signal.confidence}% below threshold ${threshold}%`,
      signalId,
      provider,
      model: result.model,
      latencyMs: result.latencyMs,
      strategy,
      threshold,
      belowThreshold: true,
    }, { status: 400 });
  }

  return NextResponse.json({
    ok: true,
    signalId,
    signal: result.signal,
    provider,
    model: result.model,
    latencyMs: result.latencyMs,
    strategy,
    threshold,
    belowThreshold,
  });
});
