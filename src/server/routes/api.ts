import { Hono } from 'hono';
import { context, reddit, redis } from '@devvit/web/server';
import type {
  ActionResponse,
  AttemptsResponse,
  Board,
  FlairRequest,
  InitResponse,
  Scope,
  SplashResponse,
  SubmitRequest,
  SubmitResponse,
} from '../../shared/api';
import {
  CELLS,
  MEDAL_EMOJI,
  checkPath,
  generatePuzzle,
  isLiveDay,
  medalFor,
  msUntilNextPuzzle,
  originality,
  todayUtc,
  trailEmoji,
  trailKey,
} from '../../shared/puzzle';
import {
  claimTrail,
  clearOurFlair,
  getAttempts,
  getBoard,
  getHeat,
  getMyBest,
  getMyPath,
  getPlayers,
  getUserStats,
  recordAttempt,
  recordDailySolve,
  recordHeat,
  setAutoFlair,
  submitScore,
  syncFlair,
} from '../core/game';

export const api = new Hono();

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const SCOPES: readonly Scope[] = ['day', 'week', 'year', 'all'];

/** The puzzle day belongs to the post, so archive posts stay playable (as practice) forever. */
const postDay = (): string => {
  const d = context.postData?.day;
  return isDay(d) ? d : todayUtc();
};

/** Long-running boards follow the day being played when it's live, otherwise the current period. */
const boardDay = (day: string) => (isLiveDay(day) ? day : todayUtc());

const username = async (): Promise<string | null> => (await reddit.getCurrentUsername()) ?? null;

api.get('/splash', async (c) => {
  const day = postDay();
  const p = generatePuzzle(day);
  const name = await username();
  const [board, myBest, stats] = await Promise.all([getBoard('day', day, null, 1), getMyBest(day, name), getUserStats(name)]);
  return c.json<SplashResponse>({
    type: 'splash',
    number: p.number,
    target: p.target,
    par: p.par,
    isToday: isLiveDay(day),
    players: board.players,
    topLength: board.top[0]?.score ?? null,
    topUser: board.top[0]?.username ?? null,
    myBest,
    streak: stats.streak,
    atRisk: stats.atRisk,
  });
});

api.get('/init', async (c) => {
  const day = postDay();
  const name = await username();
  const [user, myBest, board, myPath, mine] = await Promise.all([
    getUserStats(name),
    getMyBest(day, name),
    getBoard('day', day, name),
    getMyPath(day, name),
    name ? getAttempts(day, name) : Promise.resolve({ attempts: [], total: 0 }),
  ]);
  await redis.incrBy(`opens:${day}`, 1);
  return c.json<InitResponse>({
    type: 'init',
    puzzle: generatePuzzle(day),
    isToday: isLiveDay(day),
    username: name,
    user,
    myBest,
    board,
    // The Hivemind heatmap would spoil the puzzle, so it's only revealed after you solve.
    heat: myBest !== null ? await getHeat(day, CELLS) : null,
    myPath,
    myAttempts: mine.attempts,
    myAttemptTotal: mine.total,
    nextPuzzleInMs: msUntilNextPuzzle(),
  });
});

api.get('/leaderboard', async (c) => {
  const q = c.req.query('scope');
  const scope: Scope = SCOPES.find((s) => s === q) ?? 'day';
  const day = postDay();
  const name = await username();
  return c.json<Board>(await getBoard(scope, scope === 'day' ? day : boardDay(day), name));
});

/** Anyone can view anyone's attempt history for this post's puzzle (lengths only, no positions). */
api.get('/attempts', async (c) => {
  const who = c.req.query('user') ?? (await username()) ?? '';
  if (!/^[A-Za-z0-9_-]{3,20}$/.test(who)) return c.json({ error: 'Bad username' }, 400);
  const day = postDay();
  const { attempts, total } = await getAttempts(day, who);
  return c.json<AttemptsResponse>({ username: who, day, total, attempts });
});

api.post('/submit', async (c) => {
  const body = await c.req.json<SubmitRequest>().catch(() => null);
  if (!body || !Array.isArray(body.path) || body.path.length > CELLS) {
    return c.json<SubmitResponse>({ type: 'submit', ok: false, reason: 'Bad request' }, 400);
  }
  const day = postDay();
  const puzzle = generatePuzzle(day);
  const check = checkPath(puzzle, body.path);
  if (!check.ok) return c.json<SubmitResponse>({ type: 'submit', ok: false, reason: check.reason });

  const name = await username();
  const medal = medalFor(check.length, puzzle.par);
  const live = isLiveDay(day);

  // Logged-out players and archive (practice) puzzles: validate, celebrate, save nothing.
  if (!name || !live) {
    const myBest = Math.max(check.length, (await getMyBest(day, name)) ?? 0);
    return c.json<SubmitResponse>({
      type: 'submit',
      ok: true,
      mode: name ? 'practice' : 'guest',
      length: check.length,
      medal,
      improved: false,
      myBest,
      pointsGained: 0,
      weekRank: null,
      board: await getBoard('day', day, name),
      user: await getUserStats(name),
      streakExtended: false,
      freezesUsed: 0,
      freezeEarned: false,
      flairUpdated: false,
      heat: await getHeat(day, CELLS),
      attempts: [],
      attemptTotal: 0,
    });
  }

  if (!(await claimTrail(day, name, trailKey(body.path)))) {
    return c.json<SubmitResponse>({ type: 'submit', ok: false, reason: 'You already submitted this exact trail — try a new one!' });
  }
  await recordAttempt(day, name, check.length);
  const { improved, prevLen, pointsGained } = await submitScore(day, name, check.length, context.snoovatar);
  if (improved) await recordHeat(day, name, body.path);
  const streak = await recordDailySolve(name, day, medal === 'gold' && prevLen <= puzzle.par);
  // Automatic streak flair: refreshed once per day when the streak grows (or a freeze kicks in).
  const flairUpdated = streak.extended ? await syncFlair(name) : false;

  const [board, user, heat, week, history] = await Promise.all([
    getBoard('day', day, name),
    getUserStats(name),
    getHeat(day, CELLS),
    getBoard('week', day, name, 0),
    getAttempts(day, name),
  ]);
  return c.json<SubmitResponse>({
    type: 'submit',
    ok: true,
    mode: 'ranked',
    length: check.length,
    medal,
    improved,
    myBest: board.me?.score ?? check.length,
    pointsGained,
    weekRank: week.me?.rank ?? null,
    board,
    user,
    streakExtended: streak.extended,
    freezesUsed: streak.freezesUsed,
    freezeEarned: streak.freezeEarned,
    flairUpdated,
    heat,
    attempts: history.attempts,
    attemptTotal: history.total,
  });
});

/** Toggle automatic streak flair. Turning it on is explicit consent, so it may replace a custom flair. */
api.post('/flair', async (c) => {
  const name = await username();
  if (!name) return c.json<ActionResponse>({ ok: false, message: 'Log in to use streak flair' });
  const body = await c.req.json<FlairRequest>().catch(() => null);
  const enabled = body?.enabled !== false;
  await setAutoFlair(name, enabled);
  if (!enabled) {
    await clearOurFlair(name);
    return c.json<ActionResponse>({ ok: true, message: 'Streak flair off' });
  }
  const set = await syncFlair(name, true);
  return c.json<ActionResponse>({
    ok: true,
    message: set ? 'Streak flair on — it updates automatically 🔥' : 'Streak flair on — it appears after your next solve',
  });
});

/** Posts a spoiler-free result comment as the player. Text is built server-side from their verified best. */
api.post('/comment', async (c) => {
  const name = await username();
  const postId = context.postId;
  if (!name || !postId) return c.json<ActionResponse>({ ok: false, message: 'Log in to comment' });
  const day = postDay();
  const puzzle = generatePuzzle(day);
  const [board, stored, heat, players, stats, history] = await Promise.all([
    getBoard('day', day, name, 0),
    getMyPath(day, name),
    getHeat(day, CELLS),
    getPlayers(day),
    getUserStats(name),
    getAttempts(day, name),
  ]);
  const best = board.me?.score;
  if (!best) return c.json<ActionResponse>({ ok: false, message: 'Solve the trail first' });
  const path = stored && checkPath(puzzle, stored).ok ? stored : [];
  const text = [
    `Karma Trail #${puzzle.number} ${MEDAL_EMOJI[medalFor(best, puzzle.par)]} **${best} tiles** (par ${puzzle.par}) in ${history.total} ${history.total === 1 ? 'try' : 'tries'}`,
    path.length ? trailEmoji(puzzle, path) : '',
    [
      `Rank #${board.me?.rank ?? '?'} of ${players}`,
      path.length ? `🧠 ${originality(path, heat, players)}% original` : '',
      stats.streak > 0 ? `🔥 ${stats.streak}-day streak` : '',
    ]
      .filter(Boolean)
      .join(' · '),
  ]
    .filter(Boolean)
    .join('\n\n');
  try {
    await reddit.submitComment({ id: postId, text, runAs: 'USER' });
    return c.json<ActionResponse>({ ok: true, message: 'Result posted to comments!' });
  } catch (e) {
    console.error('comment failed', e);
    return c.json<ActionResponse>({ ok: false, message: 'Could not post comment' });
  }
});
