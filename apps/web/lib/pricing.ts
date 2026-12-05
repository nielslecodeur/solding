// Client-safe pricing helpers (no node imports). Used by the mock to seed pm-AMM prices and by /hedge for
// indicative quotes when no live market matches. The real price always comes from the pm-AMM pool.

/** Standard normal CDF (Abramowitz-Stegun 7.1.26). */
export function normCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

export interface ModelInput {
  strikeApr: number;
  windowStart: number;
  windowEnd: number;
  now: number;
  /** Mean APR of settled samples already inside the window (ignored if none). */
  realizedApr: number | null;
  realizedHours: number;
  /** Latest funding APR (best guess for the rest of the window). */
  currentApr: number;
}

/** P(TWAP APR > strike) under a crude "rest of window ~ current rate, with noise" model. */
export function modelYesProb(m: ModelInput): number {
  const total = (m.windowEnd - m.windowStart) / 3600;
  const done = m.realizedApr === null ? 0 : Math.min(m.realizedHours, total);
  const left = Math.max(total - done, 0);
  const mean = ((m.realizedApr ?? 0) * done + m.currentApr * left) / total;
  const hoursUntilStart = Math.max((m.windowStart - m.now) / 3600, 0);
  // APR std of the remaining average: shrinks with the share of the window already realized.
  const sd = 0.07 * (left / total) * Math.sqrt(Math.max(left, 1) / 12) + 0.03 * Math.sqrt(hoursUntilStart / 24) + 1e-4;
  const p = normCdf((mean - m.strikeApr) / sd);
  return Math.min(0.99, Math.max(0.01, p));
}
