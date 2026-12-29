import { NextResponse } from "next/server";
import { getSettingsMasked, saveSettings } from "@/lib/settings";
import { log } from "@/lib/log";
import type { Settings } from "@/types";

export const dynamic = "force-dynamic";

export async function GET(_req?: Request) {
  const settings = await getSettingsMasked();
  return NextResponse.json(settings);
}

export async function POST(req: Request) {
  let body: Partial<Settings>;
  try {
    body = (await req.json()) as Partial<Settings>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  try {
    await saveSettings(body);
    await log("info", "system", "Settings updated", { keys: Object.keys(body) });
    const fresh = await getSettingsMasked();
    return NextResponse.json({ ok: true, settings: fresh });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to save settings" },
      { status: 500 }
    );
  }
}
