import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { listGroqModels } from "@/lib/ai/groq";
import { listOllamaModels } from "@/lib/ai/ollama";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const provider = (url.searchParams.get("provider") || "groq") as "groq" | "ollama";
  const s = await getSettings();
  if (provider === "ollama") {
    const r = await listOllamaModels(s.ollamaUrl);
    if (!r.ok) {
      return NextResponse.json({
        models: [s.ollamaDefaultModel || "llama3.1:8b", "llama3.1:8b", "llama3.1:70b", "qwen2.5:7b", "mistral:7b"],
        reachable: false,
        error: r.error,
      });
    }
    return NextResponse.json({ models: r.models ?? [], reachable: true });
  }
  // groq
  const r = await listGroqModels(s.groqApiKey);
  if (!r.ok) {
    return NextResponse.json({
      models: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "llama3-70b-8192", "mixtral-8x7b-32768", "gemma2-9b-it"],
      reachable: false,
      error: r.error,
    });
  }
  return NextResponse.json({ models: r.models ?? [], reachable: true });
}
