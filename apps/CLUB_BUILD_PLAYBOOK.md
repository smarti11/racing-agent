# Club build playbook — player (course) + outing

Use this whenever scaffolding a **new golf / country club** with MyLoop **player mode** and **outing mode**. It captures what we learned building OU, Wyndgate, WestWynd (PR #56), and **Copper Hills** (`apps/copper-hills-course/`, `apps/copper-hills-outing/` — 27-hole Jungle/Hill/Marsh example).

Related: [`COURSE_MAP_STANDARD.md`](./COURSE_MAP_STANDARD.md) — **live GPS = Esri** (cost); **flyover/video MP4s = Mapbox** (baked quality).

## Reference apps (clone from these)

| Mode | Best scaffolds |
|------|----------------|
| Player / course GPS | `apps/copper-hills-course/`, `apps/westwynd-course/`, or OU `ou_golf_map/` / Wyndgate |
| Outing | `apps/copper-hills-outing/`, `apps/westwynd-outing/`, or `apps/ou-outing/` (Worker + Durable Objects + WS) |



### Shipped example — Copper Hills (Oxford, MI)

- Player: `apps/copper-hills-course/` (Worker `copper-hills-course`, Competition kill switch in `competition-config.js`, default **true**).
- Outing: `apps/copper-hills-outing/` (Worker `copper-hills-outing`, demo code **CHGC**).
- Three nines Jungle / Hill / Marsh; tees Copper→Yellow; OSM currently maps Hill+Marsh only.
- **Demo hub (collaborease):** `demos/my-loop-copperhills/` → sync to `s3://collaborease.com/my-loop/copperhills/` (same pattern as OU `demos/my-loop-ou/` → `my-loop/oaklanduniversity/`). See that folder’s README for Mac Mini `aws s3 sync` steps.

Copy the **newest** complete club (WestWynd as of 2026-12) rather than an older half-ported tree, then rebrand + rewire course data.

---

## Player (course) mode checklist

### Scaffold
1. Copy `apps/westwynd-course/` → `apps/<club>-course/` (or OU `ou_golf_map/` / Wyndgate if closer).
2. Rename Worker in `wrangler.toml` (`name = "<club>-course"`).
3. Replace geometry / card / meta with club-specific OSM + scorecard facts.
4. If the scaffold is assets-only, extend `wrangler.toml` like OU: `main = "worker.js"`, `[assets] binding = "ASSETS"`, `run_worker_first = ["/api/*", "/ws/*"]`, SQLite DO migration for `CompetitionDay`. Keep existing GPS/player static assets working.

### Basemap + flyovers (required)
- **Live play / GPS:** **Esri World Imagery** (Leaflet) — free continuous tiles; same pattern as OU outing.
- **Flyover / Video MP4s:** render from **Mapbox Satellite** (`tools/flyover_stage.html` + club `render_*_flyovers.mjs`). Do not bake clips from Esri when Mapbox is available.
- Optional `mapbox-basemap.js` holds the public `pk.` token for tooling/previews only — **not** the live GPS default (Copper Hills+).
- No CARTO / Mapbox label overlays that need a second key (API KEY watermarks).
- Details: `COURSE_MAP_STANDARD.md`.

### Feature parity (Wyndgate / WestWynd bar)
- **Wind:** NWS station nearest the course; hole-relative into/helping phrasing.
- **Breaks:** USGS 3DEP (or local lidar) slopes → `green_slopes.json` / `green_grids.json` + slope PNGs; drag-ball putt line.
- **Plays-like:** populate per-hole `elevFt` in `card.json` from USGS 3DEP / EPQS (`tools/fill_*_elevations.py`). Default schema is tee ids + `green` (putting surface). If the club has a tee named **Green**, store putting-surface elev as `elevFt.pin` instead (WestWynd) so it does not collide with the tee key; wire `playsFor` to prefer `pin`. UI shows plays-like when surface + tee elev exist (`OUScore.playsLike`).
- **Save this score:** `#save-<course>` button + `#save-note-<course>` + share/download via `OUScore.scorecardText` / `scorecardFilename` (same flow as Wyndgate / OU / Indianwood).
- **Flyovers:** per-hole MP4 camera paths rendered with **Mapbox** imagery + **Piper Alba** (or club voice) muxed into blue-tee audio; separate `<audio>` clips for other tees when needed.
- **Scorecard tees:** longest → shortest with **exact club tee names/colors** (never invent “Forward/Red” if the club says Black/Green/etc.). Drop championship tip-only tees from the picker until hole-by-hole yards exist.
- GPS front/middle/back, 100/150/200 yd rings, tap-to-measure, localStorage scoring.
- **Competition (player opt-in):** same course QR — optional “Join today’s board” (nickname + course + tee + optional Open/Women/Senior). Join syncs player scorecard course/tee (confirm if leaving a scored course). Live **daily gross** board filters **course → tee → division**; mixed All courses/tees labeled not apples-to-apples; rows show course when mixed. Mid-round course/tee changes update the competition profile. Worker + `CompetitionDay` DO. TV/board: `?board=1` or `/board`. Label **Gross · Unofficial**. **Do not merge into Outing.**
- **Competition kill switch (required):** every course ships `competition-config.js` with `export const COMPETITION_ENABLED = true|false`. **OU default is `true`.** Set `false` and redeploy to hide Join CTA/board UI, no-op deep links, and 404 competition APIs/WS. Optional Wrangler override: `[vars] COMPETITION_ENABLED = "false"`.

### Player instructions (`#score-hint`)
Keep the same structure and voice across clubs. Only swap club-specific facts (course picker, wind station name, plays-like vs flat yards, Save/export, caveats). Document what the build actually ships — omit features that are not in that app’s UI.

Canonical order:
1. Course picker (if multi-course) → Pick your tee
2. Wind chip + into/helping
3. Under each hole: handicap + yards (plays-like after elevation when `elevFt` exists; otherwise flat card yards)
4. Breaks + drag ball/flag + gold putt line + left/right start words
5. GPS front/middle/back
6. 100/150/200 rings
7. Tap-to-measure → Center
8. Fly over (map) vs Video (+ Scottish/Alba voice: hole, par, tee yardage)
9. Say/type strokes → scores saved in this browser → Reset → Save this score (only if the button exists)
10. Club caveats last (locked tip tees, approximate greens, scorecard source, etc.)

### Branding (critical — iPad Safari is hostile)
Club mark must fully replace any prior OU gold / generic dual-letter mark.

| Surface | Requirement |
|---------|-------------|
| Tab favicon | `/favicon.ico`, `/favicon-32-red-w.png` (or club-color equivalent) |
| Apple / PWA | `/apple-touch-icon-red-w.png`, `/icon-192-*.png`, `/icon-512-*.png`, `manifest.json` |
| Header | `/icons/mark-<club>.svg` (new path, not an overwritten green logo.png) |
| Apple probes | Real PNGs at `/apple-touch-icon.png`, `-precomposed`, `-120x120`, `-152x152`, `-167x167`, `-180x180` |

Rules learned on WestWynd course vs outing:
1. Prefer **outing’s working pattern**: named assets like `mark-red-w.svg`, `apple-touch-icon-red-w.png`, query `?v=N` on link tags.
2. Also ship **Apple fixed paths** as real red (club-color) PNGs — iPad probes those and ignores query strings.
3. **`not_found_handling` must NOT be `single-page-application`** for course Workers if missing icon paths would return HTML. Use `"none"` (404) so probes never get `text/html`.
4. Service worker: **new filename per brand bump** (e.g. `sw-v18.js`). Legacy `sw.js` should only unregister itself. **Never cache** favicons / apple-touch / mark / logo in the SW.
5. Overwrite any old `logo.png` / `mark.svg` so cached HTML cannot resurrect the previous mark.
6. Add a visible footer stamp: **`brand vN`** so iPad verification is obvious.

Club color: sample from the official site mark when possible (WestWynd ≈ `#A11009`).

---

## Competition vs Outing (keep separate)

| | Competition | Outing |
|---|-------------|--------|
| QR | **Same** as player/course map | **Separate** event QR |
| Who | Anyone on the course app (opt-in) | Registered groups for a named event |
| Scoring | Self-entry gross; nickname + device token; day-scoped | Scorekeeper lock, formats, flights, PIN/owner |
| Backend | `CompetitionDay` DO on the **course** Worker | `OutingRoom` (+ registry) on the **outing** Worker |
| Display | Live daily board; `?board=1` clubhouse TV | Event TV `?tv=1`, published results |

Clone Competition from **OU** (`ou_golf_map/worker.js`, `competition.js`, banner/join/board UI). Rebind `CLUB_ID`, layouts, and Eastern (or club) timezone date key.

## Outing mode checklist

### Scaffold
1. Copy `apps/westwynd-outing/` or `apps/ou-outing/` → `apps/<club>-outing/`.
2. `wrangler.toml`: unique Worker name (`<club>-outing`), Durable Object classes/migrations as in the template.
3. Wire `src/*-courses.js` + `public/data/card.json` to the **same tees/yards** as player mode.
4. Owner secret: `MYLOOP_OWNER_KEY` via `npx wrangler secret put` (never commit).

### Architecture (keep)
- Cloudflare Worker + SQLite Durable Objects, WebSockets, scorekeeper lock.
- Formats, sponsors, contests, TV (`?tv=1`), owner (`?owner=1`), day-of PIN.
- Demo event code convention (e.g. WestWynd `WWGC`) — unique per club.
- Never fold outing into the player Competition board.

### Branding
- Fully replace green/gold/generic marks — do not leave dual logos.
- Same red-square (or club mark) treatment as course: splash, header chip, favicon, apple-touch, PWA, TV chrome.
- CSS: map legacy `--gold-*` aliases → club brand tokens if cloning OU outing.
- Cache-bust: new filenames + SW cache name bump; network-first or **no intercept** for brand icons.
- When branding changes, update **both** course and outing icons.

---

## Deploy / QA gotchas (critical)

### Deploy path
```bash
# COURSE — must be inside the app that owns wrangler.toml
# OU template lives at repo-root ou_golf_map/ (Worker name tiny-thunder-291b)
cd ~/racing-agent/ou_golf_map   # or apps/<club>-course
git pull origin <branch>
# Competition uses Durable Objects; first deploy applies migration tag v1.
# No Competition secrets required for v1 (nickname + device token).
npx wrangler deploy

# OUTING
cd ~/racing-agent/apps/<club>-outing
git pull origin <branch>
npx wrangler secret put MYLOOP_OWNER_KEY   # first time / rotate
npx wrangler deploy
```

**Never** run `npx wrangler deploy` from `apps/` or the repo root — Wrangler prompts for a new Worker name (e.g. `apps`) and does not update the club Worker.

Confirm Worker URL: `https://<wrangler-name>.<account>.workers.dev/`.

### iPad / Safari icon cache
1. Confirm **server** bytes are correct (curl favicon / mark / apple-touch — red/club color, not green dual-letter).
2. Open **Private** tab or `/?v=N` — check footer **`brand vN`**.
3. If stamp missing → old HTML/SW still controlling: Settings → Apps → Safari → Clear History and Website Data (or delete `workers.dev` website data).
4. Delete Home Screen shortcut → Add to Home Screen again (iOS caches apple-touch aggressively).
5. Mac Safari can update while iPad lags — always verify iPad separately.

### QA matrix (every new club)
- [ ] Live GPS: Esri World Imagery, no API-key watermarks
- [ ] Flyover MP4s: Mapbox-baked + voice muxed; Video/audio per tee
- [ ] Wind chip + breaks
- [ ] Tee names/yards match club card
- [ ] Course favicon + header + home-screen = club mark
- [ ] Outing favicon + header + home-screen = same club mark
- [ ] Footer shows expected `brand vN` after deploy
- [ ] Competition join → score posts → live board updates; `?board=1` TV; Gross · Unofficial visible
- [ ] Outing demo code joins; scorekeeper lock; TV mode (separate from Competition)
- [ ] Deployed from correct folder (Worker name matches)

---

## Suggested file layout for a new club

```
apps/<club>-course/          # OU reference: ou_golf_map/
  wrangler.toml              # assets + main worker.js + CompetitionDay DO
  worker.js                  # CompetitionDay + /api/compete/* + /ws/compete
  competition-config.js      # COMPETITION_ENABLED + COMPETITION_TEES (kill switch + tee flights)
  competition.js             # join / tee profile / score sync / board render / WS client
  index.html                 # brand + compete banner/modals + ?board=1 TV shell
  mapbox-basemap.js           # optional; Mapbox token for flyover tooling only
  icons/mark-*.svg
  apple-touch-icon*.png
  sw-vN.js
  card.json, greens.geojson, …

apps/<club>-outing/          # separate QR — do not merge with Competition
  wrangler.toml              # name = "<club>-outing"
  public/icons/mark-*.svg
  public/index.html / styles / sw.js
  src/worker.js, *-courses.js
```

---

## Changelog of hard-won lessons

| Issue | Fix |
|-------|-----|
| Live Mapbox-only GPS (cost) | Live GPS = Esri; flyover/video MP4s = Mapbox Satellite; no CARTO label keys |
| CARTO / Mapbox label overlays | Satellite-only live maps — label keys produced API KEY watermarks |
| Silent flyover video | Mux blue voice into MP4; DOM audio for other tees |
| Tee naming | Use club names (e.g. Blue/White/Green/Black), not OU Red/Forward |
| Green dual-WW vs club red W | Full replace; new paths; overwrite legacy `logo.png` / `mark.svg` |
| iPad favicon stuck | Apple sized PNGs as real files; no SPA HTML fallback; new SW filename; brand stamp |
| Deploy from `apps/` | Always `cd` into app folder with `wrangler.toml` |
| Outing works, course doesn’t | Course had SPA + old `logo.png` + sticky `sw.js` — mirror outing icon pattern |
| Tee named Green vs elevFt.green | Putting-surface key must be `elevFt.pin` (or similar); never overwrite the Green tee elev |
