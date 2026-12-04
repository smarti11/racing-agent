# WestWynd Outing — Real-Time Prototype (`apps/westwynd-outing`)

Real multi-phone outing web app for **WestWynd Golf Course** (4161 N. Adams Rd., Oakland Township / Rochester, MI) using Cloudflare Workers, SQLite-backed Durable Objects, WebSockets, and WestWynd GeoJSON / scorecard data.

Adapted from the OU Outing prototype (`apps/ou-outing`) with the same architecture and admin lockdown model.

**Brand:** Red-square / single white-W club mark (`#A11009`) fully replaces the old green dual-WW mark. Canonical assets: `/icons/mark-red-w.svg`, `/favicon-32-red-w.png`, `/apple-touch-icon-red-w.png`, `/icon-192-red-w.png`, `/icon-512-red-w.png` (legacy `/icons/westwynd.svg` + old icon paths also overwritten to red so caches cannot resurrect green WW).

> **Field guide (HTML):** See [`docs/guide.html`](docs/guide.html) for player / staff / owner notes. Print to PDF from the browser if needed.

## Key Capabilities

- **Zero-account player join:** Scan a QR code or enter an event code → pick your group → live in seconds.
- **WestWynd GPS & Map:** Mapbox Satellite (standard course basemap; see `apps/COURSE_MAP_STANDARD.md`), 100/150/200 yd rings, Front/Middle/Back from green polygons, tap-to-measure.
- **Server-enforced One-Scorekeeper-Per-Group lock** with Pass Scorekeeper & Take Over.
- **Offline-resilient scoring queue** via Service Worker.
- **5 Outing Formats:** Scramble, Best Ball Gross/Net, Individual Stroke, Modified Stableford.
- **Hole Sponsors, Contests & Browse-Only Auction** (owner-controlled sponsors).
- **Clubhouse TV Mode** (`/?event=CODE&tv=1`).
- **MyLoop Owner Console** (`/?owner=1`) + Day-Of Staff PIN + `validFrom` / `expiresAt` windows.

Demo event code **`WWGC`** auto-seeds on first access (Staff PIN **`2026`** for local demos only — change before production).

## Admin Lockdown

1. Configure the Owner Secret before deploy:
   ```bash
   cd apps/westwynd-outing
   npx wrangler secret put MYLOOP_OWNER_KEY
   ```
   Local: put `MYLOOP_OWNER_KEY=<secret>` in `apps/westwynd-outing/.dev.vars` (gitignored).
2. Owner console: `/?owner=1`
3. Event admin: `/?event=CODE&admin=1` (Owner Key = full tabs; Staff PIN = day-of scoped)

## Local Development & Tests

```bash
cd apps/westwynd-outing
npm install
npm test
npm run dev   # http://127.0.0.1:8787
```

## Deploy

```bash
cd apps/westwynd-outing
npx wrangler secret put MYLOOP_OWNER_KEY
npx wrangler deploy
```

Worker name: `westwynd-outing` (separate from `ou-outing` / course Workers).

## Course data notes

- Geometry from OpenStreetMap (way 294106839 + golf features inside boundary).
- Scorecard: Blue/White from club card; Green/Black from GolfPass; Gold tips total-only (not selectable).
- OSM greens missing for holes 15 & 18 — approximate synthetics (see course app README).
