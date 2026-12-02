import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advanceStreak, liveStreakOf } from './streak.ts';
import type { StreakState } from './streak.ts';

const fresh: StreakState = { streak: 0, bestStreak: 0, lastDay: null, freezes: 0, solves: 0 };
const play = (s: StreakState, ...days: string[]) => days.reduce((acc, d) => advanceStreak(acc, d).state, s);

test('first solve and consecutive days', () => {
  const s = play(fresh, '2026-12-01', '2026-12-02', '2026-12-03');
  assert.equal(s.streak, 3);
  assert.equal(s.solves, 3);
});

test('same-day resubmits and late solves never change the streak', () => {
  const s = play(fresh, '2026-12-01', '2026-12-02');
  assert.equal(advanceStreak(s, '2026-12-02').extended, false);
  assert.equal(advanceStreak(s, '2026-12-01').extended, false);
});

test('missing a day without a freeze resets to 1', () => {
  const s = play(fresh, '2026-12-01', '2026-12-02', '2026-12-04');
  assert.equal(s.streak, 1);
  assert.equal(s.bestStreak, 2);
});

test('7-day streak earns a freeze that covers one missed day', () => {
  let s = play(fresh, ...Array.from({ length: 7 }, (_, i) => `2026-12-0${i + 1}`));
  assert.equal(s.streak, 7);
  assert.equal(s.freezes, 1);
  assert.equal(liveStreakOf(s, '2026-12-09'), 7); // missed the 8th, freeze keeps it alive
  assert.equal(liveStreakOf(s, '2026-12-10'), 0); // two missed days: gone
  const r = advanceStreak(s, '2026-12-09');
  assert.equal(r.freezesUsed, 1);
  s = r.state;
  assert.equal(s.streak, 8);
  assert.equal(s.freezes, 0);
});

test('freezes cap at 2 and cross year boundaries', () => {
  const days: string[] = [];
  for (let i = 0; i < 30; i++) days.push(new Date(Date.UTC(2026, 11, 10 + i)).toISOString().slice(0, 10));
  const s = play(fresh, ...days);
  assert.equal(s.streak, 30);
  assert.equal(s.freezes, 2);
  assert.ok(s.lastDay?.startsWith('2027'));
});
