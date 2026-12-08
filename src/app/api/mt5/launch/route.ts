import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { launchMt5, connectMt5, getBridgeStatus } from "@/lib/mt5-client";
import { log } from "@/lib/log";

export const dynamic = "force-dynamic";

export async function POST() {
  const s = await getSettings();
  const launch = await launchMt5(s.mt5BridgeUrl);
  if (!launch.ok) {
    await log("warn", "mt5", "MT5 launch failed", { error: launch.error });
    return NextResponse.json({ ok: false, error: launch.error ?? "Bridge unreachable. Run the Python bridge on the Windows machine." }, { status: 502 });
  }
  // Wait briefly then attempt connect if creds present
  let connected = false;
  if (s.mt5Login && s.mt5Password) {
    await new Promise((r) => setTimeout(r, 3500));
    const c = await connectMt5(s.mt5BridgeUrl, s.mt5Login, s.mt5Password, s.mt5Server);
    connected = c.ok && (c.data?.connected ?? false);
  }
  const status = await getBridgeStatus(s.mt5BridgeUrl);
  await log("info", "mt5", "MT5 launched", { connected, mt5Running: status.data?.mt5Running });
  return NextResponse.json({ ok: true, launched: launch.data?.launched ?? false, connected, mt5Running: status.data?.mt5Running ?? false });
}
