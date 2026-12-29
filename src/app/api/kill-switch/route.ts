import { NextResponse } from "next/server";
import { activateKillSwitch, deactivateKillSwitch, getKillSwitchState } from "@/lib/kill-switch";
import { log } from "@/lib/log";
import { broadcast } from "@/lib/ws";
import { notify } from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function GET(_req?: Request) {
  try {
    const st = await getKillSwitchState();
    return NextResponse.json({
      active: st.active,
      reason: st.reason ?? null,
      activatedAt: st.activatedAt ?? null,
      activatedBy: st.activatedBy ?? null,
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      action: "activate" | "deactivate";
      reason?: string;
      by?: string;
    };
    if (body.action !== "activate" && body.action !== "deactivate") {
      return NextResponse.json({ error: "action must be 'activate' or 'deactivate'" }, { status: 400 });
    }
    if (body.action === "activate") {
      const reason = body.reason ?? "manual activation";
      const st = await activateKillSwitch(reason, body.by);
      await log("error", "risk", `KILL SWITCH activated: ${reason}`, { by: body.by });
      broadcast("kill-switch", { active: true, reason, by: body.by });
      try {
        await notify("kill_switch", `*KILL SWITCH ACTIVATED*\nReason: ${reason}\nBy: ${body.by ?? "unknown"}\nAll positions flattened.`);
      } catch {
        // ignore
      }
      return NextResponse.json({ ok: true, ...st });
    }
    const st = await deactivateKillSwitch();
    await log("info", "risk", "Kill switch deactivated", { by: body.by });
    broadcast("kill-switch", { active: false });
    return NextResponse.json({ ok: true, ...st });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
