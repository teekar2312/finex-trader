import type { Mt5Position, Mt5Tick, PairConfig } from "@/types";

export interface TrailingResult {
  shouldModify: boolean;
  newSl: number;
  currentSl: number;
  profitPips: number;
  reason: string;
}

/**
 * Compute trailing-stop outcome for a single position.
 *
 * For BUY: when (bid - openPrice) / pipSize >= activationPips, set new SL to
 *   bid - trailingPips * pipSize. Modify only when newSl > currentSl (ratchet).
 * For SELL: mirror — uses ask, and ratchet downward (newSl < currentSl).
 *
 * Returns shouldModify=false when trailing is not configured, the position is
 * not yet in profit past the activation threshold, or the ratchet condition
 * fails.
 */
export function applyTrailingStop(
  position: Mt5Position,
  tick: Mt5Tick,
  pair: PairConfig
): TrailingResult {
  const trailingPips = pair.trailingStopPips ?? 0;
  const activationPips = pair.trailingActivationPips ?? 0;
  const currentSl = position.sl ?? 0;
  if (trailingPips <= 0 || activationPips <= 0) {
    return { shouldModify: false, newSl: currentSl, currentSl, profitPips: 0, reason: "trailing not configured" };
  }
  const pipSize = pair.digits === 3 ? 0.01 : pair.digits === 2 ? 0.1 : 0.0001;

  if (position.type === "BUY") {
    const profitPips = (tick.bid - position.openPrice) / pipSize;
    if (profitPips < activationPips) {
      return { shouldModify: false, newSl: currentSl, currentSl, profitPips, reason: `profit ${profitPips.toFixed(1)}p < activation ${activationPips}p` };
    }
    const newSl = tick.bid - trailingPips * pipSize;
    if (newSl <= currentSl) {
      return { shouldModify: false, newSl: currentSl, currentSl, profitPips, reason: "ratchet: new SL not above current" };
    }
    return { shouldModify: true, newSl, currentSl, profitPips, reason: `trailing BUY: new SL ${newSl} > ${currentSl}` };
  }

  // SELL
  const profitPips = (position.openPrice - tick.ask) / pipSize;
  if (profitPips < activationPips) {
    return { shouldModify: false, newSl: currentSl, currentSl, profitPips, reason: `profit ${profitPips.toFixed(1)}p < activation ${activationPips}p` };
  }
  const newSl = tick.ask + trailingPips * pipSize;
  if (currentSl > 0 && newSl >= currentSl) {
    return { shouldModify: false, newSl: currentSl, currentSl, profitPips, reason: "ratchet: new SL not below current" };
  }
  return { shouldModify: true, newSl, currentSl, profitPips, reason: `trailing SELL: new SL ${newSl} < ${currentSl}` };
}
