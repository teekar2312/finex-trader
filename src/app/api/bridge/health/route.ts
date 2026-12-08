import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getBridgeHealth, pingBridge } from "@/lib/bridge-health";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const s = await getSettings();
    const fresh = await pingBridge(s.mt5BridgeUrl);
    return NextResponse.json({ ok: true, ...fresh });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e), ...getBridgeHealth() }, { status: 500 });
  }
}
