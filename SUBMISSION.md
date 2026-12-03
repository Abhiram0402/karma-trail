# Devpost submission: Karma Trail

**Tagline:** Draw one trail, hit the karma target exactly. The longer your trail, the higher you rank.

## Inspiration
Karma is the number every redditor knows. We turned it into a puzzle: upvotes push you toward the target and downvotes pull you back. You need both to build a long trail.

## What it does
Each day at 00:00 UTC a new post goes up with a shared 6×6 grid. Players drag one continuous trail across touching tiles so the total is **exactly** the target. Any valid trail solves it, which takes about 10 seconds. The longest trail wins the day. That makes one daily puzzle into an optimization race: players keep returning to the same post to stretch their trail by one more tile and climb the leaderboard.

- Medals: 🥉 solve · 🥈 match par · 🥇 beat par. Par goes up through the week (Monday 6 → Sunday 12).
- 🔥 Daily streaks with automatic streak **user flair** (never overwrites a flair you picked; on/off toggle).
- 🧊 **Streak freezes**: earn one every 7-day streak (max 2); each covers a missed day automatically.
- **One-tap result comments** posted as the player. They show the medal, length and trail colors but not the tile positions, so they don't spoil the puzzle and they fill the comment section.
- Every new post opens with a stickied **shout-out to yesterday's top 3 Trailblazers**.
- **🧠 Hivemind:** after you solve, a heatmap shows which tiles everyone else's best trails used, and you get an **Originality %** ("lone wolf 🐺" vs "with the crowd"). The leaderboard rewards the longest trail, and Hivemind rewards finding a different one, so players argue about both in the comments.
- **Leaderboards: Today · Week · Year · All-time** with Snoovatars. Long-running boards use points (tiles + medal bonus 🥇5/🥈3/🥉1, one score per day). A pinned **"you" row** shows your gap to the next player and your top-%.
- **Attempt history**: the Today board shows each player's try count; tap a player to see their full history (lengths only, no spoilers).
- **Fair play**: the server validates every trail, only the live daily puzzle is ranked (15-minute grace after midnight), and resubmitting the exact same trail is rejected.
- The feed card shows the target, player count and current leader, so the race is visible before you tap in.
- Archive posts stay playable as practice.

## How we built it
Devvit Web (React 19, Tailwind 4, Vite) with a Hono server. Puzzles come from a seeded PRNG shared by client and server, so they need no storage, and the server validates every trail. Redis sorted sets store the daily leaderboards (score = length × 10⁶ plus an earliest-time tiebreak), and hashes store streaks. The Devvit scheduler creates the daily post. We use `runAs: 'USER'` comments, `setUserFlair`, and Journeys.

## Challenges
- Getting dragging to feel right on phones. A tile only registers when your finger is near its center, so cutting a corner doesn't select a diagonal tile. You backtrack by dragging back onto the previous tile.
- Every day has to be solvable. The generator builds the grid around a hidden reference trail of par length, so par is always reachable.

## What's next
Weekly leagues, a Sunday "boss board" (7×7), and community-submitted grids.

## Links
- Demo: https://www.reddit.com/r/karmatrail (a new puzzle post goes up daily at 00:00 UTC; the newest post is live and ranked, older posts are playable as practice)
- Code: https://github.com/Abhiram0402/karma-trail (BSD-3-Clause)
- App: https://developers.reddit.com/apps/karmatrail-daily
