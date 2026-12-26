import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { log } from "@/lib/log";
import { captureError } from "@/lib/error-tracking";

export const dynamic = "force-dynamic";

/**
 * GET /api/trades/journal?ticket=X
 *   Returns the journal entry (and Trade notes/tags) for a ticket.
 *
 * POST /api/trades/journal
 *   Body: { ticket, symbol, setup, emotion, lessons, tags, rating? }
 *   Upserts the TradeJournal row and mirrors notes/tags onto the Trade row.
 */
export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const ticket = Number(url.searchParams.get("ticket"));
    if (!ticket) {
      return NextResponse.json({ error: "ticket required" }, { status: 400 });
    }

    const journal = await db.tradeJournal.findFirst({
      where: { ticket },
      orderBy: { id: "desc" },
    }).catch(() => null);

    const trade = await db.trade.findUnique({ where: { ticket } }).catch(() => null);

    // Merge: TradeJournal row is the source of truth; fall back to Trade notes/tags.
    return NextResponse.json({
      ok: true,
      journal: journal
        ? {
            ticket,
            setup: journal.setup,
            emotion: journal.emotion,
            lessons: journal.lessons,
            tags: journal.tags,
            rating: journal.rating,
          }
        : trade && (trade.notes || trade.tags)
          ? {
              ticket,
              setup: "",
              emotion: "",
              lessons: trade.notes ?? "",
              tags: trade.tags ?? "",
              rating: null,
            }
          : null,
    });
  } catch (e) {
    captureError(e, { endpoint: "/api/trades/journal GET" });
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      ticket?: number;
      symbol?: string;
      setup?: string;
      emotion?: string;
      lessons?: string;
      tags?: string;
      rating?: number;
    };
    const ticket = Number(body.ticket);
    if (!ticket) {
      return NextResponse.json({ error: "ticket required" }, { status: 400 });
    }
    const symbol = (body.symbol || "").toUpperCase();
    const setup = body.setup ?? "";
    const emotion = body.emotion ?? "";
    const lessons = body.lessons ?? "";
    const tags = body.tags ?? "";
    const rating =
      typeof body.rating === "number" && body.rating >= 1 && body.rating <= 5
        ? body.rating
        : null;

    // Upsert the journal row (latest entry for this ticket).
    const existing = await db.tradeJournal.findFirst({
      where: { ticket },
      orderBy: { id: "desc" },
    });

    if (existing) {
      await db.tradeJournal.update({
        where: { id: existing.id },
        data: { symbol, setup, emotion, lessons, tags, rating },
      });
    } else {
      await db.tradeJournal.create({
        data: { ticket, symbol, setup, emotion, lessons, tags, rating },
      });
    }

    // Mirror notes/tags onto the Trade row for the closed-trades table filter.
    await db.trade.updateMany({
      where: { ticket },
      data: { notes: lessons, tags },
    }).catch(() => undefined);

    await log("info", "trade", `Journal entry saved for ticket ${ticket}`, {
      ticket,
      emotion,
      tags,
      rating,
    });

    return NextResponse.json({ ok: true, ticket });
  } catch (e) {
    captureError(e, { endpoint: "/api/trades/journal POST" });
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
