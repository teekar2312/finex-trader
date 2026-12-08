import { NextResponse } from "next/server";
import { clearPin, hasPin, setPin, verifyPin } from "@/lib/pin";
import { log } from "@/lib/log";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ ok: true, hasPin: await hasPin() });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { pin?: string };
    const pin = body.pin ?? "";
    if (await hasPin()) {
      // Verify (used as unlock session).
      const ok = await verifyPin(pin);
      if (!ok) return NextResponse.json({ error: "PIN incorrect" }, { status: 403 });
      await log("info", "system", "PIN verified (unlock session)");
      return NextResponse.json({ ok: true, verified: true });
    }
    // No PIN set: set it.
    if (!pin || pin.length < 4) {
      return NextResponse.json({ error: "PIN must be at least 4 characters" }, { status: 400 });
    }
    await setPin(pin);
    await log("info", "system", "PIN set");
    return NextResponse.json({ ok: true, set: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { pin?: string };
    const ok = await clearPin(body.pin ?? "");
    if (!ok) return NextResponse.json({ error: "PIN incorrect" }, { status: 403 });
    await log("info", "system", "PIN cleared");
    return NextResponse.json({ ok: true, cleared: true });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
