# OU Golf Outing — Real-Time Prototype (`apps/ou-outing`)

Real multi-phone outing web app built on **Oakland University Golf & Learning Center** (**R&S Sharf** and **Katke-Cousins**) using Cloudflare Workers, SQLite-backed Durable Objects, WebSockets, and real OU course GeoJSON / scorecard data.

> **Field Guide (3-in-1 PDF):** See [`docs/MyLoop-OU-Outing-Guide.pdf`](docs/MyLoop-OU-Outing-Guide.pdf) (source: [`docs/guide.html`](docs/guide.html)) for the printable **Player Guide**, **Club & Day-Of Staff Guide**, and **MyLoop Owner Admin Guide**.

## Key Capabilities

- **Zero-account player join:** Scan a QR code or enter an event code → pick your group → live in seconds. No sign-up or personal data collected. Public event browsing and self-service event creation are disabled.
- **Real OU GPS & Map:** Interactive Esri World Imagery + CARTO labels map per hole, 100/150/200 yd rings, live Front/Middle/Back green distances computed from OU green polygons, USGS elevation plays-like yardage, and tap-to-measure.
- **Server-enforced One-Scorekeeper-Per-Group lock:** First phone to claim a group scores; teammates view live over WebSockets; Pass Scorekeeper & emergency Take Over supported.
- **Offline-resilient scoring queue:** Service Worker caches the app shell & OU course data; score taps taken in cellular dead zones queue locally and auto-sync with idempotent mutation IDs when signal returns.
- **5 Outing Formats:** 4-Person Scramble, Best Ball (Gross), Best Ball (Net with OU hole handicaps), Individual Stroke Play, and Modified Stableford — all dynamically computed with USGA scorecard playoff tiebreakers.
- **Hole Sponsors, Contests & Browse-Only Auction:** Stored per event in SQLite; sponsor branding and auction items are managed exclusively by the MyLoop Owner, while Day-Of Staff can update contest leaders.
- **Clubhouse TV Mode (`/?event=CODE&tv=1`):** Widescreen live broadcast leaderboard, rotating hole sponsor spotlight, contest leaders, and join QR.
- **Role-Scoped Admin & Active Date Windows:** Strict separation between **MyLoop Owner** (`MYLOOP_OWNER_KEY`) and **Day-Of Staff** (optional per-event PIN), plus `validFrom` / `expiresAt` outing windows that automatically lock scoring and staff edits once an event expires.

## Admin Lockdown & Access Control

Public `GET/POST /api/events` endpoints are disabled (`403`), and the player lobby only accepts a direct outing code or QR link.

1. **Configure the Owner Secret (required before deploy):**
   ```bash
   cd apps/ou-outing
   npx wrangler secret put MYLOOP_OWNER_KEY
   ```
   For local development (`npm run dev`), place `MYLOOP_OWNER_KEY=<your-local-secret>` in `apps/ou-outing/.dev.vars` (gitignored). All Owner endpoints fail closed (`503`) if `MYLOOP_OWNER_KEY` is not configured.
2. **MyLoop Owner Console (`/?owner=1`):**
   Hidden console unlocked with `MYLOOP_OWNER_KEY`. Provision new outings (with optional Day-Of Staff PIN and active date window), view all provisioned events, open Manage/TV/Player views, or delete events.
3. **Event Admin (`/?event=CODE&admin=1`):**
   - **Unlocked with Owner Key:** Full access to all 6 tabs — Day-Of Status, Groups & CSV Roster Import, Sponsors & Contests editor, Auction, Event & License (rename, format, Staff PIN, `validFrom`/`expiresAt`), Scorekeepers, QR Codes, and Overrides & Audit.
   - **Unlocked with Day-Of Staff PIN:** Scoped strictly to day-of operations — Day-Of Status (`live`/`locked`/club note), Scorekeepers, QR Codes, **Contest Leaders** only (`PUT /admin/contests/:hole` — cannot edit sponsor names/URLs/logos), and Overrides & Audit. Staff cannot create/import/delete groups, edit sponsors, rename events, or extend dates.
4. **Active Date Windows (`validFrom` / `expiresAt`):**
   Each outing has an optional `validFrom` and `expiresAt` (`YYYY-MM-DD`, Detroit time). Once `expiresAt` passes, player score submissions return `403 EVENT_EXPIRED` and Day-Of Staff edits are blocked; only the MyLoop Owner can extend `expiresAt`.

## Local Development & Tests

```bash
cd apps/ou-outing
npm install
npm test        # Unit tests for scoring engine & QR encoder
npm run dev     # Starts local Cloudflare Worker + SQLite Durable Objects at http://127.0.0.1:8787
```

## Mode-open analytics (Workers Analytics Engine)

`wrangler.toml` binds Analytics Engine as `ANALYTICS` → dataset
`myloop_mode_opens` (shared with the OU course worker `tiny-thunder-291b` and
Copper Hills). Club blob / index is **`ou`**. Cloudflare auto-creates the
dataset on the first successful `writeDataPoint` — do **not** use Create Dataset
in the dashboard.

`public/js/mode-track.js` → `POST /api/track` once per tab session
(`mode=outing`, detail=event code). Returns `{ ok: true, tracked: true }` when
`env.ANALYTICS` can write; otherwise `{ ok: true, tracked: false }` (graceful
no-op).

```bash
curl -sS -X POST https://ou-outing.smarti2006.workers.dev/api/track \
  -H 'content-type: application/json' \
  -d '{"mode":"outing","source":"manual","detail":"GGGC"}'
# expect {"ok":true,"tracked":true,"club":"ou","mode":"outing"}
```

If `wrangler deploy` fails with **error 10089**, enable the Analytics Engine
product in the Cloudflare dashboard, then redeploy.

## Deploy to Cloudflare (Single Command, Free-Tier Ready)

SQLite-backed Durable Objects (`new_sqlite_classes`) are included on the Cloudflare Workers Free Plan and provision automatically on deploy:

```bash
cd apps/ou-outing
npx wrangler secret put MYLOOP_OWNER_KEY
npx wrangler deploy
```

Also redeploy the course worker so both share `myloop_mode_opens`:

```bash
cd ~/racing-agent/ou_golf_map
npx wrangler deploy
```
