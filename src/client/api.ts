import type {
  ActionResponse,
  Attempt,
  AttemptsResponse,
  Board,
  InitResponse,
  Scope,
  SplashResponse,
  SubmitResponse,
  UserStats,
} from '../shared/api';
import {
  CELLS,
  checkPath,
  generatePuzzle,
  medalFor,
  msUntilNextPuzzle,
  pointsFor,
  todayUtc,
} from '../shared/puzzle';
import { MOCK } from './platform';

const json = async <T>(url: string, body?: unknown): Promise<T> => {
  const res = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!res.ok && res.status >= 500) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
};

// ---------- Standalone demo backend (used only when built with VITE_MOCK=1) ----------
const FAKE = ['spez_fan_42', 'TrailGoblin', 'karmaKween', 'u_tilesmith', 'NightOwlPuzzler', 'downvote_dan', 'SnooScout', 'grid_witch', 'tilewise', 'parbuster', 'quietcomet', 'mod_marigold'];
const mock = (() => {
  const day = todayUtc();
  const puzzle = generatePuzzle(day);
  const mult: Record<Scope, number> = { day: 0, week: 5, year: 60, all: 140 };
  const boards: Record<Scope, Map<string, number>> = {
    day: new Map(FAKE.map((n, i) => [n, Math.max(2, puzzle.par + 3 - Math.floor(i / 1.5))])),
    week: new Map(), year: new Map(), all: new Map(),
  };
  for (const s of ['week', 'year', 'all'] as const) {
    FAKE.forEach((n, i) => boards[s].set(n, Math.round(mult[s] * (14 - i * 0.8) + ((i * 7) % 5))));
    boards[s].set('you', Math.round(mult[s] * 9));
  }
  const user: UserStats = { streak: 4, bestStreak: 9, solves: 23, golds: 6, lastDay: null, freezes: 1, autoFlair: true, atRisk: true };
  const streaks = new Map(FAKE.map((n, i) => [n, [12, 3, 27, 0, 5, 1, 8, 0, 2, 15, 0, 4][i] ?? 0]));
  const heat = Array.from({ length: CELLS }, (_, i) => {
    const v = puzzle.grid[i] ?? 0;
    return Math.round((v < 0 ? 18 : 10 + v * 6) + ((i * 37) % 23));
  });
  // Fake attempt histories that climb toward each player's best.
  const attempts = new Map<string, Attempt[]>();
  const start = Date.now() - 6 * 3_600_000;
  for (const [n, best] of boards.day) {
    const tries = 1 + ((n.length * 7) % 6);
    attempts.set(n, Array.from({ length: tries }, (_, k) => ({
      n: k + 1,
      length: Math.max(2, best - (tries - 1 - k) + (k % 2 === 0 ? 0 : -1)),
      at: start + (n.length * 997 + k * 1_700_000) % 20_000_000,
    })).map((a, k, arr) => (k === arr.length - 1 ? { ...a, length: best } : a)));
  }
  let myPath: number[] | null = null;
  const setPath = (p: number[]) => {
    for (const i of myPath ?? []) heat[i] = Math.max(0, (heat[i] ?? 0) - 1);
    for (const i of p) heat[i] = (heat[i] ?? 0) + 1;
    myPath = p;
  };
  const board = (scope: Scope): Board => {
    const sorted = [...boards[scope].entries()].sort((a, b) => b[1] - a[1]);
    const i = sorted.findIndex(([n]) => n === 'you');
    const above = i > 0 ? sorted[i - 1] : undefined;
    const players = sorted.length + (scope === 'day' ? 117 : 300);
    const labels: Record<Scope, string> = { day: `Puzzle #${puzzle.number}`, week: 'This week', year: day.slice(0, 4), all: 'All-time' };
    return {
      scope,
      label: labels[scope],
      unit: scope === 'day' ? 'tiles' : 'pts',
      players,
      top: sorted.slice(0, 10).map(([username, score], k) => ({
        rank: k + 1, username, score, snoovatar: null,
        streak: username === 'you' ? user.streak : streaks.get(username) ?? 0,
        attempts: scope === 'day' ? attempts.get(username)?.length ?? null : null,
      })),
      me: i < 0 ? null : {
        rank: i + 1,
        score: sorted[i]?.[1] ?? 0,
        percentile: Math.max(1, Math.ceil(((i + 1) / players) * 100)),
        next: above ? { username: above[0], gap: above[1] - (sorted[i]?.[1] ?? 0) + 1 } : null,
      },
    };
  };
  return { day, puzzle, boards, user, heat, setPath, board, attempts };
})();

export const fetchInit = async (): Promise<InitResponse> => {
  if (!MOCK) return json<InitResponse>('/api/init');
  return {
    type: 'init',
    puzzle: mock.puzzle,
    isToday: true,
    username: 'you',
    user: { ...mock.user },
    myBest: mock.boards.day.get('you') ?? null,
    board: mock.board('day'),
    heat: mock.boards.day.has('you') ? [...mock.heat] : null,
    myPath: null,
    myAttempts: mock.attempts.get('you') ?? [],
    myAttemptTotal: mock.attempts.get('you')?.length ?? 0,
    nextPuzzleInMs: msUntilNextPuzzle(),
  };
};

export const fetchAttempts = async (user: string): Promise<AttemptsResponse> => {
  if (!MOCK) return json<AttemptsResponse>(`/api/attempts?user=${encodeURIComponent(user)}`);
  const a = mock.attempts.get(user) ?? [];
  return { username: user, day: mock.day, total: a.length, attempts: a };
};

export const fetchBoard = async (scope: Scope): Promise<Board> =>
  MOCK ? mock.board(scope) : json<Board>(`/api/leaderboard?scope=${scope}`);

export const fetchSplash = async (): Promise<SplashResponse> => {
  if (!MOCK) return json<SplashResponse>('/api/splash');
  const b = mock.board('day');
  return {
    type: 'splash',
    number: mock.puzzle.number,
    target: mock.puzzle.target,
    par: mock.puzzle.par,
    isToday: true,
    players: b.players,
    topLength: b.top[0]?.score ?? null,
    topUser: b.top[0]?.username ?? null,
    myBest: null,
    streak: mock.user.streak,
    atRisk: mock.user.atRisk,
  };
};

export const submitPath = async (path: number[]): Promise<SubmitResponse> => {
  if (!MOCK) return json<SubmitResponse>('/api/submit', { path });
  const check = checkPath(mock.puzzle, path);
  if (!check.ok) return { type: 'submit', ok: false, reason: check.reason };
  const mine = mock.attempts.get('you') ?? [];
  mine.push({ n: mine.length + 1, length: check.length, at: Date.now() });
  mock.attempts.set('you', mine);
  const prev = mock.boards.day.get('you') ?? 0;
  const improved = check.length > prev;
  const par = mock.puzzle.par;
  const pointsGained = improved ? pointsFor(check.length, par) - (prev ? pointsFor(prev, par) : 0) : 0;
  if (improved) {
    mock.boards.day.set('you', check.length);
    for (const s of ['week', 'year', 'all'] as const) mock.boards[s].set('you', (mock.boards[s].get('you') ?? 0) + pointsGained);
    mock.setPath(path);
  }
  let streakExtended = false;
  if (mock.user.lastDay !== mock.day) {
    Object.assign(mock.user, {
      lastDay: mock.day, streak: mock.user.streak + 1, solves: mock.user.solves + 1, atRisk: false,
      bestStreak: Math.max(mock.user.bestStreak, mock.user.streak + 1),
    });
    streakExtended = true;
  }
  return {
    type: 'submit',
    ok: true,
    mode: 'ranked',
    length: check.length,
    medal: medalFor(check.length, par),
    improved,
    myBest: Math.max(prev, check.length),
    pointsGained,
    weekRank: mock.board('week').me?.rank ?? null,
    board: mock.board('day'),
    user: { ...mock.user },
    streakExtended,
    freezesUsed: 0,
    freezeEarned: false,
    flairUpdated: streakExtended,
    heat: [...mock.heat],
    attempts: [...mine],
    attemptTotal: mine.length,
  };
};

export const setFlair = async (enabled: boolean): Promise<ActionResponse> => {
  if (!MOCK) return json<ActionResponse>('/api/flair', { enabled });
  mock.user.autoFlair = enabled;
  return { ok: true, message: enabled ? 'Streak flair on — it updates automatically 🔥' : 'Streak flair off' };
};

export const postComment = async (): Promise<ActionResponse> =>
  MOCK ? { ok: true, message: 'Result posted to comments!' } : json<ActionResponse>('/api/comment', {});
