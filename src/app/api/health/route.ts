import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    app: "finex-trader",
    time: new Date().toISOString(),
    realAccount: true,
    broker: "FINEX Indonesia",
  });
}
