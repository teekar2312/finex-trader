import { NextResponse } from "next/server";
import { getSettings } from "@/lib/settings";
import { getAccount, getPositions } from "@/lib/mt5-client";
import { computeRiskStatus } from "@/lib/risk";

export const dynamic = "force-dynamic";

export async function GET() {
  const s = await getSettings();
  const acctR = await getAccount(s.mt5BridgeUrl);
  const posR = await getPositions(s.mt5BridgeUrl);
  const account = acctR.ok ? (acctR.data ?? null) : null;
  const positions = posR.ok ? (posR.data ?? []) : [];
  const risk = await computeRiskStatus(account, positions, s.pairs, s.risk);
  return NextResponse.json({
    ...risk,
    bridgeReachable: acctR.reachable,
    openPositions: positions.length,
  });
}
