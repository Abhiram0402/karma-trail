import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPath, generatePuzzle, medalFor, puzzleNumber, shiftDay } from './puzzle.ts';

test('puzzles are deterministic per day', () => {
  assert.deepEqual(generatePuzzle('2026-12-01'), generatePuzzle('2026-12-01'));
  assert.notDeepEqual(generatePuzzle('2026-12-01').grid, generatePuzzle('2026-12-02').grid);
});

test('a year of puzzles stays in range', () => {
  let day = '2026-11-23';
  for (let i = 0; i < 365; i++) {
    const p = generatePuzzle(day);
    assert.ok(p.target >= 12 && p.target <= 45, `${day} target ${p.target}`);
    assert.equal(p.grid.length, 36);
    day = shiftDay(day, 1);
  }
});

test('path validation', () => {
  const p = { day: 'x', number: 1, grid: Array.from({ length: 36 }, () => 1), target: 3, par: 3 };
  assert.equal(checkPath(p, [0, 1, 2]).ok, true);
  assert.equal(checkPath(p, [0, 2, 3]).ok, false); // not adjacent
  assert.equal(checkPath(p, [0, 1, 0]).ok, false); // reuse
  assert.equal(checkPath(p, [0, 1]).ok, false); // wrong sum
  assert.equal(checkPath(p, [5, 6, 7]).ok, false); // row wrap is not adjacent
});

test('medals and numbering', () => {
  assert.equal(medalFor(5, 6), 'bronze');
  assert.equal(medalFor(6, 6), 'silver');
  assert.equal(medalFor(7, 6), 'gold');
  assert.equal(puzzleNumber('2026-11-23'), 1);
});

import { daysBetween, isLiveDay, pointsFor, weekOf } from './puzzle.ts';
test('periods and points', () => {
  assert.equal(weekOf('2026-11-29'), '2026-11-23'); // Sunday -> Monday
  assert.equal(weekOf('2026-11-23'), '2026-11-23');
  assert.equal(daysBetween('2026-12-31', '2027-01-02'), 2);
  assert.equal(pointsFor(7, 6), 12);
  assert.equal(pointsFor(6, 6), 9);
  const now = Date.parse('2026-11-28T00:05:00Z');
  assert.equal(isLiveDay('2026-11-27', now), true);
  assert.equal(isLiveDay('2026-11-27', now + 20 * 60_000), false);
  assert.equal(isLiveDay('2026-11-26', now), false);
});

import { trailKey } from './puzzle.ts';
test('same trail (either direction) has one key; every day has a unique grid', () => {
  assert.equal(trailKey([1, 2, 8]), trailKey([8, 2, 1]));
  assert.notEqual(trailKey([1, 2, 8]), trailKey([1, 7, 8]));
  const seen = new Set<string>();
  let day = '2026-11-23';
  for (let i = 0; i < 3650; i++) {
    const g = generatePuzzle(day).grid.join(',');
    assert.ok(!seen.has(g), `duplicate grid on ${day}`);
    seen.add(g);
    day = shiftDay(day, 1);
  }
});
