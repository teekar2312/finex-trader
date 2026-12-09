import { NextResponse } from "next/server";
import { verifyLogIntegrity, repairLogChain } from "@/lib/log";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const repair = url.searchParams.get("repair") === "1";
    let repairedCount = 0;
    if (repair) {
      repairedCount = await repairLogChain();
    }
    const broken = await verifyLogIntegrity();
    return NextResponse.json({
      ok: broken.length === 0,
      brokenCount: broken.length,
      brokenIds: broken,
      repaired: repairedCount,
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function POST() {
  // POST = repair mode
  try {
    const repairedCount = await repairLogChain();
    const broken = await verifyLogIntegrity();
    return NextResponse.json({
      ok: broken.length === 0,
      brokenCount: broken.length,
      brokenIds: broken,
      repaired: repairedCount,
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
