import { askGroq } from "@/lib/ai/groq";
import { askOllama } from "@/lib/ai/ollama";
import { parseAiResponse } from "@/lib/ai/prompt";
import { db } from "@/lib/db";
import { log } from "@/lib/log";

/**
 * AI auto-journal (post-trade review).
 *
 * After a position closes, ask the configured AI (Groq, or local Ollama) to
 * write a short journal entry: what the setup was, how it played out, and one
 * concrete lesson. Saved to TradeJournal with tag "ai-auto" so it appears next
 * to manual entries. Fire-and-forget: failures never block the close flow and
 * gracefully degrade to a rule-based template when no AI is configured.
 */

export interface AutoJournalInput {
  ticket: number;
  symbol: string;
  type: string;
  lots: number;
  openPrice: number;
  closePrice: number;
  profit: number;
  strategy?: string | null;
  openTime: Date;
  closeTime: Date;
  sl?: number;
  tp?: number;
}

function ruleBasedSummary(t: AutoJournalInput): string {
  const result = t.profit > 0 ? "WIN" : t.profit < 0 ? "LOSS" : "BREAK EVEN";
  const holdMin = Math.round((t.closeTime.getTime() - t.openTime.getTime()) / 60_000);
  return (
    `${result} on ${t.symbol} ${t.type} ${t.lots} lots: ${t.profit >= 0 ? "+" : ""}${t.profit.toFixed(2)} USD ` +
    `(entry ${t.openPrice}, exit ${t.closePrice}, held ${holdMin} min). ` +
    `Setup: ${t.strategy ?? "manual"}. Review whether the exit followed the plan (SL/TP) or was discretionary.`
  );
}

export async function generateAutoJournal(
  t: AutoJournalInput,
  opts: {
    provider: "groq" | "ollama";
    groqKey: string;
    groqModel: string;
    ollamaUrl: string;
    ollamaModel: string;
  }
): Promise<{ ok: boolean; summary: string; source: string }> {
  const result = t.profit > 0 ? "WIN" : t.profit < 0 ? "LOSS" : "BREAK EVEN";
  const holdMin = Math.round((t.closeTime.getTime() - t.openTime.getTime()) / 60_000);
  const prompt =
    `Write a short trading journal entry (3-4 sentences, English or Bahasa Indonesia) for this closed scalp:\n` +
    `- Result: ${result}, profit ${t.profit.toFixed(2)} USD\n` +
    `- ${t.symbol} ${t.type} ${t.lots} lots, entry ${t.openPrice} -> exit ${t.closePrice}\n` +
    `- SL ${t.sl ?? "n/a"} / TP ${t.tp ?? "n/a"}, strategy: ${t.strategy ?? "manual"}, held ${holdMin} minutes\n` +
    `Respond ONLY with JSON: {"summary": string, "lesson": string, "emotion": "disciplined"|"fomo"|"revenge"|"patient"|"greedy"|"fearful"}`;

  let summary: string | null = null;
  let lesson = "";
  let emotion = "disciplined";
  let source = "rules";

  try {
    if (opts.provider === "groq" && opts.groqKey) {
      const r = await askGroq(opts.groqKey, opts.groqModel, prompt, { temperature: 0.3, maxTokens: 300, timeoutMs: 15000 });
      if (r.ok && r.json) {
        summary = typeof r.json.summary === "string" ? r.json.summary : null;
        lesson = typeof r.json.lesson === "string" ? r.json.lesson : "";
        emotion = typeof r.json.emotion === "string" ? r.json.emotion : "disciplined";
        source = `groq/${opts.groqModel}`;
      }
    } else if (opts.provider === "ollama") {
      const r = await askOllama(opts.ollamaUrl, opts.ollamaModel, prompt, { temperature: 0.3 });
      if (r.ok && r.json) {
        summary = typeof r.json.summary === "string" ? r.json.summary : null;
        lesson = typeof r.json.lesson === "string" ? r.json.lesson : "";
        emotion = typeof r.json.emotion === "string" ? r.json.emotion : "disciplined";
        source = `ollama/${opts.ollamaModel}`;
      }
    }
  } catch {
    // fall through to rules
  }

  if (!summary) summary = ruleBasedSummary(t);

  const validEmotions = ["disciplined", "fomo", "revenge", "patient", "greedy", "fearful"];
  if (!validEmotions.includes(emotion)) emotion = "disciplined";

  try {
    await db.tradeJournal.create({
      data: {
        ticket: t.ticket,
        symbol: t.symbol,
        entryDate: t.openTime,
        setup: t.strategy ?? "manual",
        emotion,
        lessons: lesson || summary,
        tags: "ai-auto",
        rating: t.profit > 0 ? 4 : 2,
      },
    });
  } catch {
    // ignore
  }

  await log("info", "ai", `Auto-journal generated for ticket ${t.ticket}`, { source, profit: t.profit });
  return { ok: true, summary, source };
}

// re-export for convenience
export { parseAiResponse };
