// Self-contained (no imports) so it runs directly under node's test runner.
export const MAX_FREEZES = 2;
export const FREEZE_EVERY = 7; // earn a streak freeze every 7 days of streak

const daysBetween = (a: string, b: string): number =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export type StreakState = { streak: number; bestStreak: number; lastDay: string | null; freezes: number; solves: number };

/** Missed days since the last solve (0 = solved yesterday or today). */
export const missedDays = (lastDay: string | null, today: string): number =>
  lastDay ? Math.max(0, daysBetween(lastDay, today) - 1) : Infinity;

/** A streak survives missed days as long as there are enough freezes to cover them. */
export const liveStreakOf = (s: Pick<StreakState, 'streak' | 'lastDay' | 'freezes'>, today: string): number =>
  s.lastDay && missedDays(s.lastDay, today) <= s.freezes ? s.streak : 0;

/**
 * Applies a ranked solve on `day`. Same-day repeats and late (grace-period) solves for an
 * older day than the last one recorded never change the streak.
 */
export const advanceStreak = (s: StreakState, day: string) => {
  const next = { ...s };
  const out = { state: next, extended: false, freezesUsed: 0, freezeEarned: false };
  if (s.lastDay && daysBetween(s.lastDay, day) <= 0) return out;
  const missed = missedDays(s.lastDay, day);
  if (s.lastDay && missed === 0) next.streak += 1;
  else if (s.lastDay && missed <= s.freezes) {
    next.freezes -= missed;
    out.freezesUsed = missed;
    next.streak += 1;
  } else next.streak = 1;
  next.bestStreak = Math.max(next.bestStreak, next.streak);
  next.solves += 1;
  next.lastDay = day;
  out.extended = true;
  if (next.streak % FREEZE_EVERY === 0 && next.freezes < MAX_FREEZES) {
    next.freezes += 1;
    out.freezeEarned = true;
  }
  return out;
};
