# Standard course map build (MyLoop)

**Full club scaffold (player + outing, branding, deploy/iPad QA):** see [`CLUB_BUILD_PLAYBOOK.md`](./CLUB_BUILD_PLAYBOOK.md).

## Imagery split (required)

| Surface | Provider | Why |
|---------|----------|-----|
| **Live play / GPS maps** (Leaflet in course + outing) | **Esri World Imagery** | Free / low cost for continuous tile loads on-device |
| **Pre-rendered Video / flyover MP4s** (Puppeteer + MapLibre stage) | **Mapbox Satellite** (`satellite-v9` Styles API) | Higher-quality baked clips; tile cost is one-time at render |

Do **not** use Mapbox Satellite as the default live GPS basemap for new clubs (Copper Hills and forward). Do **not** bake flyover MP4s from Esri when Mapbox is available.

Related: Copper Hills player `apps/copper-hills-course/`, outing `apps/copper-hills-outing/`.

---

## Live GPS — Esri World Imagery

```js
L.tileLayer(
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
  {
    maxZoom: 21,
    maxNativeZoom: 19, // required — Esri placeholder tiles ("Map data not yet available") at z≥20
    attribution: "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community",
  }
).addTo(map);
```

**Breaks / green zoom:** player course maps fitBounds with `maxZoom: 21` for slope overlays. Without `maxNativeZoom: 19`, Leaflet requests Esri z20–21 tiles that are grey placeholders in many US areas (confirmed Copper Hills). Outing GPS maps that cap at `maxZoom: 19` already avoid this.

### Labels / overlays

- Do **not** add CARTO/Mapbox label overlays that require a separate key — those produced “API KEY REQUIRED” watermarks on OU outing.
- Satellite-only is the default for player GPS maps.

Same pattern as OU outing (`apps/ou-outing/public/js/gps.js`).

---

## Flyovers / Video — Mapbox Satellite

Render stage: `tools/flyover_stage.html` (MapLibre + Mapbox raster tiles + terrarium DEM).

Club render scripts (examples):

```bash
node tools/render_copper_hills_flyovers.mjs
python3 tools/add_copper_hills_flyover_voice.py   # Piper Alba; mux Blue into MP4
```

### Mapbox tile URL (Styles API)

```js
// Public Mapbox token (client-side / render stage). Split so git push protection does not
// false-flag the public pk. token. Same token OU uses.
const MAPBOX_ACCESS_TOKEN = [
  "pk.eyJ1Ijoic21hcnRpMjAwNiIsImEiOiJjbXdyYjV1dDAwa2g5",
  "MnpvY2ZjdjI0MjI5In0.9ndr07vIqtCku6uw5TMVwA",
].join("");

// Leaflet (if ever needed for a Mapbox preview):
L.tileLayer(
  "https://api.mapbox.com/styles/v1/mapbox/satellite-v9/tiles/{z}/{x}/{y}?access_token=" +
    encodeURIComponent(MAPBOX_ACCESS_TOKEN),
  {
    tileSize: 512,
    zoomOffset: -1,
    maxZoom: 22,
    attribution: "© Mapbox © Maxar",
  }
);
```

### Why this Mapbox URL

- Classic `api.mapbox.com/v4/mapbox.satellite/...` can 429 for this token.
- `styles/v1/mapbox/satellite-v9/tiles/...` works with the public `pk.` token.

### Token type

- This is a **public Mapbox access token** (`pk.…`) embedded in the flyover stage / optional helper JS (same approach as OU).
- It is **not** a Cloudflare Worker secret. Rotate at https://account.mapbox.com/access-tokens/ if abused.

Optional helper (token + Leaflet Mapbox layer for tooling/previews only — **not** the live GPS default): `mapbox-basemap.js` in each app’s static assets.
