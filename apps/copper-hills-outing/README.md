# Copper Hills Outing App (`apps/copper-hills-outing`)

Cloudflare Worker + SQLite Durable Objects outing scorer for **Copper Hills Golf Club** (Oxford, MI).

Join by code/QR · scorekeeper lock · formats · owner sponsors (`MYLOOP_OWNER_KEY`) · day-of PIN · TV (`?tv=1`) · owner (`?owner=1`).

## Demo event

- **Code:** `CHGC`
- **Day-of PIN (demo):** `2026`
- Default layout: **Hill / Marsh** (18) · Blue tees (seed)

Join flow matches OU outing: lobby → enter **CHGC** → pick group → Play / Score / Board / Auction / More (+ TV via `?tv=1`).

Also available: all ordered 18-hole pairs (Hill↔Marsh, Hill↔Jungle, Marsh↔Jungle) and individual 9s (Hill, Marsh, Jungle).

**Live Play/GPS** maps Hill + Marsh + Jungle on **Esri World Imagery** (cost; see `apps/COURSE_MAP_STANDARD.md`). Hill/Marsh from OSM; Jungle from Ariad GPS corridors (scorecard-anchored tees). Tee Points render as circleMarkers — never Leaflet’s default blue pins. Pre-rendered hole **flyover/video** assets live on the course app and are baked from **Mapbox Satellite**.

> **Note (2026-12-09):** An early CHGC Durable Object could seed `event_meta` then abort because demo groups/sponsors/auction rows were missing required SQLite fields (`flight`, `cart`, `accent`, `code`). Deploy after that fix auto-repairs empty-group CHGC rooms on next `/state` access.

## Branding

Copper/rust CH crest throughout (favicon, apple-touch, PWA, splash/header). Do not leave WestWynd red-W or generic dual-letter marks. Cache bust: asset `?v=22` (`icons/mark-copper-ch.png` primary; `*-mark-copper-ch.*`), SW cache `copper-hills-outing-v7`.

## Traffic comparison (course vs outing)

**Workers Analytics Engine is not enabled** on this Cloudflare account (Create Dataset
is broken; deploy with an AE binding fails with **error 10089**). The AE binding is
omitted from `wrangler.toml`.

**Prefer Worker Metrics** for course vs outing volume:

1. Cloudflare → **Workers & Pages** → **`copper-hills-outing`** → **Metrics**
2. Compare the same window on **`copper-hills-course`** → **Metrics**

`public/js/mode-track.js` → `POST /api/track` still runs once per tab session
(`mode=outing`, detail=event code) but returns `{ ok: true, tracked: false }` until
AE is re-bound. See `apps/copper-hills-course/README.md` for how to re-add the
`ANALYTICS` binding + `myloop_mode_opens` dataset when Create Dataset works.

## Deploy (Mac Mini)

```bash
cd ~/racing-agent/apps/copper-hills-outing
git pull origin cursor/copper-hills-cf-analytics-44d0
npx wrangler secret put MYLOOP_OWNER_KEY   # first time / rotate
npx wrangler deploy
```

Worker name: `copper-hills-outing`.

**Never** run `wrangler deploy` from `apps/` or the repo root.

## Demo hub (collaborease)

OU-style static hub with QR + **CHGC** join link: `demos/my-loop-copperhills/` →
**https://collaborease.com/my-loop/copperhills/**. See that README for
`aws s3 sync` on the Mac Mini.

## Local check

```bash
npm test
node --check src/worker.js src/scoring.js src/copper-hills-courses.js public/js/app.js
npx wrangler deploy --dry-run
```
