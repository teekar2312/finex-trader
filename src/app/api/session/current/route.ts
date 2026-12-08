import { NextResponse } from "next/server";
import { getSessionState } from "@/lib/sessions";

export const dynamic = "force-dynamic";

export async function GET() {
  const state = getSessionState(new Date());
  return NextResponse.json(state);
}
