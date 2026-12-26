import { getSessionState } from "@/lib/sessions";
import { newsRelevantCurrencies } from "@/lib/news-blackout";
import type { DisciplineReport, PairConfig } from "@/types";

/**
 * Discipline score.
 *
 * Strategy quality means little without execution quality. This module grades
 * every CLOSED trade against the system's own rules and reports a 0-100 score:
 *
 *   1. Session adherence  — entry opened inside an active trading session
 *   2. Stop-loss present  — broker-side SL was set at entry
 *   3. Stop sanity        — SL distance within the pair's max SL pips (+10% tol)
 *   4. Holding time       — position closed within maxHoldMinutes
 *   5. News phase 1       — entry NOT during the 2-min no-entry zone after
 *                           a high-impact release affecting the pair
 */

export interface DisciplineTrade {
  symbol: string;
  strategy?: string | null;
  openTime: Date;
  closeTime?: Date | null;
  openPrice: number;
  sl: number;
  type?: string;
}

export interface NewsWindow {
  time: Date;
  country: string;
}

export function disciplineScore(
  trades: DisciplineTrade[],
  opts: {
    pairs: PairConfig[];
    maxHoldMinutes: number;
    phase1Minutes?: number;
    newsEvents?: NewsWindow[];
  }
): DisciplineReport {
  const phase1 = opts.phase1Minutes ?? 2;
  const news = opts.newsEvents ?? [];

  const passSession = { pass: 0, total: 0 };
  const passSl = { pass: 0, total: 0 };
  const passStopDist = { pass: 0, total: 0 };
  const passHold = { pass: 0, total: 0 };
  const passPhase1 = { pass: 0, total: 0 };

  for (const t of trades) {
    const pair = opts.pairs.find((p) => p.symbol === t.symbol);
    const pipSize = pair
      ? pair.digits === 3 ? 0.01 : pair.digits === 2 ? 0.1 : 0.0001
      : 0.0001;

    // 1. Session adherence (weekend entries are always violations).
    const st = getSessionState(new Date(t.openTime));
    passSession.total++;
    if (!st.isWeekend && (st.activeSessions.length > 0 || st.overlaps.length > 0)) passSession.pass++;

    // 2. SL present.
    passSl.total++;
    if (t.sl > 0) passSl.pass++;

    // 3. Stop distance within configured max (+10% tolerance).
    if (pair) {
      passStopDist.total++;
      const distPips = t.sl > 0 ? Math.abs(t.openPrice - t.sl) / pipSize : Infinity;
      if (distPips <= pair.maxSlPips * 1.1) passStopDist.pass++;
    }

    // 4. Holding time.
    if (t.closeTime && opts.maxHoldMinutes > 0) {
      passHold.total++;
      const heldMin = (t.closeTime.getTime() - t.openTime.getTime()) / 60_000;
      if (heldMin <= opts.maxHoldMinutes) passHold.pass++;
    }

    // 5. Phase-1 news violation.
    const currencies = newsRelevantCurrencies(t.symbol);
    if (currencies.length > 0 && news.length > 0) {
      passPhase1.total++;
      const violated = news.some(
        (n) =>
          currencies.includes(n.country.toUpperCase()) &&
          t.openTime.getTime() >= n.time.getTime() &&
          t.openTime.getTime() <= n.time.getTime() + phase1 * 60_000
      );
      if (!violated) passPhase1.pass++;
    }
  }

  const breakdown = [
    { label: "Entry dalam sesi aktif", ...passSession },
    { label: "SL terpasang di broker", ...passSl },
    { label: "Jarak SL sesuai konfigurasi", ...passStopDist },
    { label: `Hold time ≤ ${opts.maxHoldMinutes} menit`, ...passHold },
    { label: "Hindari Fase 1 berita (0-2 menit)", ...passPhase1 },
  ].filter((b) => b.total > 0);

  const totalChecks = breakdown.reduce((s, b) => s + b.total, 0);
  const passedChecks = breakdown.reduce((s, b) => s + b.pass, 0);
  const score = totalChecks > 0 ? Math.round((passedChecks / totalChecks) * 100) : 0;

  return { score, tradesChecked: trades.length, breakdown };
}
