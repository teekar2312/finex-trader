import { NextResponse } from "next/server";
import { getRecentLogs } from "@/lib/log";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const limit = Math.min(500, Number(url.searchParams.get("limit") || "200"));
  const level = (url.searchParams.get("level") as "info" | "warn" | "error" | null) || undefined;
  const logs = await getRecentLogs(limit, level ?? undefined);
  return NextResponse.json({ logs });
}
