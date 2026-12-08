import { parseAiResponse } from "./prompt";

/**
 * Ollama local client (chat completions, OpenAI-compatible /api/chat).
 * Server-side only. Uses OLLAMA_URL from settings.
 */
export async function askOllama(
  baseUrl: string,
  model: string,
  prompt: string,
  opts: { temperature?: number; timeoutMs?: number } = {}
): Promise<{ ok: boolean; content?: string; json?: Record<string, unknown> | null; error?: string; latencyMs?: number }> {
  if (!baseUrl) return { ok: false, error: "Ollama URL not configured" };
  if (!model) return { ok: false, error: "No model selected for Ollama" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 60000);
  const start = Date.now();
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        format: "json",
        options: { temperature: opts.temperature ?? 0.2 },
        messages: [
          { role: "system", content: "You are a precise forex trading analyst. Respond ONLY with JSON." },
          { role: "user", content: prompt },
        ],
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      return { ok: false, error: `Ollama HTTP ${res.status}: ${txt.slice(0, 200)}`, latencyMs: Date.now() - start };
    }
    const data = (await res.json()) as { message?: { content?: string } };
    const content = data.message?.content ?? "";
    return { ok: true, content, json: parseAiResponse(content), latencyMs: Date.now() - start };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), latencyMs: Date.now() - start };
  } finally {
    clearTimeout(timer);
  }
}

export async function listOllamaModels(baseUrl: string): Promise<{ ok: boolean; models?: string[]; error?: string }> {
  if (!baseUrl) return { ok: false, error: "Ollama URL not configured" };
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/api/tags`);
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = (await res.json()) as { models?: { name: string }[] };
    return { ok: true, models: (data.models ?? []).map((m) => m.name).sort() };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
