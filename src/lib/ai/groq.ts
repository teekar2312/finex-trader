import { parseAiResponse } from "./prompt";

/**
 * Groq cloud client (OpenAI-compatible chat completions API).
 * Server-side only. Uses GROQ_API_KEY from settings.
 */
export async function askGroq(
  apiKey: string,
  model: string,
  prompt: string,
  opts: { temperature?: number; maxTokens?: number; timeoutMs?: number } = {}
): Promise<{ ok: boolean; content?: string; json?: Record<string, unknown> | null; error?: string; latencyMs?: number }> {
  if (!apiKey) return { ok: false, error: "Groq API key not configured" };
  if (!model) return { ok: false, error: "No model selected for Groq" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 30000);
  const start = Date.now();
  try {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: opts.temperature ?? 0.2,
        max_tokens: opts.maxTokens ?? 900,
        messages: [
          { role: "system", content: "You are a precise forex trading analyst. Respond ONLY with JSON." },
          { role: "user", content: prompt },
        ],
        response_format: { type: "json_object" },
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      return { ok: false, error: `Groq HTTP ${res.status}: ${txt.slice(0, 200)}`, latencyMs: Date.now() - start };
    }
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = data.choices?.[0]?.message?.content ?? "";
    return { ok: true, content, json: parseAiResponse(content), latencyMs: Date.now() - start };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), latencyMs: Date.now() - start };
  } finally {
    clearTimeout(timer);
  }
}

/** List known Groq models (curated; Groq has no public models endpoint without auth scope). */
export async function listGroqModels(apiKey: string): Promise<{ ok: boolean; models?: string[]; error?: string }> {
  if (!apiKey) {
    return {
      ok: true,
      models: [
        "llama-3.3-70b-versatile",
        "llama-3.1-8b-instant",
        "llama3-70b-8192",
        "llama3-8b-8192",
        "mixtral-8x7b-32768",
        "gemma2-9b-it",
      ],
    };
  }
  try {
    const res = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = (await res.json()) as { data?: { id: string }[] };
    return { ok: true, models: (data.data ?? []).map((m) => m.id).sort() };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
