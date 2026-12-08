import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const limit = Math.min(200, Number(url.searchParams.get("limit") || "50"));
  const signals = await db.signal.findMany({ orderBy: { createdAt: "desc" }, take: limit });
  return NextResponse.json({ signals });
}
