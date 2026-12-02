import { Hono } from 'hono';
import { createDailyPost } from '../core/post';
import { sweepBrokenStreakFlair } from '../core/game';

export const scheduler = new Hono();

// Runs at 00:00 UTC every day (see devvit.json): publish the new puzzle, then tidy broken-streak flair.
scheduler.post('/daily-post', async (c) => {
  let id = '';
  try {
    id = (await createDailyPost()).id;
  } catch (error) {
    console.error('Daily post failed', error);
  }
  let flipped = 0;
  try {
    flipped = await sweepBrokenStreakFlair();
  } catch (error) {
    console.error('Flair sweep failed', error);
  }
  return c.json({ status: id ? 'success' : 'error', id, flipped }, id ? 200 : 500);
});
