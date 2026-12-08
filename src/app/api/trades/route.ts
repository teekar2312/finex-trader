import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const limit = Math.min(500, Number(url.searchParams.get("limit") || "100"));
  const status = url.searchParams.get("status"); // OPEN | CLOSED
  const trades = await db.trade.findMany({
    where: status ? { status } : undefined,
    orderBy: { openTime: "desc" },
    take: limit,
  });
  return NextResponse.json({ trades });
}
