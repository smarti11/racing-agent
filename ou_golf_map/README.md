# OU Golf Map

GPS-aware map for Oakland University Golf & Learning Center:

- **Katke-Cousins** (18 holes)
- **R&S Sharf** (18 holes)

## Features

- Satellite basemap with labeled holes 1–18 per course
- Toggle Katke / Sharf / fairways & greens / **maintenance & cart paths**
- Live **GPS presence** (watch position + accuracy ring)
- Live **wind** on the map: speed, the direction it is coming from, humidity, and, once a hole is selected, whether that wind is into you or helping. The reading is the latest observation from Pontiac airport, the National Weather Service station nearest the course, and it refreshes while the map is open.
- **Yardage curves** on the selected hole: a thin red line at 100 yards from the middle of the green, white at 150, and blue at 200. A curve that would fall behind the tee is left off. Reset clears them
- **Breaks** on each green: a slope picture and arrows showing which way a ball rolls. Drag the ball and the flag and a gold line shows the putt that finishes in the hole, bent by the slope, plus how far left or right to start it. Built from the free USGS 3DEP 1-meter elevation, which comes from the 2016 Oakland County lidar scan. The read is the general fall of the green. A small break can be finer than that scan.
- Tap a hole number to zoom to that hole (par + black-tee yardage), then **Fly over** to zoom in and follow that hole from the tee to the green. Stop, pick another hole, or drag the map to cancel. **Reset** clears the selected hole on either course and zooms back out. Scores stay saved.
- **Front, center, and back** of the green from your GPS, in one short bar. Tap the map to measure to a bunker or a layup. **Center** puts the number back on the middle of the green.
- **Scorecard** for the course you are playing. Katke-Cousins and R&S Sharf each have their own holes and totals; the other course stays hidden until you switch. Each hole shows its handicap (men's or women's, from the Oakland University card). Pick the tee (Black through Silver) to see that tee's yardage and a **plays-like** yardage: one yard added for every three feet the green sits above the tee, and one yard subtracted for every three feet it sits below. Elevations are from USGS 3DEP at the mapped tee and green. Tap a hole, then say the strokes ("five", "birdie", "one over") or type them. Out is holes 1–9, In is holes 10–18, and **18 holes** is the full round. Scores stay in this browser until you tap Clear. **Save this score**, under that course, opens the phone share sheet so the card can be kept in Files or Notes. The microphone needs Safari or Chrome, and HTTPS or localhost.
- **Competition (optional):** **Join today’s board** on the same course QR — nickname + course + **tee flight** + optional Open / Women / Senior. Join syncs the main scorecard (course toggle + tee); switching away from a scored course prompts confirm. Live **gross** board filters **course → tee → division**; mixed “All courses/tees” views are labeled not apples-to-apples. Changing course/tee in player mode while joined updates your competition flight. TV: `?board=1` or `/board`. Join deep link: `?compete=1`.

### Disable Competition for a club

One-line kill switch in `competition-config.js` (OU default **enabled**):

```js
export const COMPETITION_ENABLED = false; // was true
```

Redeploy. That hides the Join banner/board UI, no-ops `?compete=1` / `?board=1`, and 404s `/api/compete/*` + `/ws/compete` (and `/board`). Optional ops override without editing the file: `[vars] COMPETITION_ENABLED = "false"` in `wrangler.toml`.

## Data sources

- Hole lines, greens, fairways, tees, pins, cart paths: [OpenStreetMap](https://www.openstreetmap.org/) contributors
- Scorecard yardages / par: [oakland.edu/golf](https://www.oakland.edu/golf/courses/)
- Imagery: Esri World Imagery (live map). Hole **Video** flyovers are Mapbox Satellite captures baked into MP4s (no live Mapbox tile use on playback).
- Wind: [National Weather Service](https://www.weather.gov/) observation at Pontiac airport (KPTK)
- Green breaks: [USGS 3DEP](https://www.usgs.gov/3d-elevation-program) 1-meter elevation from the 2016 Oakland County lidar (quality level 2)

Hole-to-course assignment uses OSM tags plus scorecard pars; a few holes may need field verification.

## Run locally

```bash
cd ou_golf_map
python3 -m http.server 8091
```

Open `http://localhost:8091` (GPS needs HTTPS or localhost).

## Deploy

`wrangler.toml` names the worker `tiny-thunder-291b`, serves this folder as assets, and runs `worker.js` with a SQLite **CompetitionDay** Durable Object (migration tag `v1`).

**No Competition secrets** for v1 (device token + nickname only). Outing still uses `MYLOOP_OWNER_KEY` on the separate outing Worker.

### Traffic comparison (course vs outing / compete)

This worker binds Workers Analytics Engine as `ANALYTICS` → dataset
`myloop_mode_opens` (shared with `apps/ou-outing` and Copper Hills). Club blob /
index is **`ou`**. Cloudflare creates the dataset **automatically on the first
successful `writeDataPoint`** after the binding is deployed — you do **not** need
to create it in the dashboard first (Create Dataset is a no-op UI bug).

`mode-track.js` (and hub CTAs in `demos/my-loop-ou/`) POST `/api/track` once per
tab session. When `env.ANALYTICS` is present, the handler calls `writeDataPoint`
and returns `{ ok: true, tracked: true }`. If AE is disabled at the account
level, the handler no-ops and returns `{ ok: true, tracked: false }`.

Blob layout: club / mode (`course`|`outing`|`compete`) / source (`app`|`hub`) /
country / detail.

Verify after deploy:

```bash
curl -sS -X POST https://tiny-thunder-291b.smarti2006.workers.dev/api/track \
  -H 'content-type: application/json' \
  -d '{"mode":"course","source":"manual","detail":"verify"}'
# expect {"ok":true,"tracked":true,"club":"ou","mode":"course"}
```

If `wrangler deploy` fails with **error 10089**, enable Analytics Engine at
`https://dash.cloudflare.com/<account>/workers/analytics-engine` (product enable —
not Create Dataset), then redeploy.

On the Mac Mini (repo at `~/racing-agent`):

```bash
cd ~/racing-agent
git fetch origin
git checkout cursor/ou-ae-mode-tracking-44d0   # or main after merge
git pull origin cursor/ou-ae-mode-tracking-44d0
cd ~/racing-agent/ou_golf_map
npm install          # first time / when wrangler bumps
npx wrangler deploy  # must run from ou_golf_map/ — applies DO migration + AE binding
```

Also redeploy outing so both share the same dataset:

```bash
cd ~/racing-agent/apps/ou-outing
npx wrangler deploy
```

URLs after deploy:

| Surface | URL |
|--------|-----|
| Player (GPS + scorecard + join CTA) | `https://tiny-thunder-291b.smarti2006.workers.dev/` |
| Join sheet deep link | `https://tiny-thunder-291b.smarti2006.workers.dev/?compete=1` |
| Clubhouse / TV board | `https://tiny-thunder-291b.smarti2006.workers.dev/?board=1` or `/board` |
| Mode-open track | `https://tiny-thunder-291b.smarti2006.workers.dev/api/track` |

Local check:

```bash
cd ou_golf_map
npm test
npx wrangler deploy --dry-run --outdir=/tmp/ou-course-dry-run
npx wrangler dev   # then open / and /?board=1
```

Dashboard drag-and-drop upload is **not enough** once Competition is enabled — the Worker + Durable Object bindings only apply via `npx wrangler deploy` from this folder.
