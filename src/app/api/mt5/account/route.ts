import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getAccount } from "@/lib/mt5-client";

export const dynamic = "force-dynamic";

export async function GET() {
  const s = await getSettings();
  const r = await getAccount(s.mt5BridgeUrl);
  if (!r.ok) {
    return NextResponse.json({ account: null, reachable: r.reachable, error: r.error }, { status: r.reachable ? 502 : 200 });
  }
  return NextResponse.json({ account: r.data, reachable: true });
}
