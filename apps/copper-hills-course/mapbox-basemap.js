/* Standard MyLoop course basemap: Mapbox Satellite (styles API).
   Public pk. token — same client-side pattern as MyLoop course maps. See apps/COURSE_MAP_STANDARD.md. */
(function (global) {
  const MAPBOX_ACCESS_TOKEN = [
    "pk.eyJ1Ijoic21hcnRpMjAwNiIsImEiOiJjbXdyYjV1dDAwa2g5",
    "MnpvY2ZjdjI0MjI5In0.9ndr07vIqtCku6uw5TMVwA",
  ].join("");

  if (MAPBOX_ACCESS_TOKEN.length !== 93 || MAPBOX_ACCESS_TOKEN.indexOf("pk.") !== 0) {
    console.warn(
      "MAPBOX_ACCESS_TOKEN join looks wrong (len=" + MAPBOX_ACCESS_TOKEN.length + ")"
    );
  }

  function mapboxSatelliteLayer(L, opts) {
    opts = opts || {};
    return L.tileLayer(
      "https://api.mapbox.com/styles/v1/mapbox/satellite-v9/tiles/{z}/{x}/{y}?access_token=" +
        encodeURIComponent(MAPBOX_ACCESS_TOKEN),
      {
        tileSize: 512,
        zoomOffset: -1,
        maxZoom: opts.maxZoom != null ? opts.maxZoom : 22,
        attribution: "© Mapbox © Maxar",
      }
    );
  }

  global.MyLoopMapbox = {
    ACCESS_TOKEN: MAPBOX_ACCESS_TOKEN,
    satelliteLayer: mapboxSatelliteLayer,
    attribution: "© Mapbox © Maxar",
  };
})(typeof window !== "undefined" ? window : globalThis);
