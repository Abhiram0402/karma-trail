import './index.css';

import { StrictMode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Attempt, Board as BoardData, InitResponse, LeaderEntry, Scope, SubmitResponse } from '../shared/api';
import {
  MEDAL_EMOJI,
  MEDAL_LABEL,
  SIZE,
  isAdjacent,
  medalFor,
  originality,
  trailEmoji,
} from '../shared/puzzle';
import type { Puzzle } from '../shared/puzzle';
import { fetchAttempts, fetchBoard, fetchInit, postComment, setFlair, submitPath } from './api';
import { askRunAsUser, toast, share, vibrate } from './platform';

type Sheet = 'none' | 'howto' | 'result' | 'leaderboard';
type Result = Extract<SubmitResponse, { ok: true }>;

const SEEN_KEY = 'kt-seen-howto';
const seenHowTo = (): boolean => {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return false;
  }
};
const markHowTo = () => {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    /* storage unavailable */
  }
};

const fmtCountdown = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h}h ${String(m).padStart(2, '0')}m ${String(sec).padStart(2, '0')}s`;
};

// ---------------------------------------------------------------- Board

type BoardProps = {
  puzzle: Puzzle;
  path: number[];
  setPath: (updater: (p: number[]) => number[]) => void;
  solved: boolean;
};

const Board = ({ puzzle, path, setPath, solved }: BoardProps) => {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const pendingPop = useRef(false);

  const cellAt = (e: ReactPointerEvent, strict: boolean): number | null => {
    const el = ref.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const size = r.width / SIZE;
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const c = Math.floor(x / size);
    const row = Math.floor(y / size);
    if (c < 0 || c >= SIZE || row < 0 || row >= SIZE) return null;
    if (strict) {
      // While dragging, require the finger to be near the tile centre so diagonals don't misfire.
      const dx = x - (c + 0.5) * size;
      const dy = y - (row + 0.5) * size;
      if (Math.hypot(dx, dy) > size * 0.42) return null;
    }
    return row * SIZE + c;
  };

  const pathRef = useRef(path);
  useLayoutEffect(() => {
    pathRef.current = path;
  }, [path]);
  const commit = (next: number[]) => {
    pathRef.current = next;
    setPath(() => next);
  };

  const onDown = (e: ReactPointerEvent) => {
    const i = cellAt(e, false);
    if (i === null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragging.current = true;
    pendingPop.current = false;
    const p = pathRef.current;
    const last = p[p.length - 1];
    vibrate(8);
    if (p.length === 0) return commit([i]);
    if (i === last) {
      pendingPop.current = true; // tap on the head = undo one step
      return;
    }
    const at = p.indexOf(i);
    if (at >= 0) return commit(p.slice(0, at + 1));
    if (last !== undefined && isAdjacent(last, i)) return commit([...p, i]);
    commit([i]);
  };

  const onMove = (e: ReactPointerEvent) => {
    if (!dragging.current) return;
    const j = cellAt(e, true);
    if (j === null) return;
    const p = pathRef.current;
    const last = p[p.length - 1];
    if (last === undefined || j === last) return;
    pendingPop.current = false;
    if (p.length >= 2 && p[p.length - 2] === j) {
      vibrate(5);
      return commit(p.slice(0, -1));
    }
    if (!p.includes(j) && isAdjacent(last, j)) {
      vibrate(8);
      commit([...p, j]);
    }
  };

  const onUp = () => {
    dragging.current = false;
    if (pendingPop.current) {
      pendingPop.current = false;
      commit(pathRef.current.slice(0, -1));
    }
  };

  const order = useMemo(() => {
    const m = new Map<number, number>();
    path.forEach((i, k) => m.set(i, k));
    return m;
  }, [path]);

  const points = path.map((i) => `${(i % SIZE) + 0.5},${Math.floor(i / SIZE) + 0.5}`).join(' ');
  const head = path[path.length - 1];

  return (
    <div
      ref={ref}
      className={`kt-board ${solved ? 'is-solved' : ''}`}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      role="grid"
      aria-label="Karma Trail board"
    >
      {puzzle.grid.map((v, i) => {
        const k = order.get(i);
        const on = k !== undefined;
        const canExtend = head !== undefined && !on && isAdjacent(head, i);
        return (
          <div
            key={i}
            className={[
              'kt-tile',
              v < 0 ? 'is-down' : 'is-up',
              on ? 'is-on' : '',
              k === 0 ? 'is-start' : '',
              i === head ? 'is-head' : '',
              canExtend ? 'is-next' : '',
            ].join(' ')}
            role="gridcell"
            aria-label={`${v}${on ? ', in trail' : ''}`}
          >
            <span className="kt-arrow">{v < 0 ? '▼' : '▲'}</span>
            <span className="kt-num">{Math.abs(v)}</span>
          </div>
        );
      })}
      <svg className="kt-line" viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden>
        {path.length > 1 && <polyline points={points} />}
      </svg>
    </div>
  );
};

// ---------------------------------------------------------------- Sheets

const SheetFrame = ({ children, onClose }: { children: ReactNode; onClose: () => void }) => (
  <div className="kt-scrim" onClick={onClose}>
    <div className="kt-sheet" onClick={(e) => e.stopPropagation()}>
      <button className="kt-close" onClick={onClose} aria-label="Close">
        ✕
      </button>
      {children}
    </div>
  </div>
);

const HowTo = ({ puzzle, onClose }: { puzzle: Puzzle; onClose: () => void }) => (
  <SheetFrame onClose={onClose}>
    <h2 className="kt-h2">How to play</h2>
    <ol className="kt-steps">
      <li>
        <b>Drag</b> across touching tiles (up, down, left, right) to draw one trail.
      </li>
      <li>
        <span className="kt-chip up">▲ upvotes</span> add karma,{' '}
        <span className="kt-chip down">▼ downvotes</span> take it away.
      </li>
      <li>
        Land on <b>exactly {puzzle.target}</b> karma to submit.
      </li>
      <li>
        <b>Longer trails score higher.</b> Match par ({puzzle.par} tiles) for 🥈, beat it for 🥇.
      </li>
      <li>
        Each day earns <b>points</b> (1 per tile + 🥇5 / 🥈3 / 🥉1) for the Week, Year and All-time boards.
      </li>
      <li>
        Solve daily for a 🔥 <b>streak</b>. Every 7 days earns a 🧊 freeze that saves your streak if you miss a day.
      </li>
    </ol>
    <p className="kt-muted">
      Tap the end of your trail to undo, or tap any trail tile to cut back to it. Resubmit all day — only your
      longest trail counts. New puzzle daily at 00:00 UTC. Your streak shows as flair automatically.
    </p>
    <button className="kt-btn primary wide" onClick={onClose}>
      Let&apos;s go
    </button>
  </SheetFrame>
);

const SCOPE_TABS: { scope: Scope; label: string }[] = [
  { scope: 'day', label: 'Today' },
  { scope: 'week', label: 'Week' },
  { scope: 'year', label: 'Year' },
  { scope: 'all', label: 'All-time' },
];

const fmtTime = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Spoiler-free attempt history: one bar per submission, best highlighted, new personal bests marked. */
const AttemptHistory = ({
  attempts,
  total,
  par,
  title,
}: {
  attempts: Attempt[];
  total: number;
  par: number;
  title?: string;
}) => {
  if (attempts.length === 0) return <p className="kt-muted center small">No ranked attempts yet today.</p>;
  const best = Math.max(...attempts.map((a) => a.length));
  const bestAt = attempts.find((a) => a.length === best)?.n;
  const max = Math.max(best, par + 2);
  // Which attempts set a new personal best (computed up front, not during render).
  const pbs = attempts.reduce<{ top: number; set: Set<number> }>(
    (acc, a) => (a.length > acc.top ? { top: a.length, set: acc.set.add(a.n) } : acc),
    { top: 0, set: new Set() }
  ).set;
  return (
    <div className="kt-attempts">
      <div className="kt-attempts-head">
        <span>{title ?? 'Attempts today'}</span>
        <small>
          {total} {total === 1 ? 'try' : 'tries'} · best {best} on #{bestAt}
        </small>
      </div>
      <ol>
        {attempts.map((a) => {
          const pb = pbs.has(a.n);
          const m = medalFor(a.length, par);
          return (
            <li key={a.n} className={a.length === best ? 'best' : ''}>
              <span className="n">#{a.n}</span>
              <span className="bar">
                <i style={{ width: `${(a.length / max) * 100}%` }} className={m} />
              </span>
              <span className="len">
                {a.length}
                {pb && a.n > 1 ? <em>↑</em> : null}
              </span>
              <span className="t">{fmtTime(a.at)}</span>
            </li>
          );
        })}
      </ol>
      {total > attempts.length && <p className="kt-muted center small">+{total - attempts.length} more not shown</p>}
    </div>
  );
};

const PlayerHistory = ({ username, par }: { username: string; par: number }) => {
  const [data, setData] = useState<{ attempts: Attempt[]; total: number } | null>(null);
  useEffect(() => {
    let alive = true;
    fetchAttempts(username)
      .then((r) => alive && setData(r))
      .catch(() => alive && setData({ attempts: [], total: 0 }));
    return () => {
      alive = false;
    };
  }, [username]);
  return (
    <li className="kt-row-detail">
      {data ? (
        <AttemptHistory attempts={data.attempts} total={data.total} par={par} title={`u/${username}'s attempts`} />
      ) : (
        <p className="kt-muted center small">Loading…</p>
      )}
    </li>
  );
};

const Row = ({
  e,
  unit,
  me,
  open,
  onToggle,
}: {
  e: LeaderEntry;
  unit: string;
  me: boolean;
  open?: boolean | undefined;
  onToggle?: (() => void) | undefined;
}) => (
  <li
    className={`${me ? 'is-me' : ''} ${onToggle ? 'tap' : ''} ${open ? 'open' : ''}`}
    onClick={onToggle}
    role={onToggle ? 'button' : undefined}
    aria-expanded={onToggle ? open : undefined}
  >
    <span className="kt-rank">{e.rank <= 3 ? ['🥇', '🥈', '🥉'][e.rank - 1] : e.rank}</span>
    {e.snoovatar ? (
      <img className="kt-avatar" src={e.snoovatar} alt="" />
    ) : (
      <span className="kt-avatar ph">{e.username.slice(0, 1).toUpperCase()}</span>
    )}
    <span className="kt-name">
      u/{e.username}
      {e.streak >= 2 && <small className="kt-row-streak">🔥{e.streak}</small>}
    </span>
    <span className="kt-len">
      {e.score}
      <small> {unit}</small>
      {e.attempts ? (
        <small className="kt-tries">
          {e.attempts} {e.attempts === 1 ? 'try' : 'tries'}
        </small>
      ) : null}
    </span>
  </li>
);

/** Tabbed leaderboard: top N plus a pinned "you" row and the gap to the next player. */
const Leaderboard = ({
  initial,
  me,
  limit = 10,
  myStreak,
  myAvatar,
  par,
}: {
  par: number;
  initial: BoardData;
  me: string | null;
  limit?: number;
  myStreak: number;
  myAvatar: string | null;
}) => {
  const [scope, setScope] = useState<Scope>('day');
  // Parent remounts this (key = submission count) so every new score shows fresh numbers.
  const [cache, setCache] = useState<Partial<Record<Scope, BoardData>>>({ day: initial });
  const [openUser, setOpenUser] = useState<string | null>(null);
  const toggle = (name: string) => (scope === 'day' ? () => setOpenUser((u) => (u === name ? null : name)) : undefined);

  useEffect(() => {
    if (cache[scope]) return;
    let alive = true;
    fetchBoard(scope)
      .then((b) => alive && setCache((c) => ({ ...c, [scope]: b })))
      .catch(() => alive && toast('Could not load leaderboard'));
    return () => {
      alive = false;
    };
  }, [scope, cache]);

  const b = cache[scope];
  const inTop = b?.me && b.me.rank <= limit;
  return (
    <div className="kt-board-wrap">
      <div className="kt-tabs" role="tablist">
        {SCOPE_TABS.map((t) => (
          <button
            key={t.scope}
            role="tab"
            aria-selected={scope === t.scope}
            className={scope === t.scope ? 'on' : ''}
            onClick={() => setScope(t.scope)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {!b ? (
        <p className="kt-muted center">Loading…</p>
      ) : (
        <>
          <p className="kt-muted center small">
            {b.label} · {b.players} {b.players === 1 ? 'player' : 'players'} ·{' '}
            {b.unit === 'tiles' ? 'longest trail wins · tap a player for their attempts' : 'daily points added up'}
          </p>
          {b.me ? (
            <div className="kt-chase">
              {b.me.rank === 1 ? (
                <span>👑 You&apos;re #1 — defend it!</span>
              ) : b.me.next ? (
                <span>
                  <b>
                    {b.me.next.gap} {b.me.next.gap === 1 ? b.unit.replace(/s$/, '') : b.unit}
                  </b>{' '}
                  to pass u/{b.me.next.username}
                </span>
              ) : null}
              <span className="kt-chase-pct">Top {b.me.percentile}%</span>
            </div>
          ) : (
            <div className="kt-chase muted">
              {me ? "Solve today's trail to get on this board" : 'Log in to join the leaderboard'}
            </div>
          )}
          {b.top.length === 0 ? (
            <p className="kt-muted center">No trails yet. Be the first Trailblazer!</p>
          ) : (
            <ul className="kt-lb">
              {b.top.slice(0, limit).flatMap((e) => [
                <Row
                  key={e.username}
                  e={e}
                  unit={b.unit}
                  me={e.username === me}
                  open={openUser === e.username}
                  onToggle={toggle(e.username)}
                />,
                openUser === e.username && scope === 'day' ? (
                  <PlayerHistory key={`${e.username}-h`} username={e.username} par={par} />
                ) : null,
              ])}
              {b.me && !inTop && me && (
                <>
                  <li className="kt-gap">⋯</li>
                  <Row
                    e={{
                      rank: b.me.rank,
                      username: me,
                      score: b.me.score,
                      snoovatar: myAvatar,
                      streak: myStreak,
                      attempts: null,
                    }}
                    unit={b.unit}
                    me
                    open={openUser === me}
                    onToggle={toggle(me)}
                  />
                  {openUser === me && scope === 'day' && <PlayerHistory username={me} par={par} />}
                </>
              )}
            </ul>
          )}
        </>
      )}
    </div>
  );
};

const Hivemind = ({
  puzzle,
  heat,
  mine,
  players,
}: {
  puzzle: Puzzle;
  heat: number[];
  mine: number[];
  players: number;
}) => {
  const max = Math.max(1, ...heat);
  const own = new Set(mine);
  const pct = originality(mine, heat, players);
  return (
    <div className="kt-hive">
      <div className="kt-hive-head">
        <span>🧠 Hivemind</span>
        {mine.length > 0 && (
          <b>
            {pct}% original
            <small>{pct >= 70 ? ' · lone wolf 🐺' : pct >= 40 ? ' · free thinker' : ' · with the crowd'}</small>
          </b>
        )}
      </div>
      <div className="kt-hive-grid">
        {heat.map((h, i) => (
          <i
            key={i}
            className={own.has(i) ? 'mine' : ''}
            style={{ ['--h' as string]: String(h / max) }}
            title={`${h} players`}
          >
            {(puzzle.grid[i] ?? 0) < 0 ? '−' : ''}
            {Math.abs(puzzle.grid[i] ?? 0)}
          </i>
        ))}
      </div>
      <p className="kt-muted center">Brighter tiles = used by more of today&apos;s best trails. Outlined = yours.</p>
    </div>
  );
};

const Countdown = ({ until }: { until: number }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span>{fmtCountdown(until - now)}</span>;
};

// ---------------------------------------------------------------- Confetti

const burst = () => {
  const colors = ['#ff4500', '#ff8717', '#ffd635', '#7193ff', '#2bd67b', '#ffffff'];
  for (let i = 0; i < 70; i++) {
    const d = document.createElement('i');
    d.className = 'kt-confetti';
    d.style.left = `${Math.random() * 100}vw`;
    d.style.background = colors[i % colors.length] ?? '#fff';
    d.style.animationDelay = `${Math.random() * 0.4}s`;
    d.style.animationDuration = `${1.4 + Math.random() * 1.2}s`;
    d.style.transform = `rotate(${Math.random() * 360}deg)`;
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 3000);
  }
};

// ---------------------------------------------------------------- App

export const App = () => {
  const [data, setData] = useState<InitResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [path, setPathState] = useState<number[]>([]);
  const [sheet, setSheet] = useState<Sheet>('none');
  const [result, setResult] = useState<Result | null>(null);
  const [bestPath, setBestPath] = useState<number[]>([]);
  const [heat, setHeat] = useState<number[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);
  const [until, setUntil] = useState(0);
  const [version, setVersion] = useState(0);
  const [autoFlair, setAutoFlair] = useState(true);
  const [attempts, setAttempts] = useState<{ list: Attempt[]; total: number }>({ list: [], total: 0 });

  useEffect(() => {
    fetchInit()
      .then((d) => {
        setData(d);
        setHeat(d.heat);
        setAutoFlair(d.user.autoFlair);
        setAttempts({ list: d.myAttempts, total: d.myAttemptTotal });
        if (d.myPath) setBestPath(d.myPath);
        setUntil(Date.now() + d.nextPuzzleInMs);
        if (!seenHowTo()) setSheet('howto');
      })
      .catch(() => setError('Could not load today’s trail. Pull to refresh.'));
  }, []);

  // A new puzzle drops at 00:00 UTC — nudge players who leave the game open.
  useEffect(() => {
    if (!until) return;
    const t = setTimeout(() => toast('🆕 A new Karma Trail is live — check the newest post!'), Math.max(0, until - Date.now()));
    return () => clearTimeout(t);
  }, [until]);

  const setPath = useCallback((u: (p: number[]) => number[]) => setPathState(u), []);

  if (error) return <div className="kt-app center kt-muted">{error}</div>;
  if (!data) return <Loading />;

  const { puzzle } = data;
  const sum = path.reduce((s, i) => s + (puzzle.grid[i] ?? 0), 0);
  const exact = sum === puzzle.target && path.length >= 2;
  const over = sum > puzzle.target;
  const pct = Math.max(0, Math.min(100, (sum / puzzle.target) * 100));
  const user = result?.user ?? data.user;
  const board = result?.board ?? data.board;
  const myBest = result?.myBest ?? data.myBest;
  const lenMedal = path.length >= 2 ? medalFor(path.length, puzzle.par) : null;
  const ranked = data.isToday && !!data.username;
  const myAvatar = board.top.find((e) => e.username === data.username)?.snoovatar ?? null;

  const coach = (() => {
    if (path.length === 0) return 'Drag across touching tiles to start your trail';
    if (path.length === 1) return 'Keep going — up, down, left or right';
    if (exact)
      return myBest !== null && path.length <= myBest
        ? `Exact! But your best is ${myBest} tiles — stretch it longer?`
        : `Exact! Submit ${lenMedal ? MEDAL_EMOJI[lenMedal] : ''} or keep stretching`;
    if (over) return `Over by ${sum - puzzle.target} — grab a ▼ downvote or backtrack`;
    return `${puzzle.target - sum} more karma to go`;
  })();

  const submit = async () => {
    if (!exact || busy) return;
    setBusy(true);
    try {
      const r = await submitPath(path);
      if (!r.ok) {
        setShake(true);
        setTimeout(() => setShake(false), 450);
        toast(r.reason);
        return;
      }
      setResult(r);
      setHeat(r.heat);
      if (r.mode === 'ranked') setAttempts({ list: r.attempts, total: r.attemptTotal });
      setVersion((v) => v + 1);
      if (bestPath.length < path.length) setBestPath(path);
      setSheet('result');
      if (r.medal === 'gold' || r.board.me?.rank === 1) burst();
      if (r.freezesUsed > 0) toast(`🧊 ${r.freezesUsed === 1 ? 'A freeze' : `${r.freezesUsed} freezes`} saved your streak!`);
      else if (r.freezeEarned) toast(`🧊 ${r.user.streak}-day streak! You earned a streak freeze`);
      vibrate(30);
    } catch {
      toast('Network hiccup — try again');
    } finally {
      setBusy(false);
    }
  };

  const shareText = () => {
    const len = myBest ?? path.length;
    const m = medalFor(len, puzzle.par);
    const trail = bestPath.length ? `\n${trailEmoji(puzzle, bestPath)}` : '';
    const orig = heat && bestPath.length ? `\n🧠 ${originality(bestPath, heat, board.players)}% original` : '';
    return `Karma Trail #${puzzle.number} ${MEDAL_EMOJI[m]} ${len} tiles (par ${puzzle.par})${trail}${orig}${
      user.streak ? `\n🔥 ${user.streak}-day streak` : ''
    }`;
  };

  const onComment = async (e: ReactMouseEvent) => {
    const allowed = await askRunAsUser(e.nativeEvent);
    if (!allowed) return toast('Permission needed to comment as you');
    const r = await postComment();
    toast(r.message);
  };

  const onToggleFlair = async () => {
    const next = !autoFlair;
    setAutoFlair(next);
    const r = await setFlair(next).catch(() => ({ ok: false, message: 'Could not update flair' }));
    if (!r.ok) setAutoFlair(!next);
    toast(r.message);
  };

  return (
    <div className="kt-app">
      <header className="kt-header">
        <div className="kt-logo">
          <span className="kt-logo-mark">▲</span>
          <span>
            KARMA<b>TRAIL</b>
          </span>
          <span className="kt-pill">#{puzzle.number}</span>
        </div>
        <div className="kt-header-actions">
          <span
            className={`kt-streak ${user.streak > 0 ? 'on' : ''} ${user.atRisk ? 'risk' : ''}`}
            title={`${user.streak}-day streak · best ${user.bestStreak} · ${user.freezes} freeze(s)`}
          >
            🔥 {user.streak}
            {user.freezes > 0 && <small> 🧊{user.freezes}</small>}
          </span>
          <button className="kt-icon" onClick={() => setSheet('leaderboard')} aria-label="Leaderboards">
            🏆
          </button>
          <button className="kt-icon" onClick={() => setSheet('howto')} aria-label="How to play">
            ?
          </button>
        </div>
      </header>

      {!data.isToday ? (
        <div className="kt-banner">
          Practice puzzle — it won&apos;t change leaderboards or streaks. Today&apos;s ranked trail is on the newest
          post.
        </div>
      ) : user.atRisk ? (
        <div className="kt-banner risk">
          🔥 Your {user.streak}-day streak is on the line — solve today to keep it
          {user.freezes > 0 ? ` (🧊 ${user.freezes} freeze${user.freezes > 1 ? 's' : ''} in reserve)` : ''}!
        </div>
      ) : null}

      <section className={`kt-meter ${exact ? 'is-exact' : over ? 'is-over' : ''} ${shake ? 'shake' : ''}`}>
        <div className="kt-meter-row">
          <div>
            <div className="kt-label">KARMA</div>
            <div className="kt-sum">
              <span key={sum} className="bump">
                {sum}
              </span>
              <span className="kt-of">/ {puzzle.target}</span>
            </div>
          </div>
          <div className="kt-right">
            <div className="kt-label">TRAIL</div>
            <div className="kt-sum small">
              {path.length}
              <span className="kt-of"> tiles · par {puzzle.par}</span>
            </div>
          </div>
        </div>
        <div className="kt-bar">
          <div className="kt-bar-fill" style={{ width: `${pct}%` }} />
        </div>
        <div className="kt-coach">{coach}</div>
      </section>

      <Board puzzle={puzzle} path={path} setPath={setPath} solved={exact} />

      <footer className="kt-controls">
        <button className="kt-btn" onClick={() => setPathState((p) => p.slice(0, -1))} disabled={!path.length}>
          ↶ Undo
        </button>
        <button className="kt-btn" onClick={() => setPathState([])} disabled={!path.length}>
          Clear
        </button>
        <button className={`kt-btn primary grow ${exact ? 'glow' : ''}`} onClick={submit} disabled={!exact || busy}>
          {exact ? `Submit ${path.length}-tile trail` : 'Submit'}
        </button>
      </footer>

      <button className="kt-sub" onClick={() => setSheet('leaderboard')}>
        {myBest !== null && board.me ? (
          <span>
            Best <b>{myBest} tiles</b> {MEDAL_EMOJI[medalFor(myBest, puzzle.par)]} in {attempts.total}{' '}
            {attempts.total === 1 ? 'try' : 'tries'} · #{board.me.rank} of {board.players}
            {board.me.next ? ` · ${board.me.next.gap} to pass u/${board.me.next.username}` : ' · 👑'}
          </span>
        ) : (
          <span>{board.players > 0 ? `${board.players} Trailblazers today · 🏆 Leaderboards` : 'Be the first Trailblazer today'}</span>
        )}
      </button>

      {sheet === 'howto' && (
        <HowTo
          puzzle={puzzle}
          onClose={() => {
            markHowTo();
            setSheet('none');
          }}
        />
      )}

      {sheet === 'leaderboard' && (
        <SheetFrame onClose={() => setSheet('none')}>
          <h2 className="kt-h2">Leaderboards</h2>
          <Leaderboard
            key={version}
            par={puzzle.par}
            initial={board}
            me={data.username}
            myStreak={user.streak}
            myAvatar={myAvatar}
          />
          {attempts.total > 0 && (
            <AttemptHistory attempts={attempts.list} total={attempts.total} par={puzzle.par} title="Your attempts today" />
          )}
          {heat ? (
            <Hivemind puzzle={puzzle} heat={heat} mine={bestPath} players={board.players} />
          ) : (
            <p className="kt-banner">🧠 Solve today&apos;s trail to unlock the Hivemind heatmap</p>
          )}
        </SheetFrame>
      )}

      {sheet === 'result' && result && (
        <SheetFrame onClose={() => setSheet('none')}>
          <div className="kt-medal">{MEDAL_EMOJI[result.medal]}</div>
          <h2 className="kt-h2">{result.length}-tile trail!</h2>
          <p className="kt-center-strong">{MEDAL_LABEL[result.medal]}</p>

          {result.mode === 'ranked' ? (
            <div className="kt-stats">
              <div>
                <b>#{result.board.me?.rank ?? '—'}</b>
                <span>of {result.board.players} today</span>
              </div>
              <div>
                <b>🔥 {result.user.streak}</b>
                <span>{result.streakExtended ? 'streak +1!' : 'day streak'}</span>
              </div>
              <div>
                <b>{result.pointsGained > 0 ? `+${result.pointsGained}` : '±0'}</b>
                <span>pts{result.weekRank ? ` · week #${result.weekRank}` : ''}</span>
              </div>
            </div>
          ) : (
            <p className="kt-banner">
              {result.mode === 'guest'
                ? 'Log in to Reddit to save your score, points and streak.'
                : 'Practice run — scores only count on the newest post.'}
            </p>
          )}

          {result.mode === 'ranked' && !result.improved && (
            <p className="kt-muted center">Your best of {result.myBest} still stands — go longer to climb!</p>
          )}
          {result.flairUpdated && (
            <p className="kt-muted center">
              Your flair in this community now shows 🔥 {result.user.streak}
            </p>
          )}

          <div className="kt-trail-share">{trailEmoji(puzzle, path)}</div>
          <div className="kt-actions">
            <button className="kt-btn primary" onClick={onComment} disabled={result.mode !== 'ranked'}>
              💬 Comment result
            </button>
            <button className="kt-btn" onClick={() => void share(shareText())}>
              ↗ Share
            </button>
            <button className="kt-btn" onClick={() => setSheet('leaderboard')}>
              🏆 Leaderboards
            </button>
            <button className="kt-btn" onClick={() => setSheet('none')}>
              ↻ Go longer
            </button>
          </div>

          {result.mode === 'ranked' && (
            <AttemptHistory attempts={attempts.list} total={attempts.total} par={puzzle.par} title="Your attempts today" />
          )}
          {heat && <Hivemind puzzle={puzzle} heat={heat} mine={bestPath} players={result.board.players} />}

          {ranked && (
            <button className={`kt-toggle ${autoFlair ? 'on' : ''}`} onClick={onToggleFlair}>
              <span>🔥 Auto streak flair</span>
              <i aria-hidden />
            </button>
          )}
          <p className="kt-muted center">
            Next trail in <Countdown until={until} />
          </p>
        </SheetFrame>
      )}
    </div>
  );
};

const Loading = () => (
  <div className="kt-app center">
    <div className="kt-loader">▲</div>
  </div>
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
