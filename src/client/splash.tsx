import './index.css';

import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { SplashResponse } from '../shared/api';
import { MEDAL_EMOJI, medalFor } from '../shared/puzzle';
import { fetchSplash } from './api';
import { contextUsername, expand } from './platform';

// Decorative 6x6 tile field — a hint of the board without spoiling it.
const PATTERN = [0, 1, 1, 0, 1, 1, 1, 0, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1, 1, 0];
const TRAIL = new Set([7, 8, 14, 20, 21, 27, 28]);

export const Splash = () => {
  const [s, setS] = useState<SplashResponse | null>(null);
  useEffect(() => {
    fetchSplash().then(setS).catch(() => undefined);
  }, []);
  const name = contextUsername();

  const cta = s?.myBest
    ? `Beat your ${s.myBest}-tile trail`
    : s && !s.isToday
      ? 'Play archive puzzle'
      : "Play today's trail";

  return (
    <div className="kt-splash" onClick={(e) => expand(e.nativeEvent)}>
      <div className="kt-splash-art" aria-hidden>
        {PATTERN.map((v, i) => (
          <i key={i} className={`${v ? 'up' : 'down'} ${TRAIL.has(i) ? 'on' : ''}`} style={{ animationDelay: `${i * 25}ms` }} />
        ))}
      </div>
      <div className="kt-splash-body">
        <div className="kt-logo big">
          <span className="kt-logo-mark">▲</span>
          <span>
            KARMA<b>TRAIL</b>
          </span>
        </div>
        {s ? (
          <>
            <div className="kt-splash-goal">
              Make exactly <b>{s.target}</b> karma
            </div>
            <div className="kt-muted">
              #{s.number} · par {s.par} tiles · longest trail wins
            </div>
            <div className="kt-splash-stats">
              <span>👥 {s.players} played</span>
              {s.topLength !== null && (
                <span>
                  🏆 {s.topLength} by u/{s.topUser}
                </span>
              )}
              {s.streak > 0 && <span className="kt-streak on">🔥 {s.streak}</span>}
              {s.myBest !== null && <span>{MEDAL_EMOJI[medalFor(s.myBest, s.par)]} you: {s.myBest}</span>}
            </div>
          </>
        ) : (
          <div className="kt-muted">Loading today&apos;s trail…</div>
        )}
        {s?.atRisk && s.isToday && (
          <div className="kt-banner risk">🔥 Your {s.streak}-day streak ends tonight — play to keep it!</div>
        )}
        <button className="kt-btn primary big glow">{cta} →</button>
        <div className="kt-muted tiny">{name ? `Hey u/${name} — ` : ''}new puzzle daily at 00:00 UTC</div>
      </div>
    </div>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Splash />
  </StrictMode>
);
