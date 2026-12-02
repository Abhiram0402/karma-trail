import type { Medal, Puzzle } from './puzzle';

export type Scope = 'day' | 'week' | 'year' | 'all';

export type LeaderEntry = {
  rank: number;
  username: string;
  score: number; // tiles for 'day', points otherwise
  snoovatar: string | null;
  streak: number;
  attempts: number | null; // today's submissions (day board only)
};

/** One submitted trail. Lengths only — never tile positions — so history is spoiler-free. */
export type Attempt = { n: number; length: number; at: number };

export type AttemptsResponse = {
  username: string;
  day: string;
  total: number; // all submissions (stored history is capped)
  attempts: Attempt[];
};

export type Board = {
  scope: Scope;
  label: string; // e.g. "Today · #5", "Week of Nov 23", "2026", "All-time"
  unit: 'tiles' | 'pts';
  players: number;
  top: LeaderEntry[];
  me: {
    rank: number;
    score: number;
    percentile: number; // "top X%"
    next: { username: string; gap: number } | null; // the player directly above you
  } | null;
};

export type UserStats = {
  streak: number; // live streak (0 if broken)
  bestStreak: number;
  solves: number;
  golds: number;
  lastDay: string | null;
  freezes: number;
  autoFlair: boolean;
  atRisk: boolean; // streak alive but today's trail not solved yet
};

export type InitResponse = {
  type: 'init';
  puzzle: Puzzle;
  isToday: boolean; // ranked (live) puzzle vs practice archive
  username: string | null;
  user: UserStats;
  myBest: number | null;
  board: Board;
  heat: number[] | null; // revealed only after you solve
  myPath: number[] | null;
  myAttempts: Attempt[];
  myAttemptTotal: number;
  nextPuzzleInMs: number;
};

export type SplashResponse = {
  type: 'splash';
  number: number;
  target: number;
  par: number;
  isToday: boolean;
  players: number;
  topLength: number | null;
  topUser: string | null;
  myBest: number | null;
  streak: number;
  atRisk: boolean;
};

export type SubmitRequest = { path: number[] };

export type SubmitMode = 'ranked' | 'practice' | 'guest';

export type SubmitResponse =
  | {
      type: 'submit';
      ok: true;
      mode: SubmitMode;
      length: number;
      medal: Medal;
      improved: boolean;
      myBest: number;
      pointsGained: number; // added to week / year / all-time
      weekRank: number | null;
      board: Board;
      user: UserStats;
      streakExtended: boolean;
      freezesUsed: number;
      freezeEarned: boolean;
      flairUpdated: boolean;
      heat: number[];
      attempts: Attempt[];
      attemptTotal: number;
    }
  | { type: 'submit'; ok: false; reason: string };

export type FlairRequest = { enabled: boolean };
export type ActionResponse = { ok: boolean; message: string };
