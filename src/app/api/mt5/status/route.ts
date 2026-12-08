import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getBridgeStatus } from "@/lib/mt5-client";
import { log } from "@/lib/log";

export const dynamic = "force-dynamic";

export async function GET() {
  const s = await getSettings();
  const r = await getBridgeStatus(s.mt5BridgeUrl);
  return NextResponse.json({
    bridgeRunning: r.data?.bridgeRunning ?? false,
    reachable: r.reachable,
    mt5Installed: r.data?.mt5Installed ?? false,
    mt5Running: r.data?.mt5Running ?? false,
    connected: r.data?.connected ?? false,
    terminal: r.data?.terminal ?? null,
    login: r.data?.login ?? null,
    server: r.data?.server ?? s.mt5Server,
    version: r.data?.version ?? null,
    error: r.error,
  });
}

export async function POST(req: Request) {
  const s = await getSettings();
  const body = (await req.json().catch(() => ({}))) as { action?: string };
  const status = await getBridgeStatus(s.mt5BridgeUrl);
  await log("info", "mt5", `MT5 status requested: action=${body.action ?? "check"}`, { reachable: status.reachable });
  return NextResponse.json({
    bridgeRunning: status.data?.bridgeRunning ?? false,
    reachable: status.reachable,
    mt5Running: status.data?.mt5Running ?? false,
    connected: status.data?.connected ?? false,
    error: status.error,
  });
}
