# WestWynd Course App (`apps/westwynd-course`)

Player GPS map + scorecard for **WestWynd Golf Course**, 4161 N. Adams Rd., Oakland Township (Rochester), MI 48306 · 248-608-7820 · [westwyndgolf.com](https://www.westwyndgolf.com/).

Sister course to private **The Wyndgate** (not included on this map).

**Brand:** Red-square / single white-W club mark (`#A11009`) — same identity as outing mode. Canonical icons live under `/brand/v17/` (path change, not query-string — iPad Safari ignores `?v=` on favicons). Apple default paths (`/favicon.ico`, `/apple-touch-icon*.png`) are also real red PNGs so SPA fallback cannot serve HTML for those URLs.

## Deploy (Mac Mini) — MUST be this folder

```bash
cd ~/racing-agent/apps/westwynd-course   # must contain wrangler.toml named westwynd-course
git pull origin cursor/westwynd-course-outing-44d0
npx wrangler deploy
```

Do **not** run `npx wrangler deploy` from `apps/` or the repo root (that prompts for a new Worker name like `apps`).

### After deploy — iPad Safari still showing green WW?

Live bytes are already red; sticky Safari/home-screen cache is the usual culprit:

1. Open a **Private** tab to `https://westwynd-course.smarti2006.workers.dev/?nocache=17` — if the tab icon is red there, the server is correct.
2. Settings → Apps → Safari → **Clear History and Website Data** (clears all Safari sites), OR Advanced → Website Data → remove `workers.dev`.
3. Delete any home-screen shortcut, then Add to Home Screen again.
4. Fully swipe-away Safari and reopen.

## Features

- Leaflet + **Mapbox Satellite** (standard course basemap — see `apps/COURSE_MAP_STANDARD.md`; no CARTO label overlays)
- OSM fairways, greens, tees, cart paths, and hole lines
- Live GPS front / middle / back green yardages with 100 / 150 / 200 yd rings
- Live **wind chip** from NWS station KPTK (Pontiac), with hole-relative into/helping phrasing
- **Breaks** overlay from USGS 3DEP lidar (`green_slopes.json` / `green_grids.json` + slope PNGs) with drag-ball putt read
- Map fly-over animation plus **Video** hole flyovers (`flyover-westwynd-N.mp4`) with Scottish Alba voiceover (`voice-westwynd-N-<tee>.m4a`)
- Tap-to-measure, Save score (localStorage) with spoken score entry
- Tees: Blue (6,753), White (6,247), Green (5,687), Black (4,799 hole sum)

## Course facts

| | |
|---|---|
| Holes | 18 |
| Par | 71 (Out 36 / In 35) |
| Blue | 6,753 yd · rating/slope prefer tee tables (~75.1/147) |
| Gold tips | 7,032 yd total only (not selectable — no hole-by-hole card published) |
| Architect | Craig Schreiner (2002) |
| Turf | Bent grass greens & fairways |
| Amenities | WestWynd Grille, banquets/patio, public play + Wyndgate member access |

## Data sources & limitations

- **Geometry:** OpenStreetMap way [`294106839`](https://www.openstreetmap.org/way/294106839) and `golf=*` features inside the boundary (ODbL).
- **Scorecard:** Club scorecard image / GolfPass #7893 / zommagolf for Blue & White; GolfPass for Green & Black hole yards.
- **Greens 15 & 18:** OSM has no green polygons — approximate circles synthesized from pin locations (flagged `synthetic: true` in `greens.geojson`).
- **Gold tee:** Championship tip total only; excluded from the tee picker until a hole-by-hole card exists.
- **Plays-like elevation:** Not surveyed yet (flat card yards).
- **Green breaks:** USGS 3DEP 1 m elevation (2016 Oakland County lidar). Rebuild with `python3 tools/build_westwynd_green_slopes.py`.
- **Flyover videos:** Esri imagery camera path via Puppeteer (render), then Blue-tee Alba narration muxed into each MP4 so Video controls always have audio. Rebuild video with `node tools/render_westwynd_flyovers.mjs`; rebuild voice with `python3 tools/add_westwynd_flyover_voice.py` (re-mux after voice).
- **Flyover voice:** Piper Alba (en_GB, University of Edinburgh, CC BY 4.0). Files: `voice-westwynd-<hole>-<tee>.m4a`. Blue plays from the MP4 track; White/Green/Black use the separate `<audio id="hole-voice">` clip.
- **Imagery:** Mapbox Satellite (`satellite-v9` styles tiles + public `pk.` token in `mapbox-basemap.js`).

## Local

```bash
cd apps/westwynd-course
python3 -m http.server 8095
# open http://127.0.0.1:8095
```

GPS needs HTTPS or localhost.

## Deploy (Cloudflare Worker assets)

```bash
cd apps/westwynd-course
npx wrangler deploy
```

Creates/updates Worker `westwynd-course`. Use a **new** Worker — do not upload into OU, Wyndgate, or Indianwood projects.

### Mac Mini redeploy

```bash
cd ~/racing-agent   # or your clone path
git fetch origin cursor/westwynd-course-outing-44d0
git checkout cursor/westwynd-course-outing-44d0
git pull origin cursor/westwynd-course-outing-44d0
cd apps/westwynd-course
npx wrangler deploy
```

Outing Worker (if that app is also live):

```bash
cd apps/westwynd-outing
npx wrangler deploy
```
