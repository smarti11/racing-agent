# Copper Hills Course App (`apps/copper-hills-course`)

Player GPS map + scorecard for **Copper Hills Golf Club**, 2125 Lakeville Rd, Oxford, MI 48370 · 248-969-9808 · [copperhills.com](https://copperhills.com/).

27 holes as three nines: **Hill**, **Marsh**, **Jungle**. Tees longest→shortest: **Copper, Blue, White, Green, Yellow**.

**Brand v21:** Copper/rust `#8C3A1E` official copperhills.com lockup (`/icons/logo-lockup.png`, monogram icons). Favicon / apple-touch / PWA prefer `icons/mark-copper-ch.png` (PNG listed before SVG; `favicon.svg` embeds that mark; `brand/v21/`) with `*-mark-copper-ch.*` + `?v=21` to bust sticky tab/PWA icon caches. Footer stamp **`brand v21`**. Service worker: `sw-v21.js` (network-first HTML; network-only favicons). Hole numbers are colored by nine (**Hill blue**, **Marsh white**, **Jungle red**). Round picker: any single nine or any ordered 18-hole pair. Jungle flyovers/red lines start on the active tee box (Ariad GPS + scorecard yards). Red/white/blue 100/150/200 yard rings to the green (OU parity).

## Imagery (club standard)

| Surface | Provider |
|---------|----------|
| **Live GPS / play map** | **Esri World Imagery** (cost — continuous on-device tiles) |
| **Flyover / Video MP4s** | **Mapbox Satellite** (quality for baked clips) |

See `apps/COURSE_MAP_STANDARD.md` and `apps/CLUB_BUILD_PLAYBOOK.md`. Optional `mapbox-basemap.js` holds the public Mapbox `pk.` token for flyover tooling only — not loaded for live play.

## Features

- Esri World Imagery live basemap
- Round / layout picker: 9-hole (Hill, Marsh, or Jungle) or 18-hole ordered pairs (all six)
- Hole-number colors by nine on the map markers and scorecard grid
- Wind chip (NWS Pontiac **KPTK**) with into/helping phrasing
- GPS front / middle / back, 100/150/200 yd rings, tap-to-measure
- Score entry (hole grid, totals) + **Save this score** share/download (OU-parity Files/Notes export)
- Competition opt-in (same QR) with kill switch — see below
- Hill + Marsh hole geometry from OpenStreetMap; Jungle Ariad GPS corridors (tees/greens/pins/fairways) with red outlines, tee-anchored flyovers

Breaks: USGS 3DEP slope PNGs for all three nines. Flyovers: Mapbox satellite MP4s + Piper Alba voice (Blue muxed into video). Plays-like: USGS elevations in `card.json` elevFt (tee + pin; Green tee uses elevFt.pin for the putting surface).

## Competition kill switch

File: `competition-config.js`

```js
var ENABLED = true; // set false and redeploy to disable
```

When `false`: Join/board UI hidden, `?compete=1` / `?board=1` no-op, `/api/compete/*` and `/ws/compete` 404.  
Optional Wrangler override: `[vars] COMPETITION_ENABLED = "false"`.  
**Default is `true`.**

## Mode-open analytics (Cloudflare)

Workers Analytics Engine dataset **`myloop_mode_opens`** (binding `ANALYTICS`).

Each course / compete open fires once per tab session via `mode-track.js` → `POST /api/track`.
The Collaborease hub also beacons hub CTA clicks (`source=hub`).

| blob | meaning |
|------|---------|
| blob1 | club (`copper-hills`) |
| blob2 | mode (`course` / `outing` / `compete`) |
| blob3 | source (`app` / `hub`) |
| blob4 | country (CF) |
| blob5 | detail (e.g. event code) |

Query (Account → Analytics & logs → Workers Analytics Engine, or SQL API):

```sql
SELECT
  blob2 AS mode,
  blob3 AS source,
  SUM(_sample_interval) AS opens
FROM myloop_mode_opens
WHERE timestamp >= NOW() - INTERVAL '7' DAY
GROUP BY mode, source
ORDER BY opens DESC
```

Built-in Worker **Metrics** still show raw request volume per worker if you only need a coarse course vs outing split.

## Deploy (Mac Mini)

```bash
cd ~/racing-agent/apps/copper-hills-course
git pull origin cursor/copper-hills-cf-analytics-44d0
npx wrangler deploy
```

Worker name: `copper-hills-course`. First deploy applies Competition Durable Object migration `v1`. Analytics Engine dataset is created on first write.

**Never** run `wrangler deploy` from `apps/` or the repo root.

## Demo hub (collaborease)

Static My Loop landing page (OU-style): `demos/my-loop-copperhills/` →
**https://collaborease.com/my-loop/copperhills/** after S3 sync. Deploy steps in
`demos/my-loop-copperhills/README.md` (not Wrangler).

## Local check

```bash
node --check app.js competition.js score.js worker.js
npx wrangler deploy --dry-run
```

## Regenerating Breaks / flyovers

Flyover stage uses Mapbox (`tools/flyover_stage.html`). Re-mux voice after every video re-render.

```bash
python3 tools/build_copper_hills_green_slopes.py
node tools/render_copper_hills_flyovers.mjs
python3 tools/add_copper_hills_flyover_voice.py
```
