import { context, reddit, redis } from '@devvit/web/server';
import type { Attempt, Board, LeaderEntry, Scope, UserStats } from '../../shared/api';
import { advanceStreak, liveStreakOf } from '../../shared/streak';
import {
  generatePuzzle,
  pointsFor,
  todayUtc,
  weekOf,
  yearOf,
} from '../../shared/puzzle';

// ---------------------------------------------------------------- Keys
// Daily board score packs trail length with an earliest-time tiebreak:
//   score = length * 1e6 + (999_999 - secondsIntoDay)
const SCORE_SCALE = 1_000_000;
const AVATARS = 'avatars';
const FLAIR_ACTIVE = 'flair:active'; // users wearing our streak flair, score = day number of last solve

const userKey = (name: string) => `user:${name}`;
const heatKey = (day: string) => `heat:${day}`;
const pathsKey = (day: string) => `paths:${day}`;
const attemptsKey = (day: string, name: string) => `att:${day}:${name}`;
const attemptCountKey = (day: string) => `attcount:${day}`; // user -> submissions today
export const MAX_STORED_ATTEMPTS = 50;
const trailsKey = (day: string, name: string) => `trails:${day}:${name}`; // trail keys already submitted

/** Returns false if this player already submitted this exact trail today (atomic). */
export const claimTrail = async (day: string, username: string, key: string): Promise<boolean> => {
  const added = await redis.hSetNX(trailsKey(day, username), key, '1');
  await redis.expire(trailsKey(day, username), 3 * 86_400);
  return added === 1;
};

export const boardKey = (scope: Scope, day: string): string => {
  switch (scope) {
    case 'day':
      return `lb:${day}`;
    case 'week':
      return `board:week:${weekOf(day)}`;
    case 'year':
      return `board:year:${yearOf(day)}`;
    case 'all':
      return 'board:all';
  }
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const boardLabel = (scope: Scope, day: string): string => {
  if (scope === 'day') return `Puzzle #${generatePuzzle(day).number}`;
  if (scope === 'week') {
    const w = weekOf(day);
    return `Week of ${MONTHS[Number(w.slice(5, 7)) - 1]} ${Number(w.slice(8))}`;
  }
  return scope === 'year' ? yearOf(day) : 'All-time';
};

export const encodeScore = (length: number, now: number = Date.now()): number => {
  const secondsIntoDay = Math.floor((now % 86_400_000) / 1000);
  return length * SCORE_SCALE + (SCORE_SCALE - 1 - secondsIntoDay);
};
export const decodeLength = (score: number): number => Math.floor(score / SCORE_SCALE);
const displayScore = (scope: Scope, raw: number) => (scope === 'day' ? decodeLength(raw) : raw);

// ---------------------------------------------------------------- Streaks

type RawStats = Omit<UserStats, 'atRisk'>;

const readStats = async (username: string | null): Promise<RawStats> => {
  const empty: RawStats = { streak: 0, bestStreak: 0, solves: 0, golds: 0, lastDay: null, freezes: 0, autoFlair: true };
  if (!username) return empty;
  const h = await redis.hGetAll(userKey(username));
  return {
    streak: Number(h.streak ?? 0),
    bestStreak: Number(h.bestStreak ?? 0),
    solves: Number(h.solves ?? 0),
    golds: Number(h.golds ?? 0),
    lastDay: h.lastDay ?? null,
    freezes: Number(h.freezes ?? 0),
    autoFlair: h.autoFlair !== '0', // on by default
  };
};

export const liveStreak = (s: RawStats, today: string = todayUtc()): number => liveStreakOf(s, today);

export const getUserStats = async (username: string | null, today: string = todayUtc()): Promise<UserStats> => {
  const s = await readStats(username);
  const streak = liveStreak(s, today);
  return { ...s, streak, atRisk: streak > 0 && s.lastDay !== today };
};

export const setAutoFlair = (username: string, enabled: boolean) =>
  redis.hSet(userKey(username), { autoFlair: enabled ? '1' : '0' });

/**
 * Records a solve on a ranked day. Handles: first solve ever, repeat solves the same day,
 * late (grace-period) solves for yesterday after already solving today, missed days covered by freezes.
 */
export const recordDailySolve = async (username: string, day: string, newGold: boolean) => {
  const s = await readStats(username);
  const { state, extended, freezesUsed, freezeEarned } = advanceStreak(s, day);
  await redis.hSet(userKey(username), {
    streak: String(state.streak),
    bestStreak: String(state.bestStreak),
    solves: String(state.solves),
    golds: String(s.golds + (newGold ? 1 : 0)),
    lastDay: state.lastDay ?? day,
    freezes: String(state.freezes),
  });
  return { extended, freezesUsed, freezeEarned };
};

// ---------------------------------------------------------------- Flair (automatic)

const OUR_FLAIR = /Karma Trail|trail streak/i;
const streakFlairText = (streak: number, best: number) =>
  `🔥 ${streak}-day streak · best ${best} · Karma Trail`;
const restingFlairText = (best: number) => `Karma Trail · best streak 🔥${best}`;

const currentFlair = async (username: string): Promise<string> => {
  const sub = await reddit.getSubredditByName(context.subredditName);
  const res = await sub.getUserFlair({ usernames: [username] });
  return res.users[0]?.flairText ?? '';
};

/**
 * Keeps the player's streak flair up to date without them pressing anything.
 * Never overwrites a custom flair the player picked themselves unless `force` (explicit opt-in).
 */
export const syncFlair = async (username: string, force = false): Promise<boolean> => {
  const s = await getUserStats(username);
  if (!s.autoFlair || s.bestStreak < 1) return false;
  try {
    const existing = await currentFlair(username);
    if (!force && existing && !OUR_FLAIR.test(existing)) return false; // respect custom flair
    const text = s.streak > 0 ? streakFlairText(s.streak, s.bestStreak) : restingFlairText(s.bestStreak);
    if (existing === text) return false;
    await reddit.setUserFlair({
      subredditName: context.subredditName,
      username,
      text,
      backgroundColor: s.streak > 0 ? '#ff4500' : '#3a4a57',
      textColor: 'light',
    });
    if (s.lastDay) await redis.zAdd(FLAIR_ACTIVE, { member: username, score: Date.parse(s.lastDay) / 86_400_000 });
    return true;
  } catch (e) {
    console.error('flair sync failed', e);
    return false;
  }
};

export const clearOurFlair = async (username: string) => {
  try {
    if (OUR_FLAIR.test(await currentFlair(username))) {
      await reddit.removeUserFlair(context.subredditName, username);
    }
    await redis.zRem(FLAIR_ACTIVE, [username]);
  } catch (e) {
    console.error('flair clear failed', e);
  }
};

/** Daily cron: flip flair of players whose streak just broke from "🔥 N" to a resting flair. */
export const sweepBrokenStreakFlair = async (today: string = todayUtc(), limit = 200) => {
  const cutoff = Date.parse(today) / 86_400_000 - 2; // last solved before yesterday
  const stale = await redis.zRange(FLAIR_ACTIVE, 0, cutoff, { by: 'score' });
  let flipped = 0;
  for (const { member } of stale.slice(0, limit)) {
    const s = await getUserStats(member, today);
    if (s.streak > 0) continue; // still protected by a freeze
    await syncFlair(member);
    await redis.zRem(FLAIR_ACTIVE, [member]);
    flipped++;
  }
  return flipped;
};

// ---------------------------------------------------------------- Scores & boards

/** Saves a ranked trail. Returns whether it beat the player's previous best and the points added. */
export const submitScore = async (day: string, username: string, length: number, snoovatar: string | undefined) => {
  const prev = await redis.zScore(boardKey('day', day), username);
  const prevLen = prev === undefined ? 0 : decodeLength(prev);
  if (snoovatar) await redis.hSet(AVATARS, { [username]: snoovatar });
  if (length <= prevLen) return { improved: false, prevLen, pointsGained: 0 };

  await redis.zAdd(boardKey('day', day), { member: username, score: encodeScore(length) });
  // Long-running boards get the *difference* so improving later in the day never double counts.
  const par = generatePuzzle(day).par;
  const pointsGained = pointsFor(length, par) - (prevLen ? pointsFor(prevLen, par) : 0);
  await Promise.all(
    (['week', 'year', 'all'] as const).map((s) => redis.zIncrBy(boardKey(s, day), username, pointsGained))
  );
  return { improved: true, prevLen, pointsGained };
};

export const getMyBest = async (day: string, username: string | null): Promise<number | null> => {
  if (!username) return null;
  const s = await redis.zScore(boardKey('day', day), username);
  return s === undefined ? null : decodeLength(s);
};

export const getPlayers = (day: string) => redis.zCard(boardKey('day', day));

const rankOf = async (key: string, username: string) => {
  const [asc, total] = await Promise.all([redis.zRank(key, username), redis.zCard(key)]);
  return asc === undefined ? null : { rank: total - asc, total };
};

export const getBoard = async (scope: Scope, day: string, me: string | null, count = 10): Promise<Board> => {
  const key = boardKey(scope, day);
  const [rows, players] = await Promise.all([
    count > 0 ? redis.zRange(key, 0, count - 1, { by: 'rank', reverse: true }) : Promise.resolve([]),
    redis.zCard(key),
  ]);
  const names = rows.map((r) => r.member);
  const [avatars, stats, counts] = await Promise.all([
    names.length ? redis.hMGet(AVATARS, names) : Promise.resolve([]),
    Promise.all(names.map((n) => getUserStats(n))),
    scope === 'day' && names.length ? redis.hMGet(attemptCountKey(day), names) : Promise.resolve([]),
  ]);
  const top: LeaderEntry[] = rows.map((r, i) => ({
    rank: i + 1,
    username: r.member,
    score: displayScore(scope, r.score),
    snoovatar: avatars[i] ?? null,
    streak: stats[i]?.streak ?? 0,
    attempts: scope === 'day' ? Number(counts[i] ?? 0) || null : null,
  }));

  let mine: Board['me'] = null;
  if (me) {
    const pos = await rankOf(key, me);
    const raw = await redis.zScore(key, me);
    if (pos && raw !== undefined) {
      let next: { username: string; gap: number } | null = null;
      if (pos.rank > 1) {
        const [above] = await redis.zRange(key, pos.rank - 2, pos.rank - 2, { by: 'rank', reverse: true });
        if (above) {
          // Ties go to whoever got there first, so you need one more than the player above.
          const gap = displayScore(scope, above.score) - displayScore(scope, raw) + 1;
          next = { username: above.member, gap: Math.max(1, gap) };
        }
      }
      mine = {
        rank: pos.rank,
        score: displayScore(scope, raw),
        percentile: Math.max(1, Math.ceil((pos.rank / pos.total) * 100)),
        next,
      };
    }
  }
  return { scope, label: boardLabel(scope, day), unit: scope === 'day' ? 'tiles' : 'pts', players, top, me: mine };
};

// ---------------------------------------------------------------- Hivemind

const parsePath = (raw: string | undefined): number[] | null => {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) && v.every((n) => typeof n === 'number') ? v : null;
  } catch {
    return null;
  }
};

export const getMyPath = async (day: string, username: string | null) =>
  username ? parsePath(await redis.hGet(pathsKey(day), username)) : null;

/** Swap the player's previous best trail out of the heatmap and the new one in. */
export const recordHeat = async (day: string, username: string, path: number[]) => {
  const old = await getMyPath(day, username);
  const delta = new Map<number, number>();
  for (const i of old ?? []) delta.set(i, (delta.get(i) ?? 0) - 1);
  for (const i of path) delta.set(i, (delta.get(i) ?? 0) + 1);
  await Promise.all(
    [...delta].filter(([, d]) => d !== 0).map(([i, d]) => redis.hIncrBy(heatKey(day), String(i), d))
  );
  await redis.hSet(pathsKey(day), { [username]: JSON.stringify(path) });
};

export const getHeat = async (day: string, cells: number): Promise<number[]> => {
  const h = await redis.hGetAll(heatKey(day));
  return Array.from({ length: cells }, (_, i) => Math.max(0, Number(h[String(i)] ?? 0)));
};

// ---------------------------------------------------------------- Attempt history

/** Logs every ranked submission. Counting never stops; stored detail is capped to keep Redis small. */
export const recordAttempt = async (day: string, username: string, length: number) => {
  const n = await redis.hIncrBy(attemptCountKey(day), username, 1);
  if (n <= MAX_STORED_ATTEMPTS) {
    const a: Attempt = { n, length, at: Date.now() };
    await redis.hSet(attemptsKey(day, username), { [String(n)]: JSON.stringify(a) });
  }
  return n;
};

const isAttempt = (v: unknown): v is Attempt =>
  typeof v === 'object' && v !== null && 'n' in v && 'length' in v && 'at' in v;

export const getAttempts = async (day: string, username: string) => {
  const [h, total] = await Promise.all([
    redis.hGetAll(attemptsKey(day, username)),
    redis.hGet(attemptCountKey(day), username),
  ]);
  const attempts = Object.values(h)
    .map((raw) => {
      try {
        const v: unknown = JSON.parse(raw);
        return isAttempt(v) ? v : null;
      } catch {
        return null;
      }
    })
    .filter((a): a is Attempt => a !== null)
    .sort((a, b) => a.n - b.n);
  return { attempts, total: Number(total ?? attempts.length) };
};
