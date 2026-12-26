import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { sendTelegram } from "@/lib/notifications";
import { log } from "@/lib/log";
import { captureError } from "@/lib/error-tracking";

export const dynamic = "force-dynamic";

/**
 * POST /api/notifications/test
 *   Body: { chatId?, botToken? } — falls back to saved settings.
 *   Sends a test Telegram message to verify the configuration.
 */
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      chatId?: string;
      botToken?: string;
    };
    const s = await getSettings();
    const botToken = body.botToken || s.telegramBotToken;
    const chatId = body.chatId || s.telegramChatId;

    if (!botToken || !chatId) {
      return NextResponse.json(
        { ok: false, error: "Telegram bot token and chat id required (set in Settings or pass in body)." },
        { status: 400 }
      );
    }

    const message = [
      "*FINEX Trader — Test Notification*",
      "",
      "If you can read this, your Telegram notifications are configured correctly.",
      `Time: ${new Date().toISOString()}`,
    ].join("\n");

    const r = await sendTelegram(botToken, chatId, message);
    await log(r.ok ? "info" : "warn", "system", `Telegram test notification: ${r.ok ? "sent" : "failed"}`, {
      ok: r.ok,
      error: r.error,
    });

    return NextResponse.json({ ok: r.ok, error: r.error });
  } catch (e) {
    captureError(e, { endpoint: "/api/notifications/test" });
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}
