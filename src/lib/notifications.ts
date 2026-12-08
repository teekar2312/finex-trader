import { db } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { log } from "@/lib/log";

/**
 * Send a Telegram message via the Bot API. Returns `{ ok, error }`.
 * Safe to call with empty token/chatId — returns `{ ok: false, error }` without throwing.
 */
export async function sendTelegram(
  botToken: string,
  chatId: string,
  message: string
): Promise<{ ok: boolean; error?: string }> {
  if (!botToken || !chatId) return { ok: false, error: "telegram not configured" };
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: message, parse_mode: "Markdown" }),
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.description ?? `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Send a notification for an event if the user has it enabled.
 * Persists a Notification row recording the outcome.
 */
export async function notify(
  event: string,
  message: string,
  meta?: Record<string, unknown>
): Promise<{ sent: boolean; error?: string }> {
  let s;
  try {
    s = await getSettings();
  } catch {
    return { sent: false, error: "settings unavailable" };
  }
  const enabled = s.telegramEvents ?? [];
  const wantsTelegram = enabled.includes(event);
  let status: "SENT" | "FAILED" | "SKIPPED" = "SKIPPED";
  let err: string | undefined;
  if (wantsTelegram && s.telegramBotToken && s.telegramChatId) {
    const r = await sendTelegram(s.telegramBotToken, s.telegramChatId, message);
    if (r.ok) {
      status = "SENT";
    } else {
      status = "FAILED";
      err = r.error;
    }
  }
  try {
    await db.notification.create({
      data: {
        channel: "telegram",
        event,
        message,
        status,
      },
    });
  } catch {
    // ignore
  }
  try {
    await log(
      status === "SENT" ? "info" : status === "FAILED" ? "warn" : "info",
      "system",
      `notify[${event}]: ${message.slice(0, 200)}`,
      { status, error: err, ...meta }
    );
  } catch {
    // ignore
  }
  return { sent: status === "SENT", error: err };
}
