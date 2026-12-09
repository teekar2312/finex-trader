import { NextResponse } from "next/server";
import { verifyLogIntegrity } from "@/lib/log";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const broken = await verifyLogIntegrity();
    return NextResponse.json({
      ok: broken.length === 0,
      brokenCount: broken.length,
      brokenIds: broken,
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
