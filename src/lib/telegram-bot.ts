import { getSettings } from "@/lib/settings";
import { sendTelegram } from "@/lib/notifications";
import { getAccount, getPositions, closePosition, closeAll, MAGIC_NUMBER } from "@/lib/mt5-client";
import { computeRiskStatus } from "@/lib/risk";
import { getSessionState } from "@/lib/sessions";
import { activateKillSwitch, getKillSwitchState } from "@/lib/kill-switch";
import { log } from "@/lib/log";

/**
 * Telegram remote control (Tier-2 feature).
 *
 * Outbound notifications already exist (notify()). This adds INBOUND commands
 * so the trader can manage positions from their phone without opening the app:
 *
 *   /status            — equity, open P&L, daily P&L, session, kill switch
 *   /positions         — list open positions
 *   /close <ticket>    — close one position
 *   /flatten           — close ALL positions
 *   /kill              — activate the kill switch (freeze trading + flatten)
 *   /help              — command list
 *
 * Security: only messages from the configured telegramChatId are processed;
 * everything else is ignored and logged. Polling runs from the internal
 * scheduler (getUpdates with timeout=0, no long-poll blocking).
 */

interface TgUpdate {
  update_id: number;
  message?: {
    chat: { id: number };
    text?: string;
    from?: { first_name?: string };
  };
}

// Poll offset survives HMR reloads via globalThis.
const G = globalThis as unknown as { __finexTgOffset?: number };

export async function pollTelegramCommands(): Promise<{ processed: number; error?: string }> {
  const s = await getSettings();
  if (!s.telegramCommandsEnabled || !s.telegramBotToken || !s.telegramChatId) {
    return { processed: 0 };
  }
  const myChat = String(s.telegramChatId).trim();

  let updates: TgUpdate[] = [];
  try {
    const res = await fetch(
      `https://api.telegram.org/bot${s.telegramBotToken}/getUpdates?timeout=0&offset=${(G.__finexTgOffset ?? 0) + 1}`,
      { signal: AbortSignal.timeout(6000) }
    );
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: TgUpdate[] };
    if (!data.ok) return { processed: 0, error: "getUpdates failed" };
    updates = data.result ?? [];
  } catch {
    return { processed: 0, error: "telegram unreachable" };
  }

  let processed = 0;
  for (const u of updates) {
    G.__finexTgOffset = Math.max(G.__finexTgOffset ?? 0, u.update_id);
    const chatId = u.message?.chat?.id;
    const text = (u.message?.text ?? "").trim();
    if (!text) continue;
    if (String(chatId) !== myChat) {
      await log("warn", "system", `Telegram command ignored from unauthorized chat ${chatId}`);
      continue;
    }
    const reply = await dispatchCommand(text.toLowerCase(), text);
    processed++;
    await sendTelegram(s.telegramBotToken, myChat, reply).catch(() => {});
  }
  return { processed };
}

async function dispatchCommand(lower: string, raw: string): Promise<string> {
  const s = await getSettings();
  const [cmd, ...args] = lower.split(/\s+/);

  try {
    switch (cmd) {
      case "/status":
      case "/start": {
        const acctR = await getAccount(s.mt5BridgeUrl);
        const posR = await getPositions(s.mt5BridgeUrl);
        if (!acctR.ok || !acctR.data) return "Bridge/account tidak terjangkau. Cek MT5 & bridge.";
        const account = acctR.data;
        const positions = posR.ok ? (posR.data ?? []) : [];
        const risk = await computeRiskStatus(account, positions, s.pairs, s.risk);
        const session = getSessionState(new Date(), s.session.enabledSessions, s.session.enabledOverlaps);
        const ks = await getKillSwitchState();
        const openPnl = positions.reduce((sum, p) => sum + (p.profit ?? 0), 0);
        return [
          `*FINEX Trader Status*`,
          `Equity: ${account.equity.toFixed(2)} ${account.currency}`,
          `Hari ini: ${risk.dailyPnlPct.toFixed(2)}% (${risk.dailyPnl.toFixed(2)})`,
          `Posisi terbuka: ${positions.length} (P&L ${openPnl.toFixed(2)})`,
          `Sesi: ${session.tradingAllowed ? "AKTIF" : "TUTUP"}${session.blockReason ? ` (${session.blockReason})` : ""}`,
          `Kill switch: ${ks.active ? "AKTIF — trading dibekukan" : "off"}`,
        ].join("\n");
      }

      case "/positions": {
        const posR = await getPositions(s.mt5BridgeUrl);
        const positions = posR.ok ? (posR.data ?? []) : [];
        if (positions.length === 0) return "Tidak ada posisi terbuka.";
        return (
          `*Posisi terbuka (${positions.length})*\n` +
          positions
            .slice(0, 10)
            .map(
              (p) =>
                `#${p.ticket} ${p.symbol} ${p.type} ${p.volume} @ ${p.openPrice} | P&L ${(p.profit ?? 0).toFixed(2)}`
            )
            .join("\n")
        );
      }

      case "/close": {
        const ticket = Number(args[0]);
        if (!Number.isFinite(ticket) || ticket <= 0) return "Format: /close <ticket>";
        const r = await closePosition(s.mt5BridgeUrl, ticket);
        if (!r.ok) return `Gagal menutup #${ticket}: ${r.error ?? "unknown"}`;
        await log("info", "trade", `Position closed via Telegram: #${ticket}`);
        return `Posisi #${ticket} ditutup.`;
      }

      case "/flatten": {
        const r = await closeAll(s.mt5BridgeUrl, MAGIC_NUMBER);
        const closed = r.data?.closed ?? 0;
        await log("warn", "risk", `Flatten all via Telegram: closed ${closed}`);
        return `Semua posisi ditutup (${closed}).`;
      }

      case "/kill": {
        await activateKillSwitch("telegram remote", "telegram");
        await log("error", "risk", "Kill switch activated via Telegram");
        return "KILL SWITCH DIAKTIFKAN. Trading dibekukan; posisi sudah di-flatten. Gunakan aplikasi web untuk menonaktifkan.";
      }

      case "/help":
      default:
        return [
          `*Perintah FINEX Trader*`,
          `/status — ringkasan akun & sesi`,
          `/positions — daftar posisi terbuka`,
          `/close <ticket> — tutup satu posisi`,
          `/flatten — tutup semua posisi`,
          `/kill — aktifkan kill switch (darurat)`,
        ].join("\n");
    }
  } catch (e) {
    return `Error: ${e instanceof Error ? e.message : String(e)}`;
  }
}
