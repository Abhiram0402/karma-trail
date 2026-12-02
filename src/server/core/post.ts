import { context, reddit, redis } from '@devvit/web/server';
import { generatePuzzle, shiftDay, todayUtc, weekOf } from '../../shared/puzzle';
import { getBoard } from './game';

const postKey = (day: string) => `post:${day}`;
const lockKey = (day: string) => `post-lock:${day}`;
const MEDALS = ['🥇', '🥈', '🥉'];

const podium = async (scope: 'day' | 'week', day: string, unit: string) => {
  const b = await getBoard(scope, day, null, 3);
  return b.top.map((e) => `${MEDALS[e.rank - 1] ?? ''} u/${e.username} — ${e.score} ${unit}${e.streak > 1 ? ` · 🔥${e.streak}` : ''}`);
};

/** Creates (exactly once per day, even if cron and a mod click race) the daily post + shout-outs. */
export const createDailyPost = async (day: string = todayUtc()) => {
  const existing = await redis.get(postKey(day));
  if (existing) return { id: existing, created: false };
  const locked = await redis.set(lockKey(day), '1', { nx: true, expiration: new Date(Date.now() + 120_000) });
  if (!locked) return { id: (await redis.get(postKey(day))) ?? '', created: false };

  const p = generatePuzzle(day);
  const post = await reddit.submitCustomPost({
    title: `Karma Trail #${p.number} — make exactly ${p.target} karma (par ${p.par}) 🟧`,
    postData: { day },
    textFallback: {
      text: `Karma Trail #${p.number}: draw one trail of touching tiles that sums to exactly ${p.target}. The longer your trail, the better. Open this post on new Reddit or the app to play!`,
    },
  });
  await redis.set(postKey(day), post.id);

  // Celebrate yesterday's top 3 — and on Mondays, last week's champions.
  try {
    const yesterday = shiftDay(day, -1);
    const sections: string[] = [];
    const daily = await podium('day', yesterday, 'tiles');
    if (daily.length) sections.push(`**Yesterday's Trailblazers (#${p.number - 1})**\n\n${daily.join('  \n')}`);
    if (weekOf(day) === day) {
      const weekly = await podium('week', yesterday, 'pts');
      if (weekly.length) sections.push(`**🏆 Last week's champions**\n\n${weekly.join('  \n')}`);
    }
    if (sections.length) {
      const c = await reddit.submitComment({
        id: post.id,
        text: `${sections.join('\n\n')}\n\nCan anyone go longer today? Post your trail below 👇`,
      });
      await c.distinguish(true);
    }
  } catch (e) {
    console.error('Shout-out comment failed', e);
  }
  console.log(`Created Karma Trail #${p.number} in r/${context.subredditName}: ${post.id}`);
  return { id: post.id, created: true };
};
