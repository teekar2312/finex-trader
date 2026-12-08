import { askGroq } from "./groq";
import { askOllama } from "./ollama";
import { buildPrompt, type MarketContext } from "./prompt";
import type { AiProvider, AiSignal, StrategyId } from "@/types";

export interface AskResult {
  ok: boolean;
  signal?: AiSignal;
  provider: AiProvider;
  model: string;
  latencyMs?: number;
  error?: string;
}

function coerce(json: Record<string, unknown> | null, fallbackEntry: number): AiSignal {
  const action = (json?.["action"] as string) ?? "HOLD";
  const confidence = Number(json?.["confidence"] ?? 0);
  return {
    action: action === "BUY" || action === "SELL" ? action : "HOLD",
    confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(100, confidence)) : 0,
    entry: Number(json?.["entry"] ?? fallbackEntry),
    sl: Number(json?.["sl"] ?? 0),
    tp: Number(json?.["tp"] ?? 0),
    lots: Number(json?.["lots"] ?? 0),
    reasoning: String(json?.["reasoning"] ?? ""),
    strategy_used: String(json?.["strategy_used"] ?? ""),
  };
}

export async function askAi(
  provider: AiProvider,
  ctx: MarketContext,
  opts: {
    groqKey: string;
    groqModel: string;
    ollamaUrl: string;
    ollamaModel: string;
    temperature?: number;
  }
): Promise<AskResult> {
  const prompt = buildPrompt(ctx);

  if (provider === "groq") {
    const r = await askGroq(opts.groqKey, opts.groqModel, prompt, { temperature: opts.temperature });
    if (!r.ok || !r.json) return { ok: false, provider, model: opts.groqModel, error: r.error, latencyMs: r.latencyMs };
    return { ok: true, provider, model: opts.groqModel, signal: coerce(r.json, ctx.currentPrice), latencyMs: r.latencyMs };
  }

  if (provider === "ollama") {
    const r = await askOllama(opts.ollamaUrl, opts.ollamaModel, prompt, { temperature: opts.temperature });
    if (!r.ok || !r.json) return { ok: false, provider, model: opts.ollamaModel, error: r.error, latencyMs: r.latencyMs };
    return { ok: true, provider, model: opts.ollamaModel, signal: coerce(r.json, ctx.currentPrice), latencyMs: r.latencyMs };
  }

  // ensemble: ask both, prefer the one with higher confidence and a non-HOLD action
  const [g, o] = await Promise.all([
    askGroq(opts.groqKey, opts.groqModel, prompt, { temperature: opts.temperature }),
    askOllama(opts.ollamaUrl, opts.ollamaModel, prompt, { temperature: opts.temperature }),
  ]);
  const gs = g.ok && g.json ? coerce(g.json, ctx.currentPrice) : null;
  const os = o.ok && o.json ? coerce(o.json, ctx.currentPrice) : null;
  if (!gs && !os) {
    return { ok: false, provider, model: `${opts.groqModel}+${opts.ollamaModel}`, error: g.error || o.error || "Both providers failed" };
  }
  const pick =
    gs && os
      ? gs.action !== "HOLD" && os.action === "HOLD"
        ? { sig: gs, model: opts.groqModel, lat: g.latencyMs }
        : os.action !== "HOLD" && gs.action === "HOLD"
          ? { sig: os, model: opts.ollamaModel, lat: o.latencyMs }
          : gs.confidence >= os.confidence
            ? { sig: gs, model: opts.groqModel, lat: g.latencyMs }
            : { sig: os, model: opts.ollamaModel, lat: o.latencyMs }
      : gs
        ? { sig: gs, model: opts.groqModel, lat: g.latencyMs }
        : { sig: os!, model: opts.ollamaModel, lat: o.latencyMs };
  return { ok: true, provider, model: pick.model, signal: pick.sig, latencyMs: pick.lat };
}

export function resolveStrategy(strategy: StrategyId | undefined, enabled: StrategyId[]): StrategyId {
  if (strategy && enabled.includes(strategy)) return strategy;
  return enabled[0] ?? "breakout15";
}
