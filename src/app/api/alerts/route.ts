import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { log } from "@/lib/log";

export const dynamic = "force-dynamic";

interface CreateBody {
  symbol?: string;
  condition?: "ABOVE" | "BELOW";
  price?: number;
  note?: string;
}

interface DeleteBody {
  id?: number;
}

export async function GET() {
  try {
    const rows = await db.priceAlert.findMany({ orderBy: { createdAt: "desc" } });
    return NextResponse.json({ ok: true, alerts: rows });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as CreateBody;
    const symbol = (body.symbol || "").toUpperCase();
    const condition = body.condition === "ABOVE" || body.condition === "BELOW" ? body.condition : null;
    const price = Number(body.price);
    if (!symbol || !condition || !Number.isFinite(price) || price <= 0) {
      return NextResponse.json({ error: "symbol, condition (ABOVE|BELOW), price required" }, { status: 400 });
    }
    const alert = await db.priceAlert.create({
      data: {
        symbol,
        condition,
        price,
        note: body.note ?? null,
      },
    });
    await log("info", "system", `Price alert created: ${symbol} ${condition} ${price}`, { id: alert.id, symbol, condition, price });
    return NextResponse.json({ ok: true, alert });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  try {
    // Accept ?id= query param (PriceAlerts UI) or JSON body {id} (API clients).
    const url = new URL(req.url);
    const body = (await req.json().catch(() => ({}))) as DeleteBody;
    const id = Number(body.id ?? url.searchParams.get("id"));
    if (!Number.isFinite(id) || id <= 0) {
      return NextResponse.json({ error: "id required" }, { status: 400 });
    }
    // Soft-delete: mark inactive rather than hard delete.
    await db.priceAlert.update({
      where: { id },
      data: { active: false },
    }).catch(() => {
      // ignore not found
    });
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
