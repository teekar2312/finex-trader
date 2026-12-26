import { db } from "@/lib/db";
import { log } from "@/lib/log";

export const dynamic = "force-dynamic";

/**
 * CSV export of trade history for record-keeping / tax reporting.
 *
 * GET ?from=YYYY-MM-DD&to=YYYY-MM-DD&status=CLOSED|OPEN|ALL
 * Returns a text/csv attachment download.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const status = (url.searchParams.get("status") || "CLOSED").toUpperCase();

  const where: Record<string, unknown> = {};
  if (status !== "ALL") where.status = status;
  const openTime: Record<string, Date> = {};
  if (from) openTime.gte = new Date(from + "T00:00:00Z");
  if (to) openTime.lte = new Date(to + "T23:59:59Z");
  if (Object.keys(openTime).length > 0) where.openTime = openTime;

  const trades = await db.trade.findMany({
    where,
    orderBy: { openTime: "asc" },
    take: 5000,
  });

  const header = [
    "ticket",
    "symbol",
    "type",
    "lots",
    "openTime",
    "openPrice",
    "closeTime",
    "closePrice",
    "sl",
    "tp",
    "profit",
    "status",
    "strategy",
    "aiProvider",
    "aiModel",
    "slippagePips",
    "requestLatencyMs",
  ];
  const lines = [header.join(",")];
  for (const t of trades) {
    lines.push(
      [
        t.ticket,
        t.symbol,
        t.type,
        t.lots,
        t.openTime.toISOString(),
        t.openPrice,
        t.closeTime ? t.closeTime.toISOString() : "",
        t.closePrice ?? "",
        t.sl,
        t.tp,
        t.profit ?? "",
        t.status,
        t.strategy ?? "manual",
        t.aiProvider ?? "",
        t.aiModel ?? "",
        t.slippagePips ?? "",
        t.requestLatencyMs ?? "",
      ]
        .map((v) => {
          const s2 = String(v);
          return /[",\n]/.test(s2) ? `"${s2.replace(/"/g, '""')}"` : s2;
        })
        .join(",")
    );
  }

  // Period summary as a trailing comment block (still valid CSV rows skipped by importers).
  const totalProfit = trades.reduce((s, t) => s + (t.profit ?? 0), 0);
  const wins = trades.filter((t) => (t.profit ?? 0) > 0).length;
  lines.push("");
  lines.push(`# Period: ${from ?? "beginning"} to ${to ?? "now"}`);
  lines.push(`# Trades: ${trades.length}, Wins: ${wins}, Win rate: ${trades.length ? ((wins / trades.length) * 100).toFixed(1) : "0.0"}%, Net P&L: ${totalProfit.toFixed(2)} USD`);

  const filename = `finex-trades-${status.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
  await log("info", "system", `CSV export: ${trades.length} trades (${status})`);

  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
