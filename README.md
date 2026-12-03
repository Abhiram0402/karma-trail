# ▲ Karma Trail: a daily puzzle for Reddit

**Draw one trail. Hit the karma target exactly. The longer your trail, the higher you rank.**

Each day, everyone gets the same 6×6 grid of tiles. ▲ Upvote tiles add karma and ▼ downvote tiles take it away. Drag across touching tiles to build a trail that adds up to **exactly** today's target. You can solve it in a few seconds. Making the *longest* trail is the hard part: you have to weave through the downvotes and pad the trail with small numbers.

- 🥉 **Bronze**: solve it · 🥈 **Silver**: match par · 🥇 **Gold**: beat par
- Resubmit all day. Only your longest trail counts on the leaderboard (ties go to whoever got there first).
- Difficulty rises through the week: par is 6 on Monday and 12 on Sunday.

## Reddit-native features

| Feature | How |
|---|---|
| Daily post | A scheduler cron at 00:00 UTC posts `Karma Trail #N — make exactly T karma (par P)` |
| Yesterday's podium | Each new post gets a distinguished, stickied comment that shouts out yesterday's top 3 |
| Spoiler-free comment sharing | One tap posts `#N 🥇 11 tiles 🟧🟧🟦🟧…` **as the player** (`runAs: 'USER'`). It shows the up/down sequence without giving away where the tiles are |
| Automatic streak flair | Updates on its own after each daily solve (`🔥 7-day streak · best 12 · Karma Trail`). It never overwrites a flair the player chose themselves, has an on/off toggle, and a daily sweep switches broken streaks to a resting flair |
| Attempt history | Every ranked submission is logged with its length and time. The Today board shows each player's try count, and tapping a player opens their full history (lengths only, so nothing is spoiled). Auto-comments say "in N tries". Stored detail is capped at 50 per player per day, but the count is always exact |
| 🧊 Streak freezes | Earn one every 7-day streak (max 2). Each one covers a missed day automatically |
| Leaderboards | Today (tiles) · Week · Year · All-time (points = tiles + medal bonus 🥇5/🥈3/🥉1, one score per day). A pinned "you" row shows the gap to the next player and your top-% |
| 🧠 Hivemind | After you solve, a heatmap shows which tiles the community's best trails used, plus your **Originality %**. It's hidden before you solve, so it never spoils the puzzle |
| Snoovatars | The leaderboard shows players' Snoovatars |
| Fair play | Only the live daily puzzle is ranked, with a 15-minute grace period after midnight. Archive posts are practice. Improving your trail later in the day only adds the difference in points. Resubmitting the exact same trail (either direction) is rejected and not counted as a try |
| Feed splash | The inline card shows the target, player count, the current leader and your streak, then opens the game in expanded mode |
| Journeys | `permissions.journeys` is enabled for engagement telemetry |

## Anti-cheat

Puzzles come from a seeded PRNG (`src/shared/puzzle.ts`), and the server checks every submitted trail: tiles must touch, none can repeat, and the sum must match. Comment text is built on the server from the player's verified best.

## Run & deploy

Requires Node 22.6+ and a Reddit account.

```bash
npm install
npm run login            # devvit login (opens browser)
npm run dev              # playtest on your dev subreddit
npm run deploy           # type-check, lint, upload
npx devvit install r/YourSubreddit   # creates today's post automatically on install
npm run launch           # submit for public review when ready
```

> The app is published as `karmatrail-daily` ([app page](https://developers.reddit.com/apps/karmatrail-daily)) and runs on [r/karmatrail](https://www.reddit.com/r/karmatrail).

Mods also get a subreddit menu action, **"Karma Trail: post today's puzzle"**. It's idempotent, so it posts at most one puzzle per day.

## Project layout

```
src/shared/puzzle.ts     deterministic generator, validator, medals (shared by client + server)
src/server/core/game.ts  Redis: leaderboards (sorted sets), streaks, avatars
src/server/core/post.ts  daily post + yesterday's podium comment
src/server/routes/*      /api/{init,splash,submit,flair,comment}, scheduler, menu, install trigger
src/client/splash.tsx    inline feed card
src/client/game.tsx      the game (expanded view)
```

`VITE_MOCK=1 npx vite build` builds a standalone browser demo with a fake backend.

Tests: `npm run test:unit`
