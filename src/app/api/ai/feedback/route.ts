import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { log } from "@/lib/log";

export const dynamic = "force-dynamic";

interface FeedbackBody {
  signalId?: number;
  rating?: "GOOD" | "BAD";
  comment?: string;
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as FeedbackBody;
    const signalId = Number(body.signalId);
    const rating = body.rating === "GOOD" || body.rating === "BAD" ? body.rating : null;
    if (!Number.isFinite(signalId) || signalId <= 0) {
      return NextResponse.json({ error: "signalId required" }, { status: 400 });
    }
    if (!rating) {
      return NextResponse.json({ error: "rating must be GOOD or BAD" }, { status: 400 });
    }
    // Read signal to capture provider/model.
    const sig = await db.signal.findUnique({ where: { id: signalId } }).catch(() => null);
    if (!sig) {
      return NextResponse.json({ error: "signal not found" }, { status: 404 });
    }
    await db.signal.update({
      where: { id: signalId },
      data: { userRating: rating },
    }).catch(() => {
      // ignore
    });
    await db.aiFeedback.create({
      data: {
        signalId,
        provider: sig.provider,
        model: sig.model,
        rating,
        comment: body.comment ?? null,
      },
    });
    await log("info", "ai", `Feedback for signal ${signalId}: ${rating}`, { signalId, rating, comment: body.comment });
    return NextResponse.json({ ok: true, signalId, rating });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
