import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { withErrorTracking } from "@/lib/error-tracking";
import { log } from "@/lib/log";
import { checkRateLimit } from "@/lib/rate-limit";
import {
  is2faEnabled,
  hasPending2fa,
  start2faSetup,
  confirm2faSetup,
  verifyActive2fa,
  disable2fa,
  cancel2faSetup,
} from "@/lib/twofa";
import { otpauthUri } from "@/lib/totp";

export const dynamic = "force-dynamic";

/**
 * TOTP two-factor authentication for the trading session lock.
 *
 * GET                        -> { ok, enabled, pending }
 * POST { action: "setup" }   -> { ok, secret, otpauth, qrSvg }   (pending state)
 * POST { action: "confirm", token } -> activates the pending secret
 * POST { action: "verify", token }   -> verify active secret (unlock)
 * POST { action: "disable", token }  -> disable 2FA
 * POST { action: "cancel" }          -> abort pending setup
 */

const ACCOUNT = "FINEX Trader (REAL account)";
const ISSUER = "FINEX Indonesia";

export const GET = withErrorTracking(async () => {
  return NextResponse.json({
    ok: true,
    enabled: await is2faEnabled(),
    pending: await hasPending2fa(),
  });
});

export const POST = withErrorTracking(async (req: Request) => {
  const body = (await req.json().catch(() => ({}))) as { action?: string; token?: string };
  const action = body.action ?? "";
  const token = (body.token ?? "").trim();

  // Brute-force guard on token-checking actions.
  if (action === "verify" || action === "confirm" || action === "disable") {
    const allowed = await checkRateLimit(`2fa:${action}`, 10);
    if (!allowed) {
      return NextResponse.json({ error: "Too many attempts — wait a minute" }, { status: 429 });
    }
  }

  switch (action) {
    case "setup": {
      if (await is2faEnabled()) {
        return NextResponse.json({ error: "2FA is already enabled — disable it first" }, { status: 400 });
      }
      const { secret } = await start2faSetup();
      const uri = otpauthUri(secret, ACCOUNT, ISSUER);
      const qrSvg = await QRCode.toString(uri, { type: "svg", margin: 1, width: 220 });
      await log("info", "system", "2FA setup started (pending confirmation)");
      return NextResponse.json({ ok: true, secret, otpauth: uri, qrSvg });
    }

    case "confirm": {
      const ok = await confirm2faSetup(token);
      if (!ok) {
        await log("warn", "system", "2FA confirm failed (wrong token)");
        return NextResponse.json({ error: "Token salah — periksa aplikasi authenticator & coba lagi" }, { status: 403 });
      }
      await log("info", "system", "2FA ENABLED — session unlock now requires TOTP");
      return NextResponse.json({ ok: true, enabled: true });
    }

    case "verify": {
      if (!(await is2faEnabled())) {
        return NextResponse.json({ error: "2FA not enabled" }, { status: 400 });
      }
      const ok = await verifyActive2fa(token);
      if (!ok) {
        await log("warn", "system", "2FA verify failed (wrong token)");
        return NextResponse.json({ error: "Kode tidak valid atau kadaluarsa" }, { status: 403 });
      }
      return NextResponse.json({ ok: true, verified: true });
    }

    case "disable": {
      const ok = await disable2fa(token);
      if (!ok) {
        await log("warn", "system", "2FA disable attempt failed (wrong token)");
        return NextResponse.json({ error: "Kode tidak valid — 2FA tetap aktif" }, { status: 403 });
      }
      await log("warn", "system", "2FA DISABLED by user");
      return NextResponse.json({ ok: true, enabled: false });
    }

    case "cancel": {
      await cancel2faSetup();
      return NextResponse.json({ ok: true });
    }

    default:
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }
});
