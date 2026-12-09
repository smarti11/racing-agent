# Copper Hills Course App (`apps/copper-hills-course`)

Player GPS map + scorecard for **Copper Hills Golf Club**, 2125 Lakeville Rd, Oxford, MI 48370 · 248-969-9808 · [copperhills.com](https://copperhills.com/).

27 holes as three nines: **Hill**, **Marsh**, **Jungle**. Tees longest→shortest: **Copper, Blue, White, Green, Yellow**.

**Brand v7:** Copper/rust `#8C3A1E` official copperhills.com lockup (`/icons/logo-lockup.png`, monogram icons), cache-busted favicons / apple-touch / PWA icons. Footer stamp **`brand v7`**. Service worker file: `sw-v7.js`. Hole numbers are colored by nine (**Hill blue**, **Marsh white**, **Jungle red**). Round picker: any single nine or any ordered 18-hole pair.

## Features

- Mapbox Satellite basemap (`COURSE_MAP_STANDARD`)
- Round / layout picker: 9-hole (Hill, Marsh, or Jungle) or 18-hole ordered pairs (all six)
- Hole-number colors by nine on the map markers and scorecard grid
- Wind chip (NWS Pontiac **KPTK**) with into/helping phrasing
- GPS front / middle / back, 100/150/200 yd rings, tap-to-measure
- Score entry (hole grid, totals) + **Save this score** share/download (OU-parity Files/Notes export)
- Competition opt-in (same QR) with kill switch — see below
- Hill + Marsh hole geometry from OpenStreetMap; Jungle is scorecard-only until mapped

Not in this build yet: green-break lidar PNGs, flyover MP4 / voice tracks, USGS plays-like elevations.

## Competition kill switch

File: `competition-config.js`

```js
var ENABLED = true; // set false and redeploy to disable
```

When `false`: Join/board UI hidden, `?compete=1` / `?board=1` no-op, `/api/compete/*` and `/ws/compete` 404.  
Optional Wrangler override: `[vars] COMPETITION_ENABLED = "false"`.  
**Default is `true`.**

## Deploy (Mac Mini)

```bash
cd ~/racing-agent/apps/copper-hills-course
git pull origin cursor/copper-hills-course-outing-44d0
npx wrangler deploy
```

Worker name: `copper-hills-course`. First deploy applies Competition Durable Object migration `v1`.

**Never** run `wrangler deploy` from `apps/` or the repo root.

## Local check

```bash
node --check app.js competition.js score.js worker.js
npx wrangler deploy --dry-run
```
