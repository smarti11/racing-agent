# OU Golf Outing — Real-Time Prototype (`apps/ou-outing`)

Real multi-phone outing web app built on **Oakland University Golf & Learning Center** (**R&S Sharf** and **Katke-Cousins**) using Cloudflare Workers, SQLite-backed Durable Objects, WebSockets, and real OU course GeoJSON / scorecard data.

## Key Capabilities

- **Zero-account player join:** Scan a QR code or enter an event code (demo: `GGGC`, Organizer PIN `2026`) → pick your group → live in seconds. No sign-up or personal data collected.
- **Real OU GPS & Map:** Interactive Esri World Imagery + CARTO labels map per hole, 100/150/200 yd rings, live Front/Middle/Back green distances computed from OU green polygons, USGS elevation plays-like yardage, and tap-to-measure.
- **Server-enforced One-Scorekeeper-Per-Group lock:** First phone to claim a group scores; teammates view live over WebSockets; Pass Scorekeeper & emergency Take Over supported.
- **Offline-resilient scoring queue:** Service Worker caches the app shell & OU course data; score taps taken in cellular dead zones queue locally and auto-sync with idempotent mutation IDs when signal returns.
- **5 Outing Formats:** 4-Person Scramble, Best Ball (Gross), Best Ball (Net with OU hole handicaps), Individual Stroke Play, and Modified Stableford — all dynamically computed with USGA scorecard playoff tiebreakers.
- **Hole Sponsors, Contests & Browse-Only Auction:** Stored per event in SQLite and editable live by organizers (no third-party favicon scraping; auction explicitly browse-only).
- **Clubhouse TV Mode (`?event=GGGC&tv=1`):** Widescreen live broadcast leaderboard, rotating hole sponsor spotlight, contest leaders, and join QR.
- **Organizer Admin (`?event=GGGC&admin=1`):** Event lifecycle (`Setup → Live → Locked → Official`), CSV bulk roster import, printable cart QR placards, live sponsor/contest editor, post-lock audited score overrides, immutable audit log, and official CSV export.

## Local Development & Tests

```bash
cd apps/ou-outing
npm install
npm test        # Unit tests for scoring engine & QR encoder
npm run dev     # Starts local Cloudflare Worker + SQLite Durable Objects at http://127.0.0.1:8787
```

## Deploy to Cloudflare (Single Command, Free-Tier Ready)

SQLite-backed Durable Objects (`new_sqlite_classes`) are included on the Cloudflare Workers Free Plan and provision automatically on deploy:

```bash
cd apps/ou-outing
npx wrangler deploy
```
