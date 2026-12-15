# OU Course Games

**Separate demo** of Oakland University Course Mode with foursome game tracking
(Best Ball, Skins, Wolf, Nassau). Built as a copy of the live OU course GPS app
so Steve can experiment without risking production Course Mode.

## Live OU course is untouched

- Production Course Mode lives in `ou_golf_map/` (worker historically
  `tiny-thunder-291b`). **Do not deploy this folder as that worker.**
- This app is `apps/ou-course-games/` with wrangler name **`ou-course-games`**.
- Outing app `apps/ou-outing/` is also untouched.

## What it includes

- Same Katke-Cousins / R&S Sharf map, GPS, wind, yardages, breaks, flyovers,
  and stroke scorecard as the course copy.
- **Games** panel in the side sheet:
  - Format: Best Ball (default) | Skins | Wolf | Nassau
  - 2–4 player nicknames (localStorage)
  - Per-hole multi-player stroke entry for the selected format
  - Running standings for the selected format
- Game state key: `ou-course-games-state-v1` (browser localStorage only — no
  Durable Object required for games MVP).
- Competition mode is **off** by default in `competition-config.js`.

### Game rules (MVP)

| Format | Scoring |
| --- | --- |
| **Best Ball** | True 2v2 (needs 4 players). Pick Team A (2) and Team B (2). Per hole, each side’s best ball (gross or net) — lower wins, equal halves. Standings show running BB stroke totals for each team plus match status (e.g. Team A 2 up). |
| **Skins** | Lowest unique score wins the hole’s skin(s). Optional carryover on ties. |
| **Wolf** | Wolf rotates by hole; pick a partner or go lone wolf (2 pts). Best-ball team vs field. |
| **Nassau** | 1 unit each for low front 9, back 9, and overall (ties push). Also shows hole W-L-H. |

## Local dev

```bash
cd apps/ou-course-games
npm install
npx wrangler dev
# or static: python3 -m http.server 8787
```

Open the printed localhost URL on a phone or desktop. Pick a course, select a
hole, pick Best Ball / Skins / Wolf / Nassau, enter each player’s strokes.

## Deploy (Mac Mini / Cloudflare)

Requires Cloudflare credentials on the machine (not assumed in the Cloud VM):

```bash
cd apps/ou-course-games
npx wrangler deploy
```

Worker name: **`ou-course-games`**. After first successful deploy, the URL is
whatever Cloudflare assigns for that worker (typically
`https://ou-course-games.<your-account>.workers.dev`). Do not invent a URL
before deploy succeeds.

Dry run without publishing:

```bash
npm run dry-run
```

## Source of the map copy

Scaffolded from the OU course tree on branch
`cursor/ou-course-panel-fmb-44d0` into this folder, then retargeted (worker
name, storage keys, Games UI). Edits here must never be copied back into
`ou_golf_map/` unless explicitly requested as a production change.
