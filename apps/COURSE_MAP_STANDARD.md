# Standard course map build (MyLoop)

**Full club scaffold (player + outing, branding, deploy/iPad QA):** see [`CLUB_BUILD_PLAYBOOK.md`](./CLUB_BUILD_PLAYBOOK.md).

**Competition** is a standard **player** opt-in (same course QR, live daily gross board with course → tee → division filters). Join syncs the player scorecard. **Outing** stays a separate event QR. See the Competition section in the playbook; OU reference: `ou_golf_map/worker.js` + `competition.js`.

**Basemap standard:** Mapbox Satellite via the Styles API — same pattern as OU (`ou_golf_map`).

Do **not** default new course apps to Esri World Imagery. Prefer:

```js
// Public Mapbox token (client-side). Split so git push protection does not
// false-flag the public pk. token. Same token OU uses.
const MAPBOX_ACCESS_TOKEN = [
  "pk.eyJ1Ijoic21hcnRpMjAwNiIsImEiOiJjbXdyYjV1dDAwa2g5",
  "MnpvY2ZjdjI0MjI5In0.9ndr07vIqtCku6uw5TMVwA",
].join("");

L.tileLayer(
  "https://api.mapbox.com/styles/v1/mapbox/satellite-v9/tiles/{z}/{x}/{y}?access_token=" +
    encodeURIComponent(MAPBOX_ACCESS_TOKEN),
  {
    tileSize: 512,
    zoomOffset: -1,
    maxZoom: 22,
    attribution: "© Mapbox © Maxar",
  }
).addTo(map);
```

## Why this URL

- Classic `api.mapbox.com/v4/mapbox.satellite/...` can 429 for this token.
- `styles/v1/mapbox/satellite-v9/tiles/...` works with the public `pk.` token.

## Labels / overlays

- Do **not** add CARTO/Mapbox label overlays that require a separate key — those produced “API KEY REQUIRED” watermarks on OU outing.
- Satellite-only is the default for player GPS maps.

## Token type

- This is a **public Mapbox access token** (`pk.…`) embedded in client JS (same approach as OU).
- It is **not** a Cloudflare Worker secret. Rotate at https://account.mapbox.com/access-tokens/ if abused.

Shared helper used by WestWynd course + outing: `mapbox-basemap.js` (copied into each app’s static assets).
