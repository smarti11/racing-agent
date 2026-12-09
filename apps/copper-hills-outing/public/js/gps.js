// Copper Hills Golf Course GPS & Leaflet map controller
(function (global) {
  "use strict";

  const M_TO_YD = 1.0936133;
  const YARD_RINGS = [
    { yards: 100, color: "#ef4444" },
    { yards: 150, color: "#f8fafc" },
    { yards: 200, color: "#3b82f6" }
  ];

  // Event courseId may be a nine or an ordered 18 pair. GeoJSON is keyed by nine.
  const LAYOUTS = {
    hill: { holes: 9, front: "hill", back: null },
    marsh: { holes: 9, front: "marsh", back: null },
    jungle: { holes: 9, front: "jungle", back: null },
    hillmarsh: { holes: 18, front: "hill", back: "marsh" },
    marshhill: { holes: 18, front: "marsh", back: "hill" },
    hilljungle: { holes: 18, front: "hill", back: "jungle" },
    junglehill: { holes: 18, front: "jungle", back: "hill" },
    marshjungle: { holes: 18, front: "marsh", back: "jungle" },
    junglemarsh: { holes: 18, front: "jungle", back: "marsh" }
  };
  const NINE_COLORS = { hill: "#2F6FED", marsh: "#F5F7FA", jungle: "#E53935" };
  const CLUB_CENTER = { lat: 42.82042, lon: -83.18793 };

  function layoutMeta(id) {
    return LAYOUTS[id] || LAYOUTS.hillmarsh;
  }

  function resolveLayoutHole(layoutId, holeNum) {
    const meta = layoutMeta(layoutId);
    const hole = Number(holeNum) || 1;
    if (meta.holes === 9 || hole <= 9) {
      return { layoutId, hole, nine: meta.front, nineHole: hole, color: NINE_COLORS[meta.front] };
    }
    return {
      layoutId,
      hole,
      nine: meta.back,
      nineHole: hole - 9,
      color: NINE_COLORS[meta.back]
    };
  }

  let dataPromise = null;
  let courseData = null;

  function metersBetween(lat1, lon1, lat2, lon2) {
    const R = 6371000;
    const toRad = (d) => (d * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  function yardsBetween(lat1, lon1, lat2, lon2) {
    return metersBetween(lat1, lon1, lat2, lon2) * M_TO_YD;
  }

  function toLocalMeters(lat, lon, originLat) {
    const latM = 111320;
    const lonM = 111320 * Math.cos((originLat * Math.PI) / 180);
    return { x: lon * lonM, y: lat * latM };
  }

  function greenEdges(userLat, userLon, pinLat, pinLon, ring) {
    if (!ring || ring.length < 4) return null;
    const P = toLocalMeters(userLat, userLon, userLat);
    const C = toLocalMeters(pinLat, pinLon, userLat);
    const dx = C.x - P.x;
    const dy = C.y - P.y;
    const length = Math.hypot(dx, dy);
    if (length < 1) return null;
    const hits = [];
    for (let i = 0; i < ring.length - 1; i++) {
      const A = toLocalMeters(ring[i][0], ring[i][1], userLat);
      const B = toLocalMeters(ring[i + 1][0], ring[i + 1][1], userLat);
      const ex = B.x - A.x;
      const ey = B.y - A.y;
      const den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-6) continue;
      const ax = A.x - P.x;
      const ay = A.y - P.y;
      const t = (ax * ey - ay * ex) / den;
      const u = (ax * dy - ay * dx) / den;
      if (t > 0.001 && u >= -0.0001 && u <= 1.0001) hits.push(t);
    }
    if (hits.length < 2) return null;
    return {
      front: Math.round(Math.min(...hits) * length * M_TO_YD),
      back: Math.round(Math.max(...hits) * length * M_TO_YD)
    };
  }

  function bearingDeg(aLat, aLon, bLat, bLon) {
    const p1 = (aLat * Math.PI) / 180;
    const p2 = (bLat * Math.PI) / 180;
    const dL = ((bLon - aLon) * Math.PI) / 180;
    const y = Math.sin(dL) * Math.cos(p2);
    const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dL);
    return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  }

  function moveByYards(lat, lon, bearing, yards) {
    const R = 6371000;
    const dist = yards / M_TO_YD;
    const br = (bearing * Math.PI) / 180;
    const lat1 = (lat * Math.PI) / 180;
    const lon1 = (lon * Math.PI) / 180;
    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(dist / R) + Math.cos(lat1) * Math.sin(dist / R) * Math.cos(br)
    );
    const lon2 =
      lon1 +
      Math.atan2(
        Math.sin(br) * Math.sin(dist / R) * Math.cos(lat1),
        Math.cos(dist / R) - Math.sin(lat1) * Math.sin(lat2)
      );
    return [(lat2 * 180) / Math.PI, (((lon2 * 180) / Math.PI + 540) % 360) - 180];
  }

  function pointToLineYards(lat, lon, coordsLatLon) {
    const latYd = 111320 * M_TO_YD;
    const lonYd = latYd * Math.cos((lat * Math.PI) / 180);
    const px = lon * lonYd;
    const py = lat * latYd;
    let best = Infinity;
    for (let i = 0; i < coordsLatLon.length - 1; i++) {
      const ax = coordsLatLon[i][1] * lonYd;
      const ay = coordsLatLon[i][0] * latYd;
      const bx = coordsLatLon[i + 1][1] * lonYd;
      const by = coordsLatLon[i + 1][0] * latYd;
      const dx = bx - ax;
      const dy = by - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d < best) best = d;
    }
    return best;
  }

  async function loadCourseData() {
    if (courseData) return courseData;
    if (!dataPromise) {
      dataPromise = Promise.all([
        fetch("/data/card.json").then((r) => r.json()),
        fetch("/data/holes.geojson").then((r) => r.json()),
        fetch("/data/greens.geojson").then((r) => r.json()),
        fetch("/data/fairways.geojson").then((r) => r.json()),
        fetch("/data/pins.geojson").then((r) => r.json()),
        fetch("/data/tees.geojson").then((r) => r.json())
      ]).then(([card, holes, greens, fairways, pins, tees]) => {
        const targets = {};
        const holeFeatures = {};

        // Copper Hills tees are Points with course/hole/tee props; WestWynd uses polygons.
        const teeCenters = (tees.features || [])
          .map((feat) => {
            const geom = feat.geometry;
            const props = feat.properties || {};
            if (!geom) return null;
            if (geom.type === "Point") {
              const coords = geom.coordinates || [];
              if (coords.length < 2) return null;
              return {
                lat: coords[1],
                lon: coords[0],
                course: props.course,
                hole: props.hole,
                tee: props.tee
              };
            }
            const c = geom.coordinates?.[0];
            if (!c || c.length < 4) return null;
            const n = c.length - 1;
            let lat = 0;
            let lon = 0;
            for (let i = 0; i < n; i++) {
              lat += c[i][1];
              lon += c[i][0];
            }
            return { lat: lat / n, lon: lon / n, course: props.course, hole: props.hole, tee: props.tee };
          })
          .filter(Boolean);

        for (const f of holes.features || []) {
          const p = f.properties || {};
          const coords = f.geometry?.coordinates || [];
          if (!p.course || !p.hole || coords.length < 2) continue;
          if (!targets[p.course]) targets[p.course] = {};
          if (!holeFeatures[p.course]) holeFeatures[p.course] = {};
          const start = coords[0];
          const end = coords[coords.length - 1];
          const latLonCoords = coords.map((c) => [c[1], c[0]]);

          targets[p.course][p.hole] = {
            course: p.course,
            hole: p.hole,
            lat: end[1],
            lon: end[0],
            teeLat: start[1],
            teeLon: start[0],
            coords: latLonCoords,
            ring: null,
            teeBoxes: {}
          };
          holeFeatures[p.course][p.hole] = f;
        }

        // Match each green polygon ring to nearest hole green endpoint
        const rings = (greens.features || [])
          .map((feat) => {
            const c = feat.geometry?.coordinates?.[0];
            if (!c || c.length < 4) return null;
            const ring = c.map((pt) => [pt[1], pt[0]]);
            const n = ring.length - 1;
            let lat = 0;
            let lon = 0;
            for (let i = 0; i < n; i++) {
              lat += ring[i][0];
              lon += ring[i][1];
            }
            return { ring, lat: lat / n, lon: lon / n };
          })
          .filter(Boolean);

        for (const cid of Object.keys(targets)) {
          for (const hNum of Object.keys(targets[cid])) {
            const t = targets[cid][hNum];
            let best = null;
            let bestD = Infinity;
            for (const r of rings) {
              const d = metersBetween(t.lat, t.lon, r.lat, r.lon);
              if (d < bestD) {
                bestD = d;
                best = r;
              }
            }
            if (best && bestD < 80) {
              t.ring = best.ring;
              t.centerLat = best.lat;
              t.centerLon = best.lon;
            } else {
              t.centerLat = t.lat;
              t.centerLon = t.lon;
            }

            // Prefer tagged tee Points (course/hole/tee); else match polygons by card yardage.
            const holeCard = card.courses[cid]?.holes?.find((h) => h.hole === Number(hNum));
            const tagged = teeCenters.filter(
              (tc) => tc.course === cid && Number(tc.hole) === Number(hNum) && tc.tee
            );
            if (tagged.length) {
              for (const tc of tagged) {
                t.teeBoxes[tc.tee] = { lat: tc.lat, lon: tc.lon };
              }
            } else if (holeCard?.yards) {
              const corridorTees = teeCenters.filter((tc) => {
                const dLine = pointToLineYards(tc.lat, tc.lon, t.coords);
                const dBack = yardsBetween(tc.lat, tc.lon, t.teeLat, t.teeLon);
                return dLine <= 45 && dBack <= 185;
              });
              for (const [teeId, cardYd] of Object.entries(holeCard.yards)) {
                let bestTee = null;
                let bestErr = Infinity;
                for (const tc of corridorTees) {
                  const dGreen = yardsBetween(tc.lat, tc.lon, t.centerLat, t.centerLon);
                  const err = Math.abs(dGreen - cardYd);
                  if (err < bestErr) {
                    bestErr = err;
                    bestTee = tc;
                  }
                }
                if (bestTee && bestErr <= 40) {
                  t.teeBoxes[teeId] = bestTee;
                }
              }
            }
          }
        }

        courseData = { card, holes, greens, fairways, pins, tees, targets, holeFeatures };
        return courseData;
      });
    }
    return dataPromise;
  }

  class OutingMapController {
    constructor(containerId, onYardageChange) {
      this.containerId = containerId;
      this.onYardageChange = onYardageChange;
      this.map = null;
      this.activeCourse = "hillmarsh";
      this.activeTee = "copper";
      this.activeNine = "hill";
      this.activeNineHole = 1;
      this.activeHole = 1;
      this.holeLayer = null;
      this.ringLayers = [];
      this.baseLayersAdded = false;
      this.playerMarker = null;
      this.targetMarker = null;
      this.shotLine = null;
      this.livePos = null;
      this.customTapPos = null;
      this.gpsMode = "auto"; // auto | live | preview
      this.watchId = null;
      this.onCourse = false;
    }

    async init(courseId, teeId, holeNum) {
      this.activeCourse = courseId || "hillmarsh";
      this.activeTee = teeId || "copper";
      this.activeHole = holeNum || 1;
      const data = await loadCourseData();
      const el = document.getElementById(this.containerId);
      if (!el || typeof L === "undefined") return;

      if (!this.map) {
        this.map = L.map(el, {
          center: [CLUB_CENTER.lat, CLUB_CENTER.lon],
          zoom: 15,
          zoomControl: true,
          attributionControl: false,
          maxZoom: 19,
          minZoom: 14
        });

        // Standard course basemap: Mapbox Satellite (apps/COURSE_MAP_STANDARD.md).
        if (window.MyLoopMapbox && typeof window.MyLoopMapbox.satelliteLayer === "function") {
          window.MyLoopMapbox.satelliteLayer(L, { maxZoom: 22 }).addTo(this.map);
        } else {
          L.tileLayer(
            "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
            { maxZoom: 19, maxNativeZoom: 19 }
          ).addTo(this.map);
        }

        // Subtle course geometry
        L.geoJSON(data.fairways, {
          style: { color: "#4ade80", weight: 1, opacity: 0.25, fillColor: "#22c55e", fillOpacity: 0.08 },
          interactive: false
        }).addTo(this.map);

        L.geoJSON(data.greens, {
          style: { color: "#e0bc4a", weight: 1.5, opacity: 0.75, fillColor: "#4ade80", fillOpacity: 0.16 },
          interactive: false
        }).addTo(this.map);

        // Copper Hills tees are OSM/Rabbit Points (WestWynd uses polygons). Never fall
        // through to Leaflet's default blue pin — that clutters the whole card.
        L.geoJSON(data.tees, {
          style: { color: "#e0bc4a", weight: 1, opacity: 0.55, fillColor: "#e0bc4a", fillOpacity: 0.14 },
          interactive: false,
          pointToLayer(_feature, latlng) {
            return L.circleMarker(latlng, {
              radius: 4,
              color: "#e0bc4a",
              weight: 1,
              fillColor: "#c7a85a",
              fillOpacity: 0.55,
              opacity: 0.9,
              interactive: false
            });
          }
        }).addTo(this.map);

        this.map.on("click", (e) => {
          this.customTapPos = { lat: e.latlng.lat, lon: e.latlng.lng };
          this.gpsMode = "tap";
          this.updateYardages();
        });
      }

      this.setHole(this.activeCourse, this.activeTee, this.activeHole);
    }

    startLiveGps() {
      if (!navigator.geolocation) return false;
      if (this.watchId != null) return true;
      this.watchId = navigator.geolocation.watchPosition(
        (pos) => {
          this.livePos = {
            lat: pos.coords.latitude,
            lon: pos.coords.longitude,
            accuracy: Math.round(pos.coords.accuracy || 0)
          };
          // Check if within ~2.5 km of Copper Hills Golf Course
          const distToClub = metersBetween(this.livePos.lat, this.livePos.lon, CLUB_CENTER.lat, CLUB_CENTER.lon);
          this.onCourse = distToClub < 3500;
          if (this.onCourse && this.gpsMode !== "tap") {
            this.gpsMode = "live";
          }
          this.updateYardages();
        },
        () => {
          // Silently stay on preview/card yardage if GPS denied
          this.updateYardages();
        },
        { enableHighAccuracy: true, maximumAge: 4000, timeout: 12000 }
      );
      return true;
    }

    resetToGps() {
      this.customTapPos = null;
      this.gpsMode = this.onCourse ? "live" : "auto";
      this.startLiveGps();
      this.updateYardages();
    }

    invalidateSize() {
      if (this.map) {
        setTimeout(() => this.map && this.map.invalidateSize(), 60);
      }
    }

    destroy() {
      if (this.watchId != null && navigator.geolocation) {
        try {
          navigator.geolocation.clearWatch(this.watchId);
        } catch {}
        this.watchId = null;
      }
      if (this.map) {
        try {
          this.map.remove();
        } catch {}
        this.map = null;
      }
    }

    setHole(courseId, teeId, holeNum) {
      this.activeCourse = courseId || this.activeCourse;
      this.activeTee = teeId || this.activeTee;
      this.activeHole = Number(holeNum) || 1;
      this.customTapPos = null;
      if (this.gpsMode === "tap") this.gpsMode = this.onCourse ? "live" : "auto";

      if (!courseData || !this.map) return;
      const resolved = resolveLayoutHole(this.activeCourse, this.activeHole);
      this.activeNine = resolved.nine;
      this.activeNineHole = resolved.nineHole;
      const target = courseData.targets[resolved.nine]?.[resolved.nineHole];

      // Clear previous overlays
      if (this.holeLayer) this.map.removeLayer(this.holeLayer);
      this.ringLayers.forEach((l) => this.map.removeLayer(l));
      this.ringLayers = [];

      if (!target) {
        // Unmapped hole: card-only yardage
        this.updateYardages();
        return;
      }

      const stroke = resolved.color || "#e0bc4a";
      this.holeLayer = L.polyline(target.coords, {
        color: stroke,
        weight: 2.5,
        opacity: 0.9,
        dashArray: "6 6",
        interactive: false
      }).addTo(this.map);

      const pinMarker = L.circleMarker([target.centerLat, target.centerLon], {
        radius: 5,
        color: "#0c0c0c",
        weight: 2,
        fillColor: stroke,
        fillOpacity: 1,
        interactive: false
      }).addTo(this.map);
      this.ringLayers.push(pinMarker);

      // 100 / 150 / 200 yd curves from green toward tee
      const br = bearingDeg(target.centerLat, target.centerLon, target.teeLat, target.teeLon);
      const holeLenYd = yardsBetween(target.centerLat, target.centerLon, target.teeLat, target.teeLon);
      for (const ring of YARD_RINGS) {
        if (ring.yards > holeLenYd - 25) continue;
        const pts = [];
        for (let turn = -48; turn <= 48; turn += 4) {
          pts.push(moveByYards(target.centerLat, target.centerLon, br + turn, ring.yards));
        }
        const curve = L.polyline(pts, {
          color: ring.color,
          weight: 1.5,
          opacity: 0.85,
          interactive: false
        }).addTo(this.map);
        const lblPt = moveByYards(target.centerLat, target.centerLon, br - 42, ring.yards);
        const lbl = L.marker(lblPt, {
          interactive: false,
          icon: L.divIcon({
            className: "map-ring-label",
            html: `<span style="border-color:${ring.color}">${ring.yards}</span>`,
            iconSize: [32, 16],
            iconAnchor: [16, 8]
          })
        }).addTo(this.map);
        this.ringLayers.push(curve, lbl);
      }

      const bounds = L.latLngBounds(target.coords);
      this.map.fitBounds(bounds, { padding: [26, 26], maxZoom: 18 });
      this.updateYardages();
    }

    updateYardages() {
      if (!courseData) return;
      const resolved = resolveLayoutHole(this.activeCourse, this.activeHole);
      const target = courseData.targets[resolved.nine]?.[resolved.nineHole];
      const holeCard = courseData.card.courses[resolved.nine]?.holes?.find(
        (h) => h.hole === resolved.nineHole
      );
      if (!holeCard) return;

      let refPos = null;
      let source = "preview";
      if (this.gpsMode === "tap" && this.customTapPos) {
        refPos = this.customTapPos;
        source = "tap";
      } else if (this.onCourse && this.livePos) {
        refPos = this.livePos;
        source = "live";
      } else if (target) {
        // Off-course preview: start on the event's active tee box
        const matchedTee = target.teeBoxes?.[this.activeTee];
        refPos = matchedTee
          ? { lat: matchedTee.lat, lon: matchedTee.lon }
          : { lat: target.teeLat, lon: target.teeLon };
        source = "preview";
      } else {
        const cardYards = holeCard.yards?.[this.activeTee] || holeCard.yards?.copper || null;
        if (this.onYardageChange) {
          this.onYardageChange({
            hole: this.activeHole,
            par: holeCard.par,
            hcpMen: holeCard.hcpMen,
            hcpWomen: holeCard.hcpWomen,
            cardYards,
            front: cardYards,
            mid: cardYards,
            back: cardYards,
            playsLike: cardYards,
            elevDeltaYd: 0,
            source: "card",
            accuracy: null,
            nine: resolved.nine,
            mapped: false
          });
        }
        return;
      }

      const mid = Math.round(yardsBetween(refPos.lat, refPos.lon, target.centerLat, target.centerLon));
      const edges = greenEdges(refPos.lat, refPos.lon, target.centerLat, target.centerLon, target.ring);
      const front = edges ? edges.front : Math.max(1, mid - 13);
      const back = edges ? edges.back : mid + 14;

      const teeElev = holeCard.elevFt?.[this.activeTee];
      const greenElev = holeCard.elevFt?.green;
      const elevDeltaYd =
        teeElev != null && greenElev != null ? Math.round((greenElev - teeElev) / 3) : 0;
      const playsLike = mid + elevDeltaYd;
      const cardYards = holeCard.yards?.[this.activeTee] || holeCard.yards?.copper || mid;

      // Update player / tap dot & shot line on map
      if (this.map) {
        if (this.playerMarker) this.map.removeLayer(this.playerMarker);
        if (this.shotLine) this.map.removeLayer(this.shotLine);

        this.shotLine = L.polyline(
          [
            [refPos.lat, refPos.lon],
            [target.centerLat, target.centerLon]
          ],
          {
            color: source === "live" ? "#38bdf8" : "#f59e0b",
            weight: 2,
            opacity: 0.9,
            interactive: false
          }
        ).addTo(this.map);

        this.playerMarker = L.circleMarker([refPos.lat, refPos.lon], {
          radius: 7,
          color: "#ffffff",
          weight: 2.5,
          fillColor: source === "live" ? "#0ea5e9" : "#f59e0b",
          fillOpacity: 1,
          interactive: false
        }).addTo(this.map);
      }

      if (this.onYardageChange) {
        this.onYardageChange({
          hole: this.activeHole,
          par: holeCard.par,
          hcpMen: holeCard.hcpMen,
          hcpWomen: holeCard.hcpWomen,
          cardYards,
          front,
          mid,
          back,
          playsLike,
          elevDeltaYd,
          source,
          accuracy: this.livePos?.accuracy || null,
          nine: resolved.nine,
          mapped: true
        });
      }
    }
  }

  global.OUGps = { OutingMapController, loadCourseData };
})(typeof window !== "undefined" ? window : globalThis);
