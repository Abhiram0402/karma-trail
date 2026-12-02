// Karma Trail — deterministic daily puzzle engine shared by client and server.
// Everyone on Reddit gets the same grid each UTC day.

export const SIZE = 6;
export const CELLS = SIZE * SIZE;
const EPOCH_DAY = '2026-11-23'; // Puzzle #1

export type Puzzle = {
  day: string; // YYYY-MM-DD (UTC)
  number: number; // puzzle #N
  grid: number[]; // CELLS values; negatives are "downvote" tiles
  target: number;
  par: number; // length of the guaranteed reference trail
};

export type Medal = 'bronze' | 'silver' | 'gold';

export type PathCheck =
  | { ok: true; sum: number; length: number }
  | { ok: false; reason: string; sum: number };

const DAY_MS = 86_400_000;

export const todayUtc = (now: number = Date.now()): string =>
  new Date(now).toISOString().slice(0, 10);

export const shiftDay = (day: string, delta: number): string =>
  todayUtc(Date.parse(`${day}T00:00:00Z`) + delta * DAY_MS);

export const puzzleNumber = (day: string): number =>
  Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${EPOCH_DAY}T00:00:00Z`)) / DAY_MS) + 1;

export const msUntilNextPuzzle = (now: number = Date.now()): number =>
  DAY_MS - (now % DAY_MS);

const hashString = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

const mulberry32 = (seed: number) => {
  let a = seed >>> 0;
  return (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const neighbors = (i: number): number[] => {
  const r = Math.floor(i / SIZE);
  const c = i % SIZE;
  const out: number[] = [];
  if (r > 0) out.push(i - SIZE);
  if (r < SIZE - 1) out.push(i + SIZE);
  if (c > 0) out.push(i - 1);
  if (c < SIZE - 1) out.push(i + 1);
  return out;
};

export const isAdjacent = (a: number, b: number): boolean => neighbors(a).includes(b);

// Difficulty ramps through the week: Monday is gentle, Sunday is the boss.
const parForDay = (day: string): number => {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return [12, 6, 7, 8, 9, 10, 11][dow] ?? 8;
};

const randomTile = (rand: () => number): number => {
  if (rand() < 0.2) return -(1 + Math.floor(rand() * 5)); // -1..-5 downvotes
  // Bias toward mid values so trails are interesting.
  const v = 1 + Math.floor(((rand() + rand()) / 2) * 9);
  return Math.min(9, Math.max(1, v));
};

const randomWalk = (rand: () => number, length: number): number[] | null => {
  const start = Math.floor(rand() * CELLS);
  const path = [start];
  const used = new Set(path);
  while (path.length < length) {
    const last = path[path.length - 1];
    if (last === undefined) return null;
    const options = neighbors(last).filter((n) => !used.has(n));
    if (options.length === 0) return null;
    const next = options[Math.floor(rand() * options.length)];
    if (next === undefined) return null;
    path.push(next);
    used.add(next);
  }
  return path;
};

export const generatePuzzle = (day: string): Puzzle => {
  const rand = mulberry32(hashString(`karma-trail:${day}`));
  const par = parForDay(day);
  for (let attempt = 0; attempt < 500; attempt++) {
    const grid = Array.from({ length: CELLS }, () => randomTile(rand));
    const path = randomWalk(rand, par);
    if (!path) continue;
    const target = path.reduce((s, i) => s + (grid[i] ?? 0), 0);
    // Reference trail should use at least one downvote on harder days and land in a readable range.
    const downs = path.filter((i) => (grid[i] ?? 0) < 0).length;
    if (target < 12 || target > 45) continue;
    if (par >= 9 && downs === 0) continue;
    return { day, number: puzzleNumber(day), grid, target, par };
  }
  // Extremely unlikely fallback: a simple snake trail.
  const grid = Array.from({ length: CELLS }, () => randomTile(rand)).map((v) => Math.abs(v));
  const target = [0, 1, 2, 3, 4, 5].slice(0, par).reduce((s, i) => s + (grid[i] ?? 0), 0);
  return { day, number: puzzleNumber(day), grid, target, par };
};

export const checkPath = (puzzle: Puzzle, path: readonly number[]): PathCheck => {
  let sum = 0;
  const seen = new Set<number>();
  for (let k = 0; k < path.length; k++) {
    const i = path[k];
    if (i === undefined || !Number.isInteger(i) || i < 0 || i >= CELLS) {
      return { ok: false, reason: 'Invalid tile', sum };
    }
    if (seen.has(i)) return { ok: false, reason: 'Tiles can only be used once', sum };
    const prev = path[k - 1];
    if (prev !== undefined && !isAdjacent(prev, i)) {
      return { ok: false, reason: 'Tiles must touch', sum };
    }
    seen.add(i);
    sum += puzzle.grid[i] ?? 0;
  }
  if (path.length < 2) return { ok: false, reason: 'Trail needs at least 2 tiles', sum };
  if (sum !== puzzle.target) return { ok: false, reason: `Trail sums to ${sum}, not ${puzzle.target}`, sum };
  return { ok: true, sum, length: path.length };
};

/** Canonical key for a trail: the same tiles walked in reverse are the same trail. */
export const trailKey = (path: readonly number[]): string => {
  const f = path.join('.');
  const r = [...path].reverse().join('.');
  return f < r ? f : r;
};

export const medalFor = (length: number, par: number): Medal =>
  length > par ? 'gold' : length === par ? 'silver' : 'bronze';

export const MEDAL_EMOJI: Record<Medal, string> = { gold: '🥇', silver: '🥈', bronze: '🥉' };
export const MEDAL_LABEL: Record<Medal, string> = {
  gold: 'Gold — beat par!',
  silver: 'Silver — matched par',
  bronze: 'Bronze — solved',
};

// Spoiler-free share line: the order of up/down tiles, not their positions.
export const trailEmoji = (puzzle: Puzzle, path: readonly number[]): string =>
  path.map((i) => ((puzzle.grid[i] ?? 0) < 0 ? '🟦' : '🟧')).join('');

/**
 * Hivemind originality: how rarely the community used the tiles in your trail.
 * heat[i] counts players whose best trail includes tile i (yours included).
 */
export const originality = (path: readonly number[], heat: readonly number[], players: number): number => {
  if (path.length === 0 || players <= 1) return 100;
  const others = players - 1;
  const shared = path.reduce((s, i) => s + Math.max(0, (heat[i] ?? 0) - 1) / others, 0) / path.length;
  return Math.round((1 - Math.min(1, shared)) * 100);
};

// ---------- Points & periods for the long-running leaderboards ----------
export const MEDAL_BONUS: Record<Medal, number> = { gold: 5, silver: 3, bronze: 1 };

/** Daily points: one per tile plus a medal bonus. Only your best trail of the day counts. */
export const pointsFor = (length: number, par: number): number => length + MEDAL_BONUS[medalFor(length, par)];

export const daysBetween = (a: string, b: string): number =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

/** ISO week, UTC, keyed by its Monday (YYYY-MM-DD). */
export const weekOf = (day: string): string => {
  const dow = new Date(`${day}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  return shiftDay(day, -((dow + 6) % 7));
};

export const yearOf = (day: string): string => day.slice(0, 4);

/** A few minutes' grace after midnight so a trail started before the reset still counts. */
export const GRACE_MS = 15 * 60_000;
export const isLiveDay = (day: string, now: number = Date.now()): boolean => {
  const today = todayUtc(now);
  return day === today || (day === shiftDay(today, -1) && now % DAY_MS < GRACE_MS);
};
