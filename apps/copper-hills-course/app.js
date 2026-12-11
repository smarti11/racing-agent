(() => {
  const mapEl = document.getElementById("map");
  const gpsStatus = document.getElementById("gps-status");
  const btnLocate = document.getElementById("btn-locate");
  function listEl(course) { return document.getElementById("list-active") || document.getElementById("list-" + course); }
  const togHoles = document.getElementById("tog-holes");
  const togPaths = document.getElementById("tog-paths");
  const togFairways = document.getElementById("tog-fairways");
  const btnFly = document.getElementById("btn-fly");
  const btnVideo = document.getElementById("btn-video");
  const videoModal = document.getElementById("video-modal");
  const videoTitle = document.getElementById("video-title");
  const videoClose = document.getElementById("video-close");
  const holeVideo = document.getElementById("hole-video");
  const btnReset = document.getElementById("btn-reset");
  const btnBreaks = document.getElementById("btn-breaks");
  const yardageHud = document.getElementById("yardage-hud");
  const yhHole = document.getElementById("yh-hole");
  const yhYards = document.getElementById("yh-yards");
  const yhFrontWrap = document.getElementById("yh-front-wrap");
  const yhBackWrap = document.getElementById("yh-back-wrap");
  const yhFront = document.getElementById("yh-front");
  const yhBack = document.getElementById("yh-back");
  const yhMeta = document.getElementById("yh-meta");
  const btnCenter = document.getElementById("btn-center");
  const scoreHint = document.getElementById("score-hint");
  const scoreEntry = document.getElementById("score-entry");
  const scoreKicker = document.getElementById("score-kicker");
  const scoreHole = document.getElementById("score-hole");
  const scoreNext = document.getElementById("score-next");
  const scoreCollapse = document.getElementById("score-collapse");
  const scoreMinus = document.getElementById("score-minus");
  const scorePlus = document.getElementById("score-plus");
  const scoreInput = document.getElementById("score-input");
  const scoreMic = document.getElementById("score-mic");
  const scoreHeard = document.getElementById("score-heard");
  const scorePlays = document.getElementById("score-plays");
  const scoreRoll = document.getElementById("score-roll");

  const teeSelect = document.getElementById("tee-select");
  const hcpSelect = document.getElementById("hcp-select");
  const brandSub = document.getElementById("brand-sub");
  const cardNote = document.getElementById("card-note");

  const SCORE_KEY = "copper-hills-scores-v1";
  const TEE_KEY = "copper-hills-tee-v1";
  const HCP_KEY = "copper-hills-hcp-v1";
  const COURSE_KEY = "copper-hills-layout-v2";
  const ROUND_KEY = "copper-hills-round-v2";
  const TEE_IDS = ["copper", "blue", "white", "green", "yellow"];
  const NINE_ORDER = ["hill", "marsh", "jungle"];
  const COURSE_ORDER = NINE_ORDER; // competition nine filters
  const COURSE_NAMES = { hill: "Hill", marsh: "Marsh", jungle: "Jungle" };
  // Hole-number colors: Jungle red, Hill blue, Marsh white
  const COURSE_COLORS = { jungle: "#E53935", hill: "#2F6FED", marsh: "#F5F7FA" };
  // Map corridor strokes (marsh white needs a visible edge on satellite)
  const COURSE_LINE_COLORS = { jungle: "#E53935", hill: "#2F6FED", marsh: "#E8ECF0" };
  const LAYOUTS = {
    hill: { id: "hill", label: "Hill", holes: 9, front: "hill", back: null },
    marsh: { id: "marsh", label: "Marsh", holes: 9, front: "marsh", back: null },
    jungle: { id: "jungle", label: "Jungle", holes: 9, front: "jungle", back: null },
    hillmarsh: { id: "hillmarsh", label: "Hill → Marsh", holes: 18, front: "hill", back: "marsh" },
    marshhill: { id: "marshhill", label: "Marsh → Hill", holes: 18, front: "marsh", back: "hill" },
    hilljungle: { id: "hilljungle", label: "Hill → Jungle", holes: 18, front: "hill", back: "jungle" },
    junglehill: { id: "junglehill", label: "Jungle → Hill", holes: 18, front: "jungle", back: "hill" },
    marshjungle: { id: "marshjungle", label: "Marsh → Jungle", holes: 18, front: "marsh", back: "jungle" },
    junglemarsh: { id: "junglemarsh", label: "Jungle → Marsh", holes: 18, front: "jungle", back: "marsh" },
  };
  const LAYOUT_IDS_9 = ["hill", "marsh", "jungle"];
  const LAYOUT_IDS_18 = ["hillmarsh", "marshhill", "hilljungle", "junglehill", "marshjungle", "junglemarsh"];
  let COURSE = loadCourse(); // active layout id
  let ROUND = loadRound();
  // Keep round mode aligned with stored layout
  if (LAYOUTS[COURSE] && String(LAYOUTS[COURSE].holes) !== ROUND) {
    ROUND = LAYOUTS[COURSE].holes === 18 ? "18" : "9";
  }
  let card = null;
  let teeId = loadTee();
  let hcpSet = loadHcp();

  const HOLE = "#3ecf7a";
  const PATH = "#f0c14b";
  const M_TO_YD = 1.0936132983377078;
  /** Same gate as copper-hills-outing / ou-outing GPS: beyond this, F/M/B uses tee preview. */
  const ON_COURSE_MAX_YD = 2500;
  const CLUB_CENTER_DEFAULT = { lat: 42.82042, lon: -83.18793 };
  let clubCenter = { lat: CLUB_CENTER_DEFAULT.lat, lon: CLUB_CENTER_DEFAULT.lon };

  const map = L.map(mapEl, {
    zoomControl: false,
    attributionControl: true,
    maxZoom: 21,
  }).setView([CLUB_CENTER_DEFAULT.lat, CLUB_CENTER_DEFAULT.lon], 15);

  L.control.zoom({ position: "bottomright" }).addTo(map);

  mapEl.addEventListener("pointerdown", () => {
    if (flying) flyPointer = true;
  });
  mapEl.addEventListener(
    "wheel",
    () => {
      if (flying) flyPointer = true;
    },
    { passive: true }
  );
  map.on("dragstart zoomstart", () => {
    if (!flying || !flyPointer) return;
    stopFlyover();
  });
  map.on("click", (e) => {
    if (!selectedHole || flying) return;
    const el = e.originalEvent && e.originalEvent.target;
    if (
      el &&
      el.closest &&
      el.closest(".leaflet-marker-icon, .leaflet-popup, .hole-label, .fly-btn, .leaflet-control")
    ) {
      return;
    }
    markTarget = e.latlng;
    updateYardageHud();
  });

  // Live GPS: Esri World Imagery (cost). Flyover MP4s use Mapbox — see apps/COURSE_MAP_STANDARD.md.
  // No CARTO/Mapbox label overlays — those caused API KEY watermarks on outing maps.
  // maxNativeZoom 19: Esri returns grey "Map data not yet available" placeholders at z≥20
  // for this area; Leaflet upscales z19 tiles so Breaks (fitBounds maxZoom 21) stays real imagery.
  L.tileLayer(
    "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    {
      maxZoom: 21,
      maxNativeZoom: 19,
      attribution:
        "Tiles © Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community",
    }
  ).addTo(map);

  const layers = {
    boundary: L.layerGroup().addTo(map),
    fairways: L.layerGroup().addTo(map),
    greens: L.layerGroup().addTo(map),
    tees: L.layerGroup().addTo(map),
    paths: L.layerGroup().addTo(map),
    holes: L.layerGroup().addTo(map),
    labels: L.layerGroup().addTo(map),
    pins: L.layerGroup().addTo(map),
  };

  let holeIndex = { hill: {}, marsh: {}, jungle: {} };
  let layoutHoleButtons = {};
  let holeButtons = { hill: {}, marsh: {}, jungle: {} }; // legacy nine keys; active uses layoutHoleButtons
  let pars = { hill: {}, marsh: {}, jungle: {} };
  let scores = loadScores();
  /** @type {Record<string, Record<number, {lat:number, lon:number, props:object, teeBoxes?: Record<string,{lat:number,lon:number}>}>>} */
  let greenTargets = { hill: {}, marsh: {}, jungle: {} };
  /** Tee Points by nine → hole → tee id (copper/blue/…). */
  let teeIndex = { hill: {}, marsh: {}, jungle: {} };
  let userMarker = null;
  let userWatch = null;
  let accuracyCircle = null;
  let activeHoleBtn = null;
  let selectedHole = null; // { course, hole }
  let markTarget = null; // a map tap, measured instead of the green
  let markMarker = null;
  let playingCourse = COURSE;
  let lastHole = { hill: null, marsh: null, jungle: null };
  let lastUser = null; // { lat, lon, accuracy }
  let aimLine = null;
  let greenMarker = null;
  let recognition = null;
  let listening = false;
  let scoreCollapsed = false;
  let flyToken = 0;
  let flyMarker = null;
  let flying = false;
  let flyPointer = false;
  let flySnap = null;


  function layoutMeta(id) {
    return LAYOUTS[id] || LAYOUTS.hill;
  }

  function layoutHoleCount(id) {
    return layoutMeta(id).holes;
  }

  function resolveLayoutHole(layoutId, n) {
    const meta = layoutMeta(layoutId);
    const hole = Number(n);
    if (meta.holes === 9 || hole <= 9) {
      const nine = meta.front;
      return { layoutId, hole, nine, nineHole: hole, color: COURSE_COLORS[nine] };
    }
    return {
      layoutId,
      hole,
      nine: meta.back,
      nineHole: hole - 9,
      color: COURSE_COLORS[meta.back],
    };
  }

  function ninesInLayout(layoutId) {
    const meta = layoutMeta(layoutId);
    return meta.back ? [meta.front, meta.back] : [meta.front];
  }

  function selectedResolved() {
    if (!selectedHole) return null;
    return resolveLayoutHole(selectedHole.course, selectedHole.hole);
  }

  function greenTargetForSelected() {
    const r = selectedResolved();
    if (!r) return null;
    return greenTargets[r.nine] && greenTargets[r.nine][r.nineHole];
  }

  function loadRound() {
    try {
      const v = localStorage.getItem(ROUND_KEY);
      if (v === "9" || v === "18") return v;
    } catch (e) {}
    return "9";
  }

  function fillLayoutSelect() {
    const sel = document.getElementById("course-select");
    if (!sel) return;
    const ids = ROUND === "18" ? LAYOUT_IDS_18 : LAYOUT_IDS_9;
    sel.innerHTML = "";
    ids.forEach((id) => {
      const opt = document.createElement("option");
      opt.value = id;
      opt.textContent = layoutMeta(id).label;
      sel.appendChild(opt);
    });
    if (!ids.includes(COURSE)) COURSE = ids[0];
    sel.value = COURSE;
  }


  function layoutHoleFromNine(nine, nineHole) {
    const meta = layoutMeta(COURSE);
    if (meta.front === nine && nineHole <= 9) return nineHole;
    if (meta.back === nine) return nineHole + 9;
    // Nine not in active layout — switch to that nine alone
    return null;
  }

  function mapCoordsForLayoutHole(layoutId, hole) {
    const r = resolveLayoutHole(layoutId, hole);
    return { nine: r.nine, nineHole: r.nineHole };
  }

  function holeIcon(course, num) {
    const color = COURSE_COLORS[course] || "#F5F7FA";
    const border = COURSE_LINE_COLORS[course] || color;
    // Inline colors so a stale SW/CSS cache cannot leave every marker the default accent.
    return L.divIcon({
      className: "hole-marker-icon",
      html:
        `<div class="hole-label ${course}" style="color:${color};border-color:${border};background:rgba(8,26,52,0.92)">${num}</div>`,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });
  }

  async function loadJSON(path) {
    const res = await fetch(path);
    if (!res.ok) throw new Error("Failed to load " + path);
    return res.json();
  }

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

  function gpsOnCourse(pos) {
    if (!pos) return false;
    return yardsBetween(pos.lat, pos.lon, clubCenter.lat, clubCenter.lon) < ON_COURSE_MAX_YD;
  }

  /** Live GPS when on property; otherwise active tee (outing-app preview parity). */
  function refPosForYardage(target) {
    if (lastUser && gpsOnCourse(lastUser)) {
      return {
        lat: lastUser.lat,
        lon: lastUser.lon,
        source: "live",
        accuracy: lastUser.accuracy,
      };
    }
    if (target && target.teeLat != null) {
      return {
        lat: target.teeLat,
        lon: target.teeLon,
        source: "preview",
        accuracy: null,
      };
    }
    return null;
  }

  function popupHole(p, liveYards, yardSource) {
    const live =
      liveYards != null
        ? `<br/><strong>${liveYards} yd</strong> to green (${
            yardSource === "preview" ? "tee preview" : "GPS"
          })`
        : "";
    const layoutId = p.layoutId || COURSE;
    const layoutHole = p.layoutHole != null ? p.layoutHole : (
      ninesInLayout(layoutId).includes(p.course) ? layoutHoleFromNine(p.course, p.hole) : p.hole
    );
    const scoreKey = LAYOUTS[layoutId] ? layoutId : p.course;
    const scoreHole = layoutHole != null ? layoutHole : p.hole;
    const saved = scores[scoreKey] && scores[scoreKey][scoreHole];
    const scoreLine = saved != null ? `<br/>Your score: ${saved}` : "";
    const facts = holeFacts(scoreKey, scoreHole);
    const fallback = `Par ${p.par || "—"} · ${p.yards || "—"} yd (Blue)`;
    const roll = rollPhrase(p.course, p.hole);
    const rollLine = roll ? `<br/>${roll}` : "";
    const holeLabel = scoreHole != null ? scoreHole : p.hole;
    const nineName = COURSE_NAMES[p.course] || p.courseName || p.course;
    const layoutLabel = layoutMeta(layoutId).label;
    const title = LAYOUTS[layoutId] && layoutMeta(layoutId).holes === 18
      ? `${layoutLabel} · Hole ${holeLabel} (${nineName} ${p.hole})`
      : `${nineName} · Hole ${holeLabel}`;
    return `<strong>${title}</strong><br/>${
      facts || fallback
    }${rollLine}${scoreLine}${live}`;
  }

  function liveYardsFor(props) {
    if (!props) return null;
    const t = greenTargets[props.course] && greenTargets[props.course][props.hole];
    if (!t) return null;
    const ref = refPosForYardage(t);
    if (!ref) return null;
    return {
      yards: Math.round(yardsBetween(ref.lat, ref.lon, t.lat, t.lon)),
      source: ref.source,
    };
  }

  function refreshHolePopup(course, hole, layoutId, layoutHole) {
    const layer = holeIndex[course] && holeIndex[course][hole];
    const t = greenTargets[course] && greenTargets[course][hole];
    if (!layer || !t) return;
    const live = liveYardsFor(t.props);
    const props = Object.assign({}, t.props);
    if (layoutId && layoutHole != null) {
      props.layoutId = layoutId;
      props.layoutHole = layoutHole;
      props.displayHole = layoutHole;
    }
    layer.setPopupContent(
      popupHole(props, live ? live.yards : null, live ? live.source : null)
    );
  }

  let greenSlopes = null;
  let greenGrids = null;
  let slopeLayer = null;
  let ballMarker = null;
  let pinMarker = null;
  let puttLine = null;
  let puttShade = null;
  let puttRead = "";

  function greenSlope(course, hole) {
    const book = greenSlopes && greenSlopes.greens && greenSlopes.greens[course];
    return book ? book[String(hole)] : null;
  }

  function rollPhrase(course, hole) {
    const info = greenSlope(course, hole);
    if (!info) return "";
    const fall = Number(info.fallFt);
    if (!isFinite(fall)) return "";
    if (fall < 0.5) return "Green is nearly level";
    const fallText = fall.toFixed(1).replace(/\.0$/, "") + " ft of fall";
    const target = greenTargets[course] && greenTargets[course][hole];
    let shot = null;
    if (target && target.teeLat != null) {
      const bearing = bearingDeg(
        { lat: target.teeLat, lng: target.teeLon },
        { lat: target.lat, lng: target.lon }
      );
      shot = bearing == null ? null : ((bearing % 360) + 360) % 360;
    }
    if (shot == null || info.downDeg == null) return "Green has " + fallText;
    const rel = ((info.downDeg - shot) % 360 + 360) % 360;
    const away = Math.cos((rel * Math.PI) / 180);
    const toRight = Math.sin((rel * Math.PI) / 180);
    const cross = Math.abs(toRight) >= 0.35;
    const side = toRight >= 0 ? "the right" : "the left";
    let how = "off to " + side;
    if (away >= 0.5) how = cross ? "away from you, off to " + side : "away from you";
    else if (away <= -0.5) how = cross ? "back toward you, off to " + side : "back toward you";
    return "Ball rolls " + how + " · " + fallText;
  }

  function showGreenBreak(course, hole) {
    if (slopeLayer) {
      map.removeLayer(slopeLayer);
      slopeLayer = null;
    }
    const info = greenSlope(course, hole);
    if (!info) {
      if (btnBreaks) btnBreaks.hidden = true;
      return;
    }
    slopeLayer = L.imageOverlay(
      info.image,
      [
        [info.south, info.west],
        [info.north, info.east],
      ],
      { opacity: 1, interactive: false }
    ).addTo(map);
    if (btnBreaks) {
      btnBreaks.hidden = false;
      btnBreaks.setAttribute("aria-pressed", "false");
    }
    clearPutt();
  }

  function clearGreenBreak() {
    if (slopeLayer) {
      map.removeLayer(slopeLayer);
      slopeLayer = null;
    }
    if (btnBreaks) btnBreaks.hidden = true;
    clearPuttMarkers();
  }

  function finishMapZoom() {
    if (!map._animatingZoom) return;
    map._animatingZoom = false;
    if (map._mapPane) L.DomUtil.removeClass(map._mapPane, "leaflet-zoom-anim");
  }

  function zoomGreenBreak() {
    if (!slopeLayer || !selectedHole) return;
    map.closePopup();
    if (btnBreaks) btnBreaks.setAttribute("aria-pressed", "true");
    { const _r = selectedResolved(); if (_r) setupPutt(_r.nine, _r.nineHole); }
    const frame = ballMarker
      ? L.latLngBounds([ballMarker.getLatLng(), pinMarker.getLatLng()]).pad(1.1)
      : slopeLayer.getBounds();
    finishMapZoom();
    map.fitBounds(frame, { padding: [64, 64], maxZoom: 21, animate: false });
  }

  function gridFor(course, hole) {
    const raw = greenGrids && greenGrids.greens && greenGrids.greens[course] && greenGrids.greens[course][String(hole)];
    if (!raw) return null;
    if (!raw.dzdx) {
      const bytes = Uint8Array.from(atob(raw.dz), (ch) => ch.charCodeAt(0));
      const view = new DataView(bytes.buffer);
      const count = raw.cols * raw.rows;
      raw.dzdx = new Float32Array(count);
      raw.dzdy = new Float32Array(count);
      for (let i = 0; i < count; i += 1) {
        raw.dzdx[i] = view.getInt16(i * 2, true) / 10000;
        raw.dzdy[i] = view.getInt16((count + i) * 2, true) / 10000;
      }
    }
    return raw;
  }

  function sampleGrade(info, lat, lon) {
    const radius = 20037508.342789244;
    const x = (lon * radius) / 180;
    const y = Math.log(Math.tan(((90 + lat) * Math.PI) / 360)) * (radius / Math.PI);
    const step = (greenGrids && greenGrids.stepM) || 1;
    const col = (x - info.minx) / step;
    const row = (info.maxy - y) / step;
    if (col < 0 || row < 0 || col > info.cols - 1 || row > info.rows - 1) return null;
    const c0 = Math.floor(col);
    const r0 = Math.floor(row);
    const c1 = Math.min(c0 + 1, info.cols - 1);
    const r1 = Math.min(r0 + 1, info.rows - 1);
    const tc = col - c0;
    const tr = row - r0;
    function mix(arr) {
      const at = (r, c) => arr[r * info.cols + c];
      return (
        at(r0, c0) * (1 - tc) * (1 - tr) +
        at(r0, c1) * tc * (1 - tr) +
        at(r1, c0) * (1 - tc) * tr +
        at(r1, c1) * tc * tr
      );
    }
    return { dzdx: mix(info.dzdx), dzdy: mix(info.dzdy) };
  }

  function moveMeters(lat, lon, bearing, meters) {
    const rad = (bearing * Math.PI) / 180;
    const latM = 111320;
    const lonM = 111320 * Math.cos((lat * Math.PI) / 180);
    return {
      lat: lat + (Math.cos(rad) * meters) / latM,
      lon: lon + (Math.sin(rad) * meters) / lonM,
    };
  }

  function pointInRing(lat, lon, ring) {
    if (!ring || ring.length < 3) return true;
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const yi = ring[i][0];
      const xi = ring[i][1];
      const yj = ring[j][0];
      const xj = ring[j][1];
      const crosses = yi > lat !== yj > lat;
      if (crosses && lon < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi) inside = !inside;
    }
    return inside;
  }

  function enFrom(lat, lon, originLat, originLon) {
    const latM = 111320;
    const lonM = 111320 * Math.cos((originLat * Math.PI) / 180);
    return { x: (lon - originLon) * lonM, y: (lat - originLat) * latM };
  }

  function llFrom(x, y, originLat, originLon) {
    const latM = 111320;
    const lonM = 111320 * Math.cos((originLat * Math.PI) / 180);
    return { lat: originLat + y / latM, lon: originLon + x / lonM };
  }

  function simulatePutt(info, ball, hole, aimDeg, speed) {
    const originLat = ball.lat;
    const originLon = ball.lon;
    let px = 0;
    let py = 0;
    const holeM = enFrom(hole.lat, hole.lon, originLat, originLon);
    const rad = (aimDeg * Math.PI) / 180;
    let vx = Math.sin(rad) * speed;
    let vy = Math.cos(rad) * speed;
    const path = [[ball.lat, ball.lon]];
    let minDist = Infinity;
    let endDist = Infinity;
    const gravity = 9.81;
    const friction = (1.83 * 1.83) / (2 * 10 * 0.3048);
    const dt = 0.06;
    for (let step = 0; step < 240; step += 1) {
      const here = llFrom(px, py, originLat, originLon);
      const grade = sampleGrade(info, here.lat, here.lon);
      const pace = Math.hypot(vx, vy);
      if (pace < 0.08) break;
      const dzdx = grade ? grade.dzdx : 0;
      const dzdy = grade ? grade.dzdy : 0;
      vx += (-gravity * dzdx - (friction * vx) / pace) * dt;
      vy += (-gravity * dzdy - (friction * vy) / pace) * dt;
      px += vx * dt;
      py += vy * dt;
      const miss = Math.hypot(px - holeM.x, py - holeM.y);
      if (miss < minDist) minDist = miss;
      endDist = miss;
      if (step % 2 === 0) {
        const spot = llFrom(px, py, originLat, originLon);
        path.push([spot.lat, spot.lon]);
      }
    }
    return { path, minDist, endDist };
  }

  function solvePutt(info, ball, hole) {
    const dist = metersBetween(ball.lat, ball.lon, hole.lat, hole.lon);
    if (dist < 0.45) {
      return { path: [[ball.lat, ball.lon], [hole.lat, hole.lon]], offsetM: 0, dist, minDist: 0 };
    }
    const direct = bearingDeg({ lat: ball.lat, lng: ball.lon }, { lat: hole.lat, lng: hole.lon });
    const friction = (1.83 * 1.83) / (2 * 10 * 0.3048);
    const flat = Math.sqrt(2 * friction * dist);
    let best = null;
    function consider(aim, speed) {
      const sim = simulatePutt(info, ball, hole, aim, speed);
      const score = sim.minDist + 0.5 * sim.endDist;
      if (!best || score < best.score) best = { score, aim, speed, sim };
    }
    for (let aim = -36; aim <= 36; aim += 3) {
      for (let pace = 0.75; pace <= 1.7; pace += 0.15) consider(direct + aim, flat * pace);
    }
    const aim0 = best.aim;
    const speed0 = best.speed;
    for (let aim = aim0 - 3; aim <= aim0 + 3; aim += 0.75) {
      for (let pace = 0.88; pace <= 1.12; pace += 0.06) consider(aim, speed0 * pace);
    }
    let rel = best.aim - direct;
    if (rel > 180) rel -= 360;
    if (rel < -180) rel += 360;
    const path = best.sim.path.slice();
    if (best.sim.minDist < 0.5 && best.sim.endDist < 0.9) path.push([hole.lat, hole.lon]);
    return {
      path,
      offsetM: dist * Math.sin((rel * Math.PI) / 180),
      dist,
      minDist: best.sim.minDist,
    };
  }

  function formatPutt(result) {
    const lengthFt = result.dist * 3.280839895;
    const length = lengthFt < 1.5 ? "a tap-in" : Math.round(lengthFt) + " ft putt";
    if (result.dist < 0.5) return "Ball is at the hole";
    if (result.minDist > 1.2) return "This slope won't finish in the hole · " + length;
    const feet = Math.abs(result.offsetM) * 3.280839895;
    if (feet < 0.4) return "Start it at the hole · " + length;
    const startSide = result.offsetM > 0 ? "right" : "left";
    const breakSide = result.offsetM > 0 ? "left" : "right";
    const amount = feet < 10 ? feet.toFixed(1).replace(/\.0$/, "") : String(Math.round(feet));
    return "Start it " + amount + " ft " + startSide + " · breaks " + breakSide + " · " + length;
  }

  function startingBall(course, hole, pinLat, pinLon) {
    const target = greenTargets[course] && greenTargets[course][hole];
    if (!target) return { lat: pinLat, lon: pinLon };
    const away = bearingDeg({ lat: pinLat, lng: pinLon }, { lat: target.teeLat, lng: target.teeLon });
    let chosen = { lat: pinLat, lon: pinLon };
    for (let meters = 3; meters <= 16; meters += 1) {
      const spot = moveMeters(pinLat, pinLon, away, meters);
      if (target.ring && !pointInRing(spot.lat, spot.lon, target.ring)) break;
      chosen = spot;
      if (meters >= 10) break;
    }
    return chosen;
  }

  function drawPutt(path) {
    if (puttShade) map.removeLayer(puttShade);
    if (puttLine) map.removeLayer(puttLine);
    puttShade = L.polyline(path, { color: "#111", weight: 9, opacity: 0.55, interactive: false }).addTo(map);
    puttLine = L.polyline(path, { color: "#ffe56a", weight: 4, opacity: 1, interactive: false }).addTo(map);
  }

  function updatePutt() {
    if (!ballMarker || !pinMarker || !selectedHole) return;
    const _pr = selectedResolved();
    const course = _pr.nine;
    const hole = _pr.nineHole;
    const info = gridFor(course, hole);
    const ball = ballMarker.getLatLng();
    const pin = pinMarker.getLatLng();
    const ring = greenTargets[course] && greenTargets[course][hole] && greenTargets[course][hole].ring;
    if (ring && pointInRing(ball.lat, ball.lng, ring)) ballMarker._good = ball;
    if (ring && pointInRing(pin.lat, pin.lng, ring)) pinMarker._good = pin;
    if (!info) return;
    const result = solvePutt(info, { lat: ball.lat, lon: ball.lng }, { lat: pin.lat, lon: pin.lng });
    drawPutt(result.path);
    puttRead = formatPutt(result);
    if (scoreRoll) scoreRoll.textContent = puttRead;
  }

  function snapPuttMarker(marker) {
    const _sr = selectedResolved();
    const ring = _sr && greenTargets[_sr.nine] && greenTargets[_sr.nine][_sr.nineHole] && greenTargets[_sr.nine][_sr.nineHole].ring;
    const here = marker.getLatLng();
    if (ring && !pointInRing(here.lat, here.lng, ring) && marker._good) marker.setLatLng(marker._good);
  }

  function setupPutt(course, hole) {
    clearPuttMarkers();
    const target = greenTargets[course] && greenTargets[course][hole];
    const info = gridFor(course, hole);
    if (!target || !info) return;
    const pin = { lat: target.lat, lon: target.lon };
    const ball = startingBall(course, hole, pin.lat, pin.lon);
    ballMarker = L.marker([ball.lat, ball.lon], {
      draggable: true,
      icon: L.divIcon({
        className: "putt-icon",
        html: '<div class="putt-ball"></div>',
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      }),
      zIndexOffset: 900,
      title: "Drag the ball",
    }).addTo(map);
    pinMarker = L.marker([pin.lat, pin.lon], {
      draggable: true,
      icon: L.divIcon({
        className: "putt-icon",
        html: '<div class="putt-flag"><i></i></div>',
        iconSize: [22, 28],
        iconAnchor: [3, 26],
      }),
      zIndexOffset: 880,
      title: "Drag the hole",
    }).addTo(map);
    ballMarker._good = ballMarker.getLatLng();
    pinMarker._good = pinMarker.getLatLng();
    ballMarker.on("drag", updatePutt);
    pinMarker.on("drag", updatePutt);
    ballMarker.on("dragend", () => {
      snapPuttMarker(ballMarker);
      updatePutt();
    });
    pinMarker.on("dragend", () => {
      snapPuttMarker(pinMarker);
      updatePutt();
    });
    updatePutt();
  }

  function clearPuttMarkers() {
    [ballMarker, pinMarker, puttLine, puttShade].forEach((layer) => {
      if (layer) map.removeLayer(layer);
    });
    ballMarker = null;
    pinMarker = null;
    puttLine = null;
    puttShade = null;
    puttRead = "";
  }

  function clearPutt() {
    clearPuttMarkers();
    if (selectedHole && scoreRoll) { const _r = selectedResolved(); scoreRoll.textContent = rollPhrase(_r.nine, _r.nineHole); }
  }

  const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
  let wind = null;

  function compassName(deg) {
    const turn = ((deg % 360) + 360) % 360;
    return COMPASS[Math.round(turn / 22.5) % 16];
  }

  function shotBearing(course, hole) {
    const t = greenTargets[course] && greenTargets[course][hole];
    if (!t || t.teeLat == null) return null;
    const bearing = bearingDeg(
      { lat: t.teeLat, lng: t.teeLon },
      { lat: t.lat, lng: t.lon }
    );
    return bearing == null ? null : ((bearing % 360) + 360) % 360;
  }

  function windPhrase() {
    if (!wind || wind.mph == null) return "";
    if (wind.mph < 1) return "Calm";
    const gust =
      wind.gust != null && wind.gust >= wind.mph + 3 ? ", gusting to " + wind.gust : "";
    if (wind.deg == null) return "Variable" + gust;
    let shot = null;
    if (selectedHole) { const _r = selectedResolved(); shot = shotBearing(_r.nine, _r.nineHole); }
    if (shot == null) return "from the " + compassName(wind.deg) + gust;
    const rel = ((wind.deg - shot) % 360 + 360) % 360;
    const into = Math.cos((rel * Math.PI) / 180);
    const fromRight = Math.sin((rel * Math.PI) / 180);
    const cross = Math.abs(fromRight) >= 0.35;
    const side = fromRight >= 0 ? "the right" : "the left";
    let how = "off " + side;
    if (into >= 0.5) how = cross ? "into you, off " + side : "into you";
    else if (into <= -0.5) how = cross ? "helping, off " + side : "helping";
    return how + gust;
  }

  function paintWind() {
    const chip = document.getElementById("wind-chip");
    const arrow = document.getElementById("wind-arrow");
    const degEl = document.getElementById("wind-deg");
    const rhEl = document.getElementById("wind-rh");
    const speedEl = document.getElementById("wind-speed");
    const fromEl = document.getElementById("wind-from");
    if (!chip || !speedEl || !fromEl) return;
    if (!wind) {
      speedEl.textContent = "…";
      fromEl.textContent = "at the course";
      return;
    }
    if (wind.mph == null) {
      speedEl.textContent = "—";
      fromEl.textContent = "Wind unavailable";
      if (arrow) arrow.hidden = true;
      return;
    }
    speedEl.replaceChildren();
    speedEl.append(document.createTextNode(wind.mph < 1 ? "Calm" : String(wind.mph)));
    if (wind.mph >= 1) {
      const unit = document.createElement("span");
      unit.className = "wind-unit";
      unit.textContent = "mph";
      speedEl.append(unit);
    }
    if (degEl) degEl.textContent = wind.deg == null ? "Wind" : wind.deg + "°";
    if (rhEl) rhEl.textContent = wind.rh == null ? "" : wind.rh + "% rh";
    fromEl.textContent = windPhrase();
    if (arrow) {
      arrow.hidden = wind.deg == null || wind.mph < 1;
      if (!arrow.hidden) {
        arrow.style.transform = "rotate(" + ((wind.deg + 180) % 360) + "deg)";
      }
    }
    const spoken = [
      wind.mph < 1 ? "Calm" : wind.mph + " miles per hour",
      wind.deg == null ? "" : "from " + wind.deg + " degrees",
      wind.rh == null ? "" : wind.rh + " percent humidity",
      fromEl.textContent,
    ]
      .filter(Boolean)
      .join(", ");
    chip.setAttribute("aria-label", spoken);
  }

  function mphFromKmh(value) {
    const n = Number(value);
    if (!isFinite(n)) return null;
    return Math.round(n * 0.621371);
  }

  async function loadWind() {
    const res = await fetch("https://api.weather.gov/stations/KPTK/observations/latest", {
      headers: { Accept: "application/geo+json" },
    });
    if (!res.ok) throw new Error("wind");
    const data = await res.json();
    const props = data.properties || {};
    const speed = props.windSpeed && props.windSpeed.value;
    const gust = props.windGust && props.windGust.value;
    const dir = props.windDirection && props.windDirection.value;
    const rh = props.relativeHumidity && props.relativeHumidity.value;
    wind = {
      mph: speed == null ? null : mphFromKmh(speed),
      gust: gust == null ? null : mphFromKmh(gust),
      deg: dir == null ? null : Math.round(Number(dir)),
      rh: rh == null ? null : Math.round(Number(rh)),
    };
    paintWind();
  }

  function startWind() {
    const run = () =>
      loadWind().catch(() => {
        if (!wind) {
          wind = { mph: null, gust: null, deg: null, rh: null };
          paintWind();
        }
      });
    run();
    setInterval(run, 10 * 60 * 1000);
  }


  function toLocalMeters(lat, lon, originLat) {
    const latM = 111320;
    const lonM = 111320 * Math.cos((originLat * Math.PI) / 180);
    return { x: lon * lonM, y: lat * latM };
  }

  // Front and back are where the shot from you through the pin enters and leaves the green.
  function greenEdges(userLat, userLon, pinLat, pinLon, ring) {
    if (!ring || ring.length < 4) return null;
    const P = toLocalMeters(userLat, userLon, userLat);
    const C = toLocalMeters(pinLat, pinLon, userLat);
    const dx = C.x - P.x;
    const dy = C.y - P.y;
    const length = Math.hypot(dx, dy);
    if (length < 1) return null;
    const hits = [];
    for (let i = 0; i < ring.length - 1; i += 1) {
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
      front: Math.round(Math.min.apply(null, hits) * length * M_TO_YD),
      back: Math.round(Math.max.apply(null, hits) * length * M_TO_YD),
    };
  }

  function assignGreenRings(greensFc) {
    const rings = (greensFc.features || [])
      .map((feature) => {
        const coords =
          feature.geometry &&
          feature.geometry.coordinates &&
          feature.geometry.coordinates[0];
        if (!coords || coords.length < 4) return null;
        const ring = coords.map((c) => [c[1], c[0]]);
        const n = ring.length - 1;
        let lat = 0;
        let lon = 0;
        for (let i = 0; i < n; i += 1) {
          lat += ring[i][0];
          lon += ring[i][1];
        }
        return { ring, lat: lat / n, lon: lon / n };
      })
      .filter(Boolean);
    const pins = [];
    Object.keys(greenTargets).forEach((course) => {
      Object.keys(greenTargets[course]).forEach((hole) => {
        pins.push(greenTargets[course][hole]);
      });
    });
    const pairs = [];
    pins.forEach((pin) => {
      rings.forEach((ring) => {
        pairs.push({
          pin,
          ring,
          d: yardsBetween(pin.lat, pin.lon, ring.lat, ring.lon),
        });
      });
    });
    pairs.sort((a, b) => a.d - b.d);
    const usedPins = new Set();
    const usedRings = new Set();
    pairs.forEach((pair) => {
      if (pair.d > 80 || usedPins.has(pair.pin) || usedRings.has(pair.ring)) return;
      usedPins.add(pair.pin);
      usedRings.add(pair.ring);
      pair.pin.ring = pair.ring.ring;
    });
  }

  function showGreenEdges(edges) {
    const on = !!(edges && !markTarget);
    if (yhFrontWrap) yhFrontWrap.hidden = !on;
    if (yhBackWrap) yhBackWrap.hidden = !on;
    if (!on) return;
    yhFront.textContent = String(edges.front);
    yhBack.textContent = String(edges.back);
  }

  function updateMarkButton() {
    if (!btnCenter) return;
    btnCenter.hidden = !selectedHole || !markTarget;
  }

  function updateYardageHud() {
    paintWind();
    if (!selectedHole) {
      yardageHud.hidden = true;
      showGreenEdges(null);
      updateMarkButton();
      if (aimLine) {
        map.removeLayer(aimLine);
        aimLine = null;
      }
      if (greenMarker) {
        map.removeLayer(greenMarker);
        greenMarker = null;
      }
      if (markMarker) {
        map.removeLayer(markMarker);
        markMarker = null;
      }
      return;
    }

    const { course, hole } = selectedHole;
    const r = resolveLayoutHole(course, hole);
    const t = greenTargets[r.nine] && greenTargets[r.nine][r.nineHole];
    if (!t) {
      // Jungle (and any unmapped nine): still show card yardage in the HUD
      yardageHud.hidden = false;
      const hcp = handicapFor(course, hole);
      const nineBit = COURSE_NAMES[r.nine] ? " · " + COURSE_NAMES[r.nine] : "";
      yhHole.textContent = (hcp != null ? `Hole ${hole} · Hcp ${hcp}` : `Hole ${hole}`) + nineBit;
      yhYards.textContent = yardageFor(course, hole) != null ? String(yardageFor(course, hole)) : "—";
      showGreenEdges(null);
      yhMeta.textContent = playsLine(course, hole) || (COURSE_NAMES[r.nine] || r.nine) + " · scorecard yards";
      updateMarkButton();
      return;
    }

    yardageHud.hidden = false;
    const hcp = handicapFor(course, hole);
    const nineBit = layoutMeta(course).holes === 18 ? " · " + (COURSE_NAMES[r.nine] || r.nine) : "";
    yhHole.textContent = (hcp != null ? `Hole ${hole} · Hcp ${hcp}` : `Hole ${hole}`) + nineBit;

    const scorecard = `Par ${t.props.par || "—"} · ${playsLine(course, hole) || teeName(teeId)}`;
    const ref = refPosForYardage(t);

    if (!ref) {
      yhYards.textContent = "—";
      showGreenEdges(null);
      updateMarkButton();
      yhMeta.textContent = "Waiting for GPS · " + scorecard;
      if (aimLine) {
        map.removeLayer(aimLine);
        aimLine = null;
      }
      return;
    }

    const live = ref.source === "live";
    const accYd =
      live && ref.accuracy != null ? Math.round(ref.accuracy * M_TO_YD) : null;
    const gpsBit = live
      ? "GPS" + (accYd != null ? ` ±${accYd}` : "")
      : "Tee preview" + (lastUser && !gpsOnCourse(lastUser) ? " · off course" : "");
    const centerYds = Math.round(yardsBetween(ref.lat, ref.lon, t.lat, t.lon));
    let yds = centerYds;
    if (markTarget && live) {
      yds = Math.round(
        yardsBetween(ref.lat, ref.lon, markTarget.lat, markTarget.lng)
      );
      showGreenEdges(null);
      yhMeta.textContent = gpsBit + " · to the mark · " + scorecard;
    } else {
      if (markTarget && !live) markTarget = null;
      const edges = greenEdges(ref.lat, ref.lon, t.lat, t.lon, t.ring);
      showGreenEdges(edges);
      yhMeta.textContent = gpsBit + " · " + scorecard;
    }
    updateMarkButton();
    yhYards.textContent = String(yds);

    const to = markTarget
      ? [markTarget.lat, markTarget.lng]
      : [t.lat, t.lon];

    // Aim line only from a real on-course fix (off-course GPS draws a useless cross-map ray).
    if (live) {
      const from = [ref.lat, ref.lon];
      if (!aimLine) {
        aimLine = L.polyline([from, to], {
          color: markTarget ? "#ffb020" : "#ffffff",
          weight: 2,
          opacity: 0.85,
          dashArray: "6 8",
        }).addTo(map);
      } else {
        aimLine.setStyle({ color: markTarget ? "#ffb020" : "#ffffff" });
        aimLine.setLatLngs([from, to]);
        if (!map.hasLayer(aimLine)) aimLine.addTo(map);
      }
    } else if (aimLine) {
      map.removeLayer(aimLine);
      aimLine = null;
    }

    if (markTarget && live) {
      if (!markMarker) {
        markMarker = L.circleMarker(markTarget, {
          radius: 7,
          color: "#ffb020",
          weight: 2,
          fillColor: "#ffb020",
          fillOpacity: 0.95,
          interactive: false,
        }).addTo(map);
      } else {
        markMarker.setLatLng(markTarget);
        if (!map.hasLayer(markMarker)) markMarker.addTo(map);
      }
    } else if (markMarker) {
      map.removeLayer(markMarker);
      markMarker = null;
    }

    if (!greenMarker) {
      greenMarker = L.circleMarker(to, {
        radius: 7,
        color: "#fff",
        weight: 2,
        fillColor: "#111",
        fillOpacity: 0.95,
      }).addTo(map);
    } else {
      greenMarker.setLatLng(to);
      if (!map.hasLayer(greenMarker)) greenMarker.addTo(map);
    }

    refreshHolePopup(course, hole);
  }

  function addPolygonLayer(fc, group, style) {
    // Copper Hills tees are OSM Points (WestWynd uses polygons). Never fall through
    // to Leaflet's default blue pin — that clutters the whole card.
    L.geoJSON(fc, {
      style,
      pointToLayer(feature, latlng) {
        return L.circleMarker(latlng, {
          radius: 4,
          color: (style && style.color) || "#d9c27a",
          weight: 1,
          fillColor: (style && style.fillColor) || "#c7a85a",
          fillOpacity: (style && style.fillOpacity) != null ? style.fillOpacity : 0.55,
          opacity: 0.9,
        });
      },
    }).addTo(group);
  }

  function buildHoleButtons(layoutId, listEl) {
    if (!listEl) return;
    listEl.innerHTML = "";
    listEl.className = "hole-lists-inner";
    layoutHoleButtons = {};
    const maxHole = layoutHoleCount(layoutId);
    if (!scores[layoutId]) scores[layoutId] = {};
    if (!pars[layoutId]) pars[layoutId] = {};

    function appendNine(label, start, end) {
      const wrap = document.createElement("div");
      wrap.className = "hole-nine";
      if (label) {
        const lab = document.createElement("div");
        lab.className = "hole-nine-label";
        lab.textContent = label;
        wrap.appendChild(lab);
      }
      const grid = document.createElement("div");
      grid.className = "hole-grid";
      for (let n = start; n <= end; n += 1) {
        const r = resolveLayoutHole(layoutId, n);
        const info = holeCard(r.nine, r.nineHole);
        if (info && info.par) pars[layoutId][n] = info.par;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "hole-btn " + r.nine;
        btn.dataset.nine = r.nine;
        btn.dataset.layoutHole = String(n);
        btn.addEventListener("click", () => focusHole(layoutId, n, btn));
        layoutHoleButtons[n] = btn;
        if (!holeButtons[layoutId]) holeButtons[layoutId] = {};
        holeButtons[layoutId][n] = btn;
        grid.appendChild(btn);
        paintScore(layoutId, n);
      }
      wrap.appendChild(grid);
      listEl.appendChild(wrap);
    }

    // 18-hole layouts: two compact labeled nines so the back nine stays visible on phones.
    if (maxHole > 9) {
      appendNine("Out", 1, 9);
      appendNine("In", 10, maxHole);
    } else {
      appendNine("", 1, maxHole);
    }
    const title = document.getElementById("layout-title");
    if (title) title.textContent = layoutMeta(layoutId).label;
    renderTotals(layoutId);
    syncMapNineVisibility();
  }

  function holeLatLngs(layer) {
    let pts = layer.getLatLngs ? layer.getLatLngs() : [];
    if (pts.length && Array.isArray(pts[0])) pts = pts[0];
    return pts.filter((p) => p && typeof p.lat === "number");
  }

  function resamplePath(latlngs, steps) {
    if (latlngs.length < 2) return latlngs.slice();
    const seg = [];
    let total = 0;
    for (let i = 1; i < latlngs.length; i += 1) {
      const d = map.distance(latlngs[i - 1], latlngs[i]);
      seg.push(d);
      total += d;
    }
    if (total < 1) return latlngs.slice();
    const out = [];
    for (let s = 0; s <= steps; s += 1) {
      let remain = (total * s) / steps;
      let i = 0;
      while (i < seg.length - 1 && remain > seg[i]) {
        remain -= seg[i];
        i += 1;
      }
      const frac = seg[i] ? Math.min(1, remain / seg[i]) : 0;
      const a = latlngs[i];
      const b = latlngs[i + 1] || a;
      out.push(L.latLng(a.lat + (b.lat - a.lat) * frac, a.lng + (b.lng - a.lng) * frac));
    }
    return out;
  }

  function pointAlong(samples, t) {
    const clamped = Math.max(0, Math.min(1, t));
    const idx = clamped * (samples.length - 1);
    const i = Math.min(samples.length - 2, Math.floor(idx));
    const frac = idx - i;
    const a = samples[i];
    const b = samples[i + 1];
    return L.latLng(a.lat + (b.lat - a.lat) * frac, a.lng + (b.lng - a.lng) * frac);
  }

  function bearingDeg(a, b) {
    if (map.distance(a, b) < 0.5) return null;
    const φ1 = (a.lat * Math.PI) / 180;
    const φ2 = (b.lat * Math.PI) / 180;
    const Δλ = ((b.lng - a.lng) * Math.PI) / 180;
    const y = Math.sin(Δλ) * Math.cos(φ2);
    const x =
      Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
    return (Math.atan2(y, x) * 180) / Math.PI + 360;
  }

  function updateFlyButton() {
    if (!btnFly) return;
    btnFly.hidden = !selectedHole;
    if (btnReset) btnReset.hidden = !selectedHole;
    btnFly.textContent = flying ? "Stop" : "Fly over";
    btnFly.setAttribute("aria-pressed", flying ? "true" : "false");
    btnFly.setAttribute(
      "aria-label",
      flying ? "Stop the fly-over" : "Fly over this hole from tee to green"
    );
    updateVideoButton();
  }

  function mediaNineHole() {
    const r = selectedResolved();
    if (!r) return null;
    // Flyovers / voice / slope PNGs are keyed by nine (hill|marsh|jungle), not layout id.
    return { course: r.nine, hole: r.nineHole, layoutHole: selectedHole && selectedHole.hole };
  }

  function hasMappedNineHole(nine, nineHole) {
    return !!(holeIndex[nine] && holeIndex[nine][nineHole]);
  }

  function updateVideoButton() {
    if (!btnVideo) return;
    const media = mediaNineHole();
    // Videos ship for every mapped nine (Hill, Marsh, Jungle).
    const show = !!(media && hasMappedNineHole(media.course, media.hole));
    btnVideo.hidden = !show;
    if (!show) return;
    btnVideo.setAttribute(
      "aria-label",
      "Play the flyover video for Copper Hills " +
        (COURSE_NAMES[media.course] || media.course) +
        " hole " +
        media.hole
    );
  }

  // Prefer DOM <audio> (iOS-friendly); fall back to Audio() if markup is missing.
  const holeVoice =
    document.getElementById("hole-voice") || new Audio();
  const VOICE_CACHE = "v=alba4-jungle-tee";

  function activeTeeId() {
    return TEE_IDS.indexOf(teeId) === -1 ? "blue" : teeId;
  }

  function voiceFile() {
    const media = mediaNineHole();
    if (!media) return "";
    return (
      "voice-" + media.course + "-" +
      media.hole +
      "-" +
      activeTeeId() +
      ".m4a?" +
      VOICE_CACHE
    );
  }

  function stopHoleVoice() {
    holeVoice.pause();
    holeVoice.removeAttribute("src");
    try {
      holeVoice.load();
    } catch (err) {
      /* ignore */
    }
  }

  function playSelectedVoice() {
    const file = voiceFile();
    if (!file || !holeVoice) return;
    // Flyover MP4s carry Blue-tee narration. Other tees use this separate clip.
    if (activeTeeId() === "blue") {
      stopHoleVoice();
      if (holeVideo) holeVideo.muted = false;
      return;
    }
    if (holeVideo) holeVideo.muted = true;
    holeVoice.pause();
    holeVoice.src = file;
    holeVoice.muted = false;
    holeVoice.volume = holeVideo && holeVideo.volume != null ? holeVideo.volume : 1;
    const start = () => holeVoice.play().catch((err) => console.warn("voice play failed", err));
    if (holeVoice.readyState >= 2) start();
    else holeVoice.addEventListener("canplay", start, { once: true });
    holeVoice.load();
  }

  function closeHoleVideo() {
    if (!videoModal || videoModal.hidden) return;
    stopHoleVoice();
    if (holeVideo) {
      holeVideo.pause();
      holeVideo.removeAttribute("src");
      holeVideo.load();
    }
    videoModal.hidden = true;
  }

  function playHoleVideo() {
    const media = mediaNineHole();
    if (!media || !holeVideo || !videoModal) return;
    if (flying) stopFlyover();
    videoTitle.textContent =
      "Copper Hills · " +
      (COURSE_NAMES[media.course] || media.course) +
      " " +
      media.hole;
    // Reset the shared <video> so iOS Safari does not keep showing the previous
    // hole's last (green) frame when the new src is still loading.
    holeVideo.pause();
    // Cache-bust so redeploys pick up muxed audio tracks.
    holeVideo.src =
      "flyover-" + media.course + "-" + media.hole + ".mp4?" + VOICE_CACHE;
    try {
      holeVideo.currentTime = 0;
    } catch (_) {}
    holeVideo.load();
    holeVideo.muted = activeTeeId() !== "blue";
    videoModal.hidden = false;
    // Start narration from the same user gesture as the Video tap (iOS).
    playSelectedVoice();
    const tryPlay = () =>
      holeVideo.play().catch((err) => console.warn("video play failed", err));
    tryPlay();
    holeVideo.addEventListener("loadeddata", tryPlay, { once: true });
  }

  function restoreFlySnap() {
    if (flySnap == null) return;
    map.options.zoomSnap = flySnap;
    flySnap = null;
  }

  function stopFlyover() {
    flyToken += 1;
    flying = false;
    flyPointer = false;
    restoreFlySnap();
    if (flyMarker) {
      map.removeLayer(flyMarker);
      flyMarker = null;
    }
    updateFlyButton();
  }

  function teeLatLng(nine, nineHole, id) {
    const book = teeIndex[nine] && teeIndex[nine][nineHole];
    const pt = book && book[id || activeTeeId()];
    if (!pt) return null;
    return L.latLng(pt.lat, pt.lon);
  }

  /** Corridor from the active (or given) tee box along the hole line to the green — never mid-fairway. */
  function flyPathFromTee(nine, nineHole, id) {
    const layer = holeIndex[nine] && holeIndex[nine][nineHole];
    const path = layer ? holeLatLngs(layer) : [];
    if (path.length < 2) return [];
    const green = path[path.length - 1];
    const tee = teeLatLng(nine, nineHole, id) || path[0];
    const teeToGreen = map.distance(tee, green);
    const ahead = path.filter((p, i) => {
      if (i === path.length - 1) return true;
      return map.distance(p, green) < teeToGreen - 2;
    });
    const out = [tee];
    ahead.forEach((p) => {
      if (map.distance(out[out.length - 1], p) > 3) out.push(p);
    });
    return out.length >= 2 ? out : path;
  }

  function syncTargetsToActiveTee() {
    const id = activeTeeId();
    NINE_ORDER.forEach((nine) => {
      const holes = greenTargets[nine] || {};
      Object.keys(holes).forEach((hKey) => {
        const t = holes[hKey];
        const boxes = t.teeBoxes || (teeIndex[nine] && teeIndex[nine][hKey]) || {};
        const pick = boxes[id] || boxes.copper || boxes.blue || null;
        if (pick) {
          t.teeLat = pick.lat;
          t.teeLon = pick.lon;
        }
      });
    });
  }

  function flyOver() {
    if (!selectedHole) return;
    if (flying) {
      stopFlyover();
      return;
    }
    const fr = resolveLayoutHole(selectedHole.course, selectedHole.hole);
    const layer = holeIndex[fr.nine] && holeIndex[fr.nine][fr.nineHole];
    const path = flyPathFromTee(fr.nine, fr.nineHole, activeTeeId());
    if (path.length < 2) return;
    const samples = resamplePath(path, 90);
    if (layer) layer.closePopup();
    const meters = map.distance(samples[0], samples[samples.length - 1]);
    // "Fly over" is an explicit user action. Do not honor prefers-reduced-motion
    // by skipping the flight — that zeroed dive/cruise (common on iPhone with
    // Settings → Accessibility → Motion → Reduce Motion) and teleported the
    // camera to the green, looking like a stale end-of-hole view.
    const closeZoom = Math.min(19, map.getMaxZoom() || 19);
    const startZoom = map.getZoom();
    const dive = 1600;
    const cruise = Math.max(5200, Math.min(9000, meters * M_TO_YD * 14));
    const duration = Math.max(1, dive + cruise);
    if (flySnap == null) flySnap = map.options.zoomSnap;
    map.options.zoomSnap = 0;
    flying = true;
    flyPointer = false;
    const token = ++flyToken;
    updateFlyButton();
    flyMarker = L.marker(samples[0], {
      icon: L.divIcon({
        className: "fly-marker",
        html: '<div class="fly-chevron"></div>',
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      }),
      interactive: false,
      keyboard: false,
      zIndexOffset: 900,
    }).addTo(map);
    let lastBearing = 0;
    const started = performance.now();

    function frame(now) {
      if (token !== flyToken) return;
      const elapsed = now - started;
      let along = 1;
      let zoom = closeZoom;
      if (elapsed < dive) {
        const u = elapsed / dive;
        const eased = 1 - (1 - u) ** 3;
        along = 0;
        zoom = startZoom + (closeZoom - startZoom) * eased;
      } else if (cruise > 0) {
        const u = Math.min(1, (elapsed - dive) / cruise);
        along = u < 0.5 ? 2 * u * u : 1 - ((-2 * u + 2) ** 2) / 2;
        zoom = closeZoom;
      }
      const here = pointAlong(samples, along);
      const ahead = pointAlong(samples, Math.min(1, Math.max(along, 0.015) + 0.03));
      const brg = bearingDeg(here, ahead);
      if (brg != null) lastBearing = brg % 360;
      map.setView(here, zoom, { animate: false });
      if (flyMarker) {
        flyMarker.setLatLng(here);
        const chevron =
          flyMarker.getElement() && flyMarker.getElement().querySelector(".fly-chevron");
        if (chevron) chevron.style.transform = "rotate(" + lastBearing + "deg)";
      }
      if (elapsed < duration) {
        requestAnimationFrame(frame);
      } else {
        flying = false;
        flyPointer = false;
        restoreFlySnap();
        if (flyMarker) {
          map.removeLayer(flyMarker);
          flyMarker = null;
        }
        updateFlyButton();
      }
    }

    requestAnimationFrame(frame);
  }

  // Colors match ou-outing / copper-hills-outing GPS rings (not a custom Leaflet pane —
  // custom "yardage" pane SVG failed to paint on some Safari clients while default overlay works).
  const YARD_RINGS = [
    { yards: 100, color: "#ef4444" },
    { yards: 150, color: "#f8fafc" },
    { yards: 200, color: "#3b82f6" },
  ];
  let yardageRingLayers = [];

  function clearYardageRings() {
    yardageRingLayers.forEach((layer) => map.removeLayer(layer));
    yardageRingLayers = [];
  }

  function moveByYards(origin, bearing, yards) {
    const radius = 6371000;
    const dist = yards * 0.9144;
    const br = (bearing * Math.PI) / 180;
    const lat1 = (origin.lat * Math.PI) / 180;
    const lon1 = (origin.lng * Math.PI) / 180;
    const lat2 = Math.asin(
      Math.sin(lat1) * Math.cos(dist / radius) + Math.cos(lat1) * Math.sin(dist / radius) * Math.cos(br)
    );
    const lon2 =
      lon1 +
      Math.atan2(
        Math.sin(br) * Math.sin(dist / radius) * Math.cos(lat1),
        Math.cos(dist / radius) - Math.sin(lat1) * Math.sin(lat2)
      );
    return L.latLng((lat2 * 180) / Math.PI, (((lon2 * 180) / Math.PI + 540) % 360) - 180);
  }

  function greenMiddle(target) {
    const ring = target.ring;
    if (!ring || ring.length < 4) return L.latLng(target.lat, target.lon);
    const n = ring.length - 1;
    let lat = 0;
    let lon = 0;
    for (let i = 0; i < n; i += 1) {
      lat += ring[i][0];
      lon += ring[i][1];
    }
    return L.latLng(lat / n, lon / n);
  }

  function showYardageRings(course, hole) {
    clearYardageRings();
    const target = greenTargets[course] && greenTargets[course][hole];
    if (!target || target.teeLat == null) return;
    const green = greenMiddle(target);
    const tee = L.latLng(target.teeLat, target.teeLon);
    const bearing = bearingDeg(green, tee);
    if (bearing == null) return;
    const toTee = map.distance(green, tee) * M_TO_YD;
    YARD_RINGS.forEach((ring) => {
      if (ring.yards > toTee - 25) return;
      const pts = [];
      for (let turn = -48; turn <= 48; turn += 4) {
        pts.push(moveByYards(green, bearing + turn, ring.yards));
      }
      const line = L.polyline(pts, {
        color: ring.color,
        weight: 1.5,
        opacity: 0.9,
        interactive: false,
      }).addTo(map);
      const label = L.marker(moveByYards(green, bearing - 42, ring.yards), {
        interactive: false,
        keyboard: false,
        zIndexOffset: 400,
        icon: L.divIcon({
          className: "yard-ring-icon",
          html: '<div class="yard-pill y' + ring.yards + '">' + ring.yards + "</div>",
          iconSize: [36, 20],
          iconAnchor: [18, 10],
        }),
      }).addTo(map);
      yardageRingLayers.push(line, label);
    });
  }

  function clearHoleSelection() {
    stopFlyover();
    stopListening();
    if (selectedHole) {
      const r = resolveLayoutHole(selectedHole.course, selectedHole.hole);
      const layer = holeIndex[r.nine] && holeIndex[r.nine][r.nineHole];
      if (layer) layer.closePopup();
    }
    document.querySelectorAll(".hole-btn.active").forEach((btn) => btn.classList.remove("active"));
    activeHoleBtn = null;
    selectedHole = null;
    markTarget = null;
    clearGreenBreak();
    clearYardageRings();
    Object.keys(LAYOUTS).forEach((c) => { lastHole[c] = null; });
    map.closePopup();
    updateYardageHud();
    showScoreEntry();
    updateFlyButton();
    const layersList = ninesInLayout(playingCourse).flatMap((nine) => Object.values(holeIndex[nine] || {}));
    if (layersList.length) {
      map.fitBounds(L.featureGroup(layersList).getBounds(), { padding: [30, 30] });
    }
  }

  function focusHole(courseOrNine, n, btn) {
    let layoutId = COURSE;
    let hole = Number(n);

    if (LAYOUTS[courseOrNine] && !NINE_ORDER.includes(courseOrNine)) {
      // Explicit 18-hole layout id
      layoutId = courseOrNine;
    } else if (LAYOUTS[courseOrNine] && courseOrNine === COURSE) {
      layoutId = COURSE;
    } else if (NINE_ORDER.includes(courseOrNine)) {
      if (ninesInLayout(COURSE).includes(courseOrNine)) {
        const mapped = layoutHoleFromNine(courseOrNine, hole);
        layoutId = COURSE;
        hole = mapped != null ? mapped : hole;
      } else {
        // Nine outside active layout → switch to that nine alone
        COURSE = courseOrNine;
        ROUND = "9";
        try { localStorage.setItem(COURSE_KEY, COURSE); localStorage.setItem(ROUND_KEY, ROUND); } catch (e) {}
        const rs = document.getElementById("round-select");
        if (rs) rs.value = ROUND;
        fillLayoutSelect();
        showActiveCourse();
        layoutId = COURSE;
        hole = Number(n);
      }
    } else if (LAYOUTS[courseOrNine]) {
      layoutId = courseOrNine;
    }

    const resolved = resolveLayoutHole(layoutId, hole);
    const layer = holeIndex[resolved.nine] && holeIndex[resolved.nine][resolved.nineHole];
    stopFlyover();
    stopListening();
    markTarget = null;
    if (activeHoleBtn) activeHoleBtn.classList.remove("active");
    if (btn) {
      btn.classList.add("active");
      activeHoleBtn = btn;
    } else if (layoutHoleButtons[hole]) {
      layoutHoleButtons[hole].classList.add("active");
      activeHoleBtn = layoutHoleButtons[hole];
    }
    selectedHole = { course: layoutId, hole };
    lastHole[layoutId] = hole;
    setPlayingCourse(layoutId);
    if (layer) {
      refreshHolePopup(resolved.nine, resolved.nineHole, layoutId, hole);
      // animate:false so ring polylines are projected on the final view (Safari-safe).
      map.fitBounds(layer.getBounds(), { padding: [40, 40], maxZoom: 17, animate: false });
      if (scoreCollapsed) layer.closePopup();
      else layer.openPopup();
    }
    updateYardageHud();
    showScoreEntry();
    updateFlyButton();
    showGreenBreak(resolved.nine, resolved.nineHole);
    showYardageRings(resolved.nine, resolved.nineHole);
    requestAnimationFrame(() => showYardageRings(resolved.nine, resolved.nineHole));
  }

  function applyToggles() {
    const showH = togHoles.checked;
    const showP = togPaths.checked;
    const showF = togFairways.checked;

    setLayer(layers.holes, showH);
    setLayer(layers.labels, showH);
    setLayer(layers.paths, showP);
    setLayer(layers.fairways, showF);
    setLayer(layers.greens, showF);
    setLayer(layers.tees, showF);
    setLayer(layers.pins, showF);
  }

  function setLayer(group, on) {
    if (on) {
      if (!map.hasLayer(group)) group.addTo(map);
    } else if (map.hasLayer(group)) {
      map.removeLayer(group);
    }
  }

  function setGpsStatus(msg, kind) {
    gpsStatus.textContent = msg;
    gpsStatus.className = "status" + (kind ? " " + kind : "");
  }

  function upsertUser(lat, lon, accuracy) {
    const ll = [lat, lon];
    lastUser = { lat, lon, accuracy };
    if (!userMarker) {
      userMarker = L.marker(ll, {
        icon: L.divIcon({
          className: "",
          html: '<div class="user-dot"></div>',
          iconSize: [16, 16],
          iconAnchor: [8, 8],
        }),
        zIndexOffset: 1000,
      }).addTo(map);
      accuracyCircle = L.circle(ll, {
        radius: accuracy || 20,
        color: "#ff5a3c",
        weight: 1,
        fillColor: "#ff5a3c",
        fillOpacity: 0.12,
      }).addTo(map);
    } else {
      userMarker.setLatLng(ll);
      accuracyCircle.setLatLng(ll);
      accuracyCircle.setRadius(accuracy || 20);
    }
    updateYardageHud();
  }

  function startGps(centerOnFix) {
    if (!navigator.geolocation) {
      setGpsStatus("GPS not available on this device.", "err");
      return;
    }
    setGpsStatus("GPS: locating…");
    if (userWatch != null) navigator.geolocation.clearWatch(userWatch);

    userWatch = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        upsertUser(latitude, longitude, accuracy);
        setGpsStatus(
          "GPS: " +
            latitude.toFixed(5) +
            ", " +
            longitude.toFixed(5) +
            " (±" +
            Math.round(accuracy) +
            " m)",
          "ok"
        );
        if (centerOnFix) {
          map.setView([latitude, longitude], Math.max(map.getZoom(), 17));
          centerOnFix = false;
        }
      },
      (err) => {
        setGpsStatus("GPS error: " + (err.message || "permission denied"), "err");
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 15000 }
    );
  }

  async function init() {
    prepareMic();
    // card loads below; buttons rebuilt after card.json


    const [
      meta,
      boundary,
      fairways,
      greens,
      tees,
      cartpaths,
      holes,
      labels,
      pins,
      cardJson,
      slopeData,
      gridData,
    ] = await Promise.all([
      loadJSON("meta.json"),
      loadJSON("boundary.geojson"),
      loadJSON("fairways.geojson"),
      loadJSON("greens.geojson"),
      loadJSON("tees.geojson"),
      loadJSON("cartpaths.geojson"),
      loadJSON("holes.geojson"),
      loadJSON("hole_labels.geojson"),
      loadJSON("pins.geojson"),
      loadJSON("card.json"),
      loadJSON("green_slopes.json"),
      loadJSON("green_grids.json"),
    ]);
    card = cardJson;
    // Seed nine pars from card
    NINE_ORDER.forEach((c) => {
      const holes = card && card.courses && card.courses[c] && card.courses[c].holes;
      if (holes) holes.forEach((h) => { pars[c][h.hole] = h.par; });
    });
    fillLayoutSelect();
    showActiveCourse();
    refreshBrandSub();

    greenSlopes = slopeData;
    greenGrids = gridData;

    document.getElementById("attrib").textContent =
      meta.attribution +
      " · Green slope: USGS 3DEP · Live map © Esri · Flyovers © Mapbox © Maxar · Voice: Alba, University of Edinburgh";

    L.geoJSON(boundary, {
      style: {
        color: "#ffffff",
        weight: 1.5,
        opacity: 0.55,
        fillColor: "#ffffff",
        fillOpacity: 0.03,
      },
    }).addTo(layers.boundary);

    addPolygonLayer(fairways, layers.fairways, {
      color: "#7CFFB2",
      weight: 0.5,
      fillColor: "#2f8f55",
      fillOpacity: 0.28,
    });
    addPolygonLayer(greens, layers.greens, {
      color: "#b8ff6a",
      weight: 1,
      fillColor: "#78d63d",
      fillOpacity: 0.45,
    });
    addPolygonLayer(tees, layers.tees, {
      color: "#d9c27a",
      weight: 0.5,
      fillColor: "#c7a85a",
      fillOpacity: 0.35,
    });
    // Index tee Points (course/hole/tee) so Fly over + yardage start on the active tee box.
    (tees.features || []).forEach((feat) => {
      const p = feat.properties || {};
      const g = feat.geometry;
      if (!p.course || !p.hole || !p.tee || !g || g.type !== "Point") return;
      const coords = g.coordinates || [];
      if (coords.length < 2) return;
      if (!teeIndex[p.course]) teeIndex[p.course] = {};
      if (!teeIndex[p.course][p.hole]) teeIndex[p.course][p.hole] = {};
      teeIndex[p.course][p.hole][p.tee] = { lat: coords[1], lon: coords[0] };
    });

    L.geoJSON(cartpaths, {
      style(feature) {
        const maint = feature.properties.kind === "maintenance";
        return {
          color: PATH,
          weight: maint ? 2 : 2.5,
          opacity: 0.9,
          dashArray: maint ? "4 6" : null,
        };
      },
      onEachFeature(feature, layer) {
        layer.bindPopup(feature.properties.name || "Path");
      },
    }).addTo(layers.paths);

    L.geoJSON(holes, {
      style(feature) {
        const c = feature.properties && feature.properties.course;
        return {
          color: (COURSE_LINE_COLORS && COURSE_LINE_COLORS[c]) || (COURSE_COLORS && COURSE_COLORS[c]) || HOLE,
          weight: 3.5,
          opacity: 0.95,
        };
      },
      onEachFeature(feature, layer) {
        const p = feature.properties;
        if (!p.course || !holeIndex[p.course]) return;
        const coords = feature.geometry.coordinates;
        // Hole lines end at the green / pin; prefer tagged tee Points for the tee end.
        const end = coords[coords.length - 1];
        const start = coords[0];
        const boxes = (teeIndex[p.course] && teeIndex[p.course][p.hole]) || {};
        const back = boxes.copper || boxes.blue || null;
        greenTargets[p.course][p.hole] = {
          lon: end[0],
          lat: end[1],
          teeLon: back ? back.lon : start[0],
          teeLat: back ? back.lat : start[1],
          teeBoxes: boxes,
          props: p,
        };
        if (p.par) pars[p.course][p.hole] = p.par;
        layer.bindPopup(popupHole(p));
        holeIndex[p.course][p.hole] = layer;
        layer.addTo(layers.holes);
      },
    });
    syncTargetsToActiveTee();

    L.geoJSON(labels, {
      pointToLayer(feature, latlng) {
        const p = feature.properties;
        return L.marker(latlng, {
          icon: holeIcon(p.course, p.shortLabel || p.label || String(p.hole)),
          interactive: true,
        });
      },
      onEachFeature(feature, layer) {
        const p = feature.properties;
        layer.bindPopup(popupHole(p));
        layer.on("click", () => focusHole(p.course, p.hole));
        layer.addTo(layers.labels);
      },
    });

    L.geoJSON(pins, {
      pointToLayer(feature, latlng) {
        return L.circleMarker(latlng, {
          radius: 3,
          color: "#fff",
          weight: 1,
          fillColor: "#111",
          fillOpacity: 0.9,
        });
      },
    }).addTo(layers.pins);

    assignGreenRings(greens);

    if (meta.clubhouse && meta.clubhouse.lat != null && meta.clubhouse.lon != null) {
      clubCenter = { lat: meta.clubhouse.lat, lon: meta.clubhouse.lon };
      L.circleMarker([meta.clubhouse.lat, meta.clubhouse.lon], {
        radius: 6,
        color: "#f7f3e8",
        weight: 2,
        fillColor: "#8C3A1E",
        fillOpacity: 0.95,
      })
        .addTo(map)
        .bindPopup(
          `<strong>${meta.clubhouse.name}</strong><br/>${meta.clubhouse.address}`
        );
    }

    const allHoleLayers = COURSE_ORDER.flatMap((c) => Object.values(holeIndex[c] || {}));
    if (allHoleLayers.length) {
      const group = L.featureGroup(allHoleLayers);
      map.fitBounds(group.getBounds(), { padding: [30, 30] });
    }

    applyToggles();
    applyCardChoices();
    setPlayingCourse();
    syncMapNineVisibility();
    startGps(false);
    startWind();
  }

  function setPlayingCourse(layout) {
    if (layout && LAYOUTS[layout]) COURSE = layout;
    playingCourse = COURSE;
    const panel = document.getElementById("course-active");
    if (!panel || !scoreEntry) return;
    const head = panel.querySelector(".course-head");
    if (head && scoreEntry.parentElement !== panel) {
      head.insertAdjacentElement("afterend", scoreEntry);
    }
    // If the scorecard grid never mounted (e.g. early setPlayingCourse), build once.
    // Layout switches go through showActiveCourse() so we do not wipe .active mid-tap.
    const list = document.getElementById("list-active");
    if (list && !list.childElementCount) {
      buildHoleButtons(COURSE, list);
    }
  }

  function showPlayingCourse(layout) {
    setPlayingCourse(layout);
  }

  function loadScores() {
    try {
      const raw = JSON.parse(localStorage.getItem(SCORE_KEY) || "{}");
      const out = {};
      Object.keys(LAYOUTS).forEach((id) => { out[id] = sanitizeCourse(raw[id]); });
      NINE_ORDER.forEach((id) => { if (!out[id]) out[id] = sanitizeCourse(raw[id]); });
      return out;
    } catch (err) {
      return Object.fromEntries(Object.keys(LAYOUTS).map((id) => [id, {}]));
    }
  }

  function sanitizeCourse(raw) {
    const out = {};
    if (!raw || typeof raw !== "object") return out;
    for (let n = 1; n <= 18; n += 1) {
      const value = OUScore.clampStrokes(raw[n] != null ? raw[n] : raw[String(n)]);
      if (value != null) out[n] = value;
    }
    return out;
  }

  function saveScores() {
    try {
      localStorage.setItem(SCORE_KEY, JSON.stringify(scores));
    } catch (err) {
      /* Private mode can block storage; the card still works for this visit. */
    }
  }

  

  function refreshBrandSub() {
    if (!brandSub) return;
    const tee = (card && card.tees || []).find((row) => row.id === teeId);
    const teeLabel = (tee && tee.name) || teeId || "Tee";
    const layout = layoutMeta(COURSE).label;
    brandSub.textContent = layout + " · " + teeLabel + " tees";
  }

  function loadCourse() {
    try {
      const v = localStorage.getItem(COURSE_KEY);
      if (v && LAYOUTS[v]) return v;
    } catch (e) {}
    return "hill";
  }

  function showActiveCourse() {
    const active = document.getElementById("course-active");
    if (active) active.hidden = false;
    const list = document.getElementById("list-active");
    buildHoleButtons(COURSE, list);
    playingCourse = COURSE;
    refreshBrandSub();
    syncMapNineVisibility();
  }

  function syncMapNineVisibility() {
    const active = new Set(ninesInLayout(COURSE));
    NINE_ORDER.forEach((nine) => {
      const on = active.has(nine);
      Object.values(holeIndex[nine] || {}).forEach((layer) => {
        if (!layer) return;
        if (on) {
          if (!layers.holes.hasLayer(layer)) layer.addTo(layers.holes);
        } else if (layers.holes.hasLayer(layer)) {
          layers.holes.removeLayer(layer);
        }
      });
    });
    // Labels / pins: toggle by nine via DOM class on hole-label
    document.querySelectorAll(".hole-label").forEach((el) => {
      const nine = NINE_ORDER.find((n) => el.classList.contains(n));
      if (!nine) return;
      el.style.opacity = active.has(nine) ? "1" : "0.22";
      el.style.pointerEvents = active.has(nine) ? "auto" : "none";
    });
  }

  function setSaveNote(course, message) {
    const note =
      document.getElementById("save-note-" + course) ||
      document.getElementById("save-note-active");
    if (!note) return;
    note.hidden = !message;
    note.textContent = message || "";
  }

  function downloadScore(filename, text) {
    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.rel = "noopener";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  async function saveCourseScore(course) {
    if (!window.OUScore || !OUScore.scorecardText) {
      setSaveNote(course, "Scorecard is unavailable on this phone.");
      return;
    }
    const button =
      document.getElementById("save-" + course) ||
      document.getElementById("save-active");
    const maxHole = layoutHoleCount(course);
    const bag = scores[course] || {};
    const round = OUScore.nineSummary(bag, pars[course] || {}, 1, maxHole);
    if (!round.counted) {
      setSaveNote(course, "Enter a score first.");
      return;
    }
    const layoutLabel = layoutMeta(course).label || COURSE_NAMES[course] || course;
    const name = "Copper Hills · " + layoutLabel;
    const teeMeta = ((card && card.tees) || []).find((t) => t.id === teeId);
    const now = new Date();
    const dateLabel = now.toLocaleDateString("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    });
    const holeDetails = {};
    for (let n = 1; n <= maxHole; n += 1) {
      const yards = yardageFor(course, n);
      const plays = playsFor(course, n);
      holeDetails[n] = {
        hcp: handicapFor(course, n),
        yards: yards,
        plays: plays ? plays.yards : null,
        teeName: teeName(teeId),
      };
    }
    const textOut = OUScore.scorecardText(name, bag, pars[course] || {}, dateLabel, {
      heading: ((teeMeta && teeMeta.name) || teeId) + " tees",
      maxHole,
      holes: holeDetails,
    });
    const filename = OUScore.scorecardFilename
      ? OUScore.scorecardFilename("copper-hills-" + course, now)
      : "copper-hills-" + course + ".txt";
    const file = new File([textOut], filename, { type: "text/plain" });
    if (button) button.disabled = true;
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: name + " score" });
        setSaveNote(course, "Saved to the place you picked.");
      } else if (navigator.share) {
        await navigator.share({ title: name + " score", text: textOut });
        setSaveNote(course, "Saved to the place you picked.");
      } else {
        downloadScore(filename, textOut);
        setSaveNote(course, "Score file downloaded.");
      }
    } catch (err) {
      if (err && err.name === "AbortError") return;
      try {
        downloadScore(filename, textOut);
        setSaveNote(course, "Score file downloaded.");
      } catch (downloadErr) {
        setSaveNote(course, "Couldn't save. Try again.");
      }
    } finally {
      if (button) button.disabled = false;
    }
  }

function loadTee() {
    try {
      let saved = localStorage.getItem(TEE_KEY);
      if (saved === "red" || saved === "forward") saved = "black";
      if (TEE_IDS.indexOf(saved) !== -1) return saved;
    } catch (err) {
      /* keep the blue tees */
    }
    return "copper";
  }

  function loadHcp() {
    try {
      if (localStorage.getItem(HCP_KEY) === "women") return "women";
    } catch (err) {
      /* keep the men's card */
    }
    return "men";
  }

  function rememberChoice(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (err) {
      /* Private mode can block storage. */
    }
  }

  function nineHoleCard(nine, nineHole) {
    const holes = card && card.courses && card.courses[nine] && card.courses[nine].holes;
    if (!holes) return null;
    return holes[nineHole - 1] || null;
  }

  function holeCard(layoutOrNine, hole) {
    // Layout-aware: if layout has front/back, map display hole → nine card
    if (LAYOUTS[layoutOrNine] && (LAYOUTS[layoutOrNine].back || LAYOUTS[layoutOrNine].holes === 9)) {
      const r = resolveLayoutHole(layoutOrNine, hole);
      return nineHoleCard(r.nine, r.nineHole);
    }
    return nineHoleCard(layoutOrNine, hole);
  }

  function teeName(id) {
    const row = card && card.tees && card.tees.find((tee) => tee.id === id);
    if (row) return row.name;
    return id ? id.charAt(0).toUpperCase() + id.slice(1) : "Tee";
  }

  function handicapFor(course, hole) {
    const info = holeCard(course, hole);
    if (!info) return null;
    if (hcpSet === "women") return info.hcpWomen;
    return info.hcpMen;
  }

  function ratingLine() {
    const meta = layoutMeta(COURSE);
    if (meta.holes === 18 && card && card.comboRatings) {
      const combo = card.comboRatings[COURSE] || card.comboRatings[meta.front + meta.back];
      if (combo && combo[teeId]) {
        const c = combo[teeId];
        const yards = c.yards != null ? Number(c.yards).toLocaleString("en-US") + " yards" : "";
        if (c.rating != null && c.slope != null) return (yards ? yards + " · " : "") + c.rating + " / " + c.slope + " · " + meta.label;
        return (yards ? yards + " · " : "") + meta.label;
      }
      return meta.label;
    }
    const nine = meta.front;
    const row = card && card.tees && card.tees.find((tee) => tee.id === teeId);
    // Prefer per-nine tee totals on the nine object when present
    const nineTees = card && card.courses && card.courses[nine] && card.courses[nine].tees;
    const nineRow = nineTees && nineTees.find && nineTees.find((tee) => tee.id === teeId);
    const use = nineRow || row;
    if (!use || use.yards == null) return meta.label;
    const yards = Number(use.yards).toLocaleString("en-US");
    const women = hcpSet === "women" && use.ratingWomen != null;
    const rating = women ? use.ratingWomen : use.rating;
    const slope = women ? use.slopeWomen : use.slope;
    if (rating == null || slope == null) return yards + " yards · " + meta.label;
    return yards + " yards · " + rating + " / " + slope + " · " + meta.label;
  }

  function yardageFor(course, hole) {
    const info = holeCard(course, hole);
    if (!info || !info.yards || info.yards[teeId] == null) return null;
    return info.yards[teeId];
  }

  function greenElevFt(info) {
    if (!info || !info.elevFt) return null;
    // Copper Hills tee id "green" collides with the usual elevFt.green surface key;
    // prefer elevFt.pin (putting surface), then legacy elevFt.green when no Green tee.
    if (info.elevFt.pin != null) return info.elevFt.pin;
    if (teeId !== "green" && info.elevFt.green != null) return info.elevFt.green;
    return null;
  }

  function playsFor(course, hole) {
    const info = holeCard(course, hole);
    if (!info || !info.elevFt) return null;
    const surface = greenElevFt(info);
    if (surface == null || info.elevFt[teeId] == null) return null;
    return OUScore.playsLike(info.yards[teeId], info.elevFt[teeId], surface);
  }

  function playsLine(course, hole) {
    const yards = yardageFor(course, hole);
    if (yards == null) return "";
    const plays = OUScore.formatPlaysLike(playsFor(course, hole));
    return plays ? teeName(teeId) + " " + yards + " · " + plays : teeName(teeId) + " " + yards;
  }

  function holeFacts(course, hole) {
    const info = holeCard(course, hole);
    const par = (info && info.par) || (pars[course] && pars[course][hole]);
    const hcp = handicapFor(course, hole);
    const bits = [];
    if (par) bits.push("Par " + par);
    if (hcp != null) bits.push("Hcp " + hcp);
    const line = playsLine(course, hole);
    if (line) bits.push(line);
    return bits.join(" · ");
  }

  function applyCardChoices() {
    rememberChoice(TEE_KEY, teeId);
    rememberChoice(HCP_KEY, hcpSet);
    refreshBrandSub();
    if (cardNote) cardNote.textContent = ratingLine();
    syncTargetsToActiveTee();
    paintAllScores();
    ninesInLayout(COURSE).forEach((nine) => {
      for (let n = 1; n <= 9; n += 1) refreshHolePopup(nine, n);
    });
    updateYardageHud();
    showScoreEntry();
    if (selectedHole) {
      const r = resolveLayoutHole(selectedHole.course, selectedHole.hole);
      showYardageRings(r.nine, r.nineHole);
    }
  }

  function paintScore(course, hole) {
    const btn = (holeButtons[course] && holeButtons[course][hole]) || layoutHoleButtons[hole];
    if (!btn) return;
    if (!scores[course]) scores[course] = {};
    const value = scores[course][hole];
    const hcp = handicapFor(course, hole);
    const yards = yardageFor(course, hole);
    const plays = playsFor(course, hole);
    const r = LAYOUTS[course] ? resolveLayoutHole(course, hole) : { nine: course };
    btn.className = "hole-btn " + (r.nine || course) + (value != null ? " scored" : "");
    if (selectedHole && selectedHole.course === course && selectedHole.hole === hole) btn.classList.add("active");
    btn.replaceChildren();
    const num = document.createElement("span");
    num.className = "hb-n";
    const nineColor = COURSE_COLORS[r.nine || course];
    if (nineColor) num.style.color = nineColor;
    num.textContent = String(hole);
    const hcpMark = document.createElement("span");
    hcpMark.className = "hb-h";
    hcpMark.textContent = hcp == null ? "" : "H" + hcp;
    const yardsMark = document.createElement("span");
    yardsMark.className = "hb-y";
    yardsMark.textContent = plays ? String(plays.yards) : yards == null ? "" : String(yards);
    const mark = document.createElement("span");
    mark.className = "hb-s";
    mark.textContent = value == null ? "" : String(value);
    btn.append(num, hcpMark, yardsMark, mark);
    btn.classList.toggle("scored", value != null);
    const bits = ["Hole " + hole];
    if (hcp != null) bits.push("handicap " + hcp);
    if (plays) bits.push("plays " + plays.yards);
    else if (yards != null) bits.push(teeName(teeId) + " " + yards + " yards");
    if (value != null) bits.push(value + " strokes");
    btn.setAttribute("aria-label", bits.join(", "));
  }

  function paintAllScores() {
    const maxH = layoutHoleCount(COURSE);
    for (let n = 1; n <= maxH; n += 1) paintScore(COURSE, n);
    renderTotals(COURSE);
  }

  function renderTotals(course) {
    const el = document.getElementById("totals-" + course) || document.getElementById("totals-active");
    if (!el) return;
    el.replaceChildren();
    const maxH = layoutHoleCount(course);
    const rows = maxH > 9
      ? [
          ["Out", OUScore.nineSummary(scores[course], pars[course], 1, 9), false],
          ["In", OUScore.nineSummary(scores[course], pars[course], 10, 18), false],
          ["18 holes", OUScore.nineSummary(scores[course], pars[course], 1, 18), true],
        ]
      : [
          ["9 holes", OUScore.nineSummary(scores[course], pars[course], 1, 9), true],
        ];
    rows.forEach((row) => {
      const cell = document.createElement("div");
      if (row[2]) cell.className = "round-total";
      const label = document.createElement("span");
      label.textContent = row[0];
      const strong = document.createElement("strong");
      strong.textContent = OUScore.formatStrokes(row[1]);
      cell.append(label, strong);
      el.appendChild(cell);
    });
  }

  function showScoreEntry() {
    if (!selectedHole || selectedHole.course !== playingCourse) {
      scoreEntry.hidden = true;
      scoreHint.hidden = false;
      return;
    }
    const course = selectedHole.course;
    const hole = selectedHole.hole;
    if (!pars[course]) pars[course] = {};
    if (!scores[course]) scores[course] = {};
    const par = pars[course][hole];
    const saved = scores[course][hole];
    const hcp = handicapFor(course, hole);
    const r = resolveLayoutHole(course, hole);
    const maxH = layoutHoleCount(course);
    scoreEntry.hidden = false;
    scoreHint.hidden = true;
    scoreKicker.textContent = layoutMeta(course).label + (r.nine ? " · " + (COURSE_NAMES[r.nine] || r.nine) : "");
    scoreHole.textContent =
      "Hole " +
      hole +
      (par ? " · Par " + par : "") +
      (hcp != null ? " · Hcp " + hcp : "") +
      (scoreCollapsed && saved != null ? " · " + saved : "");
    if (scorePlays) scorePlays.textContent = playsLine(course, hole);
    if (scoreRoll) scoreRoll.textContent = puttRead || rollPhrase(r.nine, r.nineHole);
    scoreInput.value = saved == null ? "" : String(saved);
    scoreNext.disabled = hole >= maxH;
    scoreNext.textContent = hole >= maxH ? "Last hole" : "Next hole";
    scoreHeard.textContent =
      saved == null
        ? "Say the strokes, or type them."
        : saved + (saved === 1 ? " stroke saved." : " strokes saved.");
    scoreEntry.classList.toggle("is-collapsed", scoreCollapsed);
    scoreCollapse.textContent = scoreCollapsed ? "Score" : "Hide";
    scoreCollapse.setAttribute("aria-expanded", scoreCollapsed ? "false" : "true");
    // Prefer scrolling the active hole chip into view so Out/In both stay reachable on phones.
    const activeBtn =
      (layoutHoleButtons && layoutHoleButtons[hole]) ||
      (holeButtons[course] && holeButtons[course][hole]);
    if (activeBtn && typeof activeBtn.scrollIntoView === "function") {
      activeBtn.scrollIntoView({ block: "nearest", inline: "nearest" });
    } else if (!scoreCollapsed) {
      scoreEntry.scrollIntoView({ block: "nearest" });
    }
  }

  function setScoreCollapsed(collapsed) {
    scoreCollapsed = collapsed;
    if (collapsed) stopListening();
    if (selectedHole) {
      const r = resolveLayoutHole(selectedHole.course, selectedHole.hole);
      const layer = holeIndex[r.nine] && holeIndex[r.nine][r.nineHole];
      if (layer && collapsed) layer.closePopup();
    }
    showScoreEntry();
  }

  function setScore(course, hole, strokes) {
    if (!scores[course]) scores[course] = {};
    if (strokes == null) delete scores[course][hole];
    else scores[course][hole] = strokes;
    saveScores();
    paintScore(course, hole);
    renderTotals(course);
    if (selectedHole && selectedHole.course === course && selectedHole.hole === hole) {
      const shown = strokes == null ? "" : String(strokes);
      if (scoreInput.value !== shown) scoreInput.value = shown;
    }
    refreshHolePopup(course, hole);
    // Competition board only updates when hole posts reach the Durable Object.
    // Previously syncCompetitionScore existed but was never called from setScore,
    // so join + local hole entry left the flight empty (thru stayed 0 / missing).
    syncCompetitionScore(course, hole, strokes);
  }

  function commitTypedScore() {
    if (!selectedHole) return;
    const raw = scoreInput.value.trim();
    if (raw === "") {
      setScore(selectedHole.course, selectedHole.hole, null);
      scoreHeard.textContent = "Score cleared. Say or type the strokes.";
      return;
    }
    const strokes = OUScore.clampStrokes(raw);
    if (strokes == null) {
      const saved = scores[selectedHole.course][selectedHole.hole];
      scoreInput.value = saved == null ? "" : String(saved);
      scoreHeard.textContent = "Enter 1 to 20 strokes.";
      return;
    }
    setScore(selectedHole.course, selectedHole.hole, strokes);
    scoreHeard.textContent =
      strokes + (strokes === 1 ? " stroke saved." : " strokes saved.");
  }

  function bumpScore(delta) {
    if (!selectedHole) return;
    const course = selectedHole.course;
    const hole = selectedHole.hole;
    if (!scores[course]) scores[course] = {};
    if (!pars[course]) pars[course] = {};
    const current = scores[course][hole];
    // Empty hole: + and − both seed at par, then further presses ±1 from there.
    let next = current == null ? pars[course][hole] || 4 : current + delta;
    next = OUScore.clampStrokes(next);
    if (next == null) return;
    setScore(course, hole, next);
    scoreHeard.textContent =
      next + (next === 1 ? " stroke saved." : " strokes saved.");
  }

  function clearCourse(course) {
    const name = layoutMeta(course).label || COURSE_NAMES[course] || course;
    if (!window.confirm("Clear all " + name + " scores?")) return;
    const maxH = layoutHoleCount(course);
    const had = scores[course] || {};
    scores[course] = {};
    saveScores();
    for (let n = 1; n <= maxH; n += 1) paintScore(course, n);
    ninesInLayout(course).forEach((nine) => {
      for (let n = 1; n <= 9; n += 1) refreshHolePopup(nine, n);
    });
    renderTotals(course);
    if (selectedHole && selectedHole.course === course) showScoreEntry();
    // Clear matching competition holes so the board does not keep stale thru/gross.
    for (let n = 1; n <= maxH; n += 1) {
      if (had[n] != null) syncCompetitionScore(course, n, null);
    }
  }

  function speechCtor() {
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }

  function prepareMic() {
    if (speechCtor()) return;
    scoreMic.disabled = true;
    scoreMic.textContent = "No mic";
    scoreMic.title = "This browser cannot hear a score. Type the strokes.";
  }

  function stopListening() {
    if (!recognition) return;
    try {
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      recognition.abort();
    } catch (err) {
      /* already stopped */
    }
    listening = false;
    scoreMic.classList.remove("listening");
    scoreMic.setAttribute("aria-pressed", "false");
    if (!scoreMic.disabled) scoreMic.textContent = "Say score";
  }

  function listenForScore() {
    const Ctor = speechCtor();
    if (!Ctor || !selectedHole) return;
    if (listening) {
      stopListening();
      scoreHeard.textContent = "Stopped. Say the strokes, or type them.";
      return;
    }
    const course = selectedHole.course;
    const hole = selectedHole.hole;
    const par = pars[course][hole];
    recognition = new Ctor();
    recognition.lang = "en-US";
    recognition.interimResults = true;
    recognition.maxAlternatives = 4;
    recognition.continuous = false;

    recognition.onstart = () => {
      listening = true;
      scoreMic.classList.add("listening");
      scoreMic.setAttribute("aria-pressed", "true");
      scoreMic.textContent = "Listening";
      scoreHeard.textContent = "Listening… say the strokes, like 5, or bogey.";
    };

    recognition.onresult = (event) => {
      let interim = "";
      let finalText = "";
      const finals = [];
      for (let i = 0; i < event.results.length; i += 1) {
        const piece = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalText += piece;
          for (let a = 0; a < event.results[i].length; a += 1) {
            finals.push(event.results[i][a].transcript);
          }
        } else {
          interim += piece;
        }
      }
      if (!finalText.trim()) {
        scoreHeard.textContent = interim.trim()
          ? "Hearing “" + interim.trim() + "”…"
          : "Listening…";
        return;
      }
      const heard = (finals[0] || finalText).trim();
      let strokes = null;
      const candidates = finals.length ? finals : [finalText];
      for (let i = 0; i < candidates.length; i += 1) {
        strokes = OUScore.parseSpokenScore(candidates[i], par);
        if (strokes != null) break;
      }
      if (strokes == null) {
        scoreHeard.textContent = heard
          ? "Heard “" + heard + "”. Say a number of strokes, or type it."
          : "Didn't catch that. Type the strokes.";
        return;
      }
      if (!selectedHole || selectedHole.course !== course || selectedHole.hole !== hole) return;
      setScore(course, hole, strokes);
      scoreHeard.textContent = "Heard “" + heard + "”. Saved " + strokes + ".";
    };

    recognition.onerror = (event) => {
      if (!event || event.error === "aborted") return;
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        scoreHeard.textContent =
          "Microphone is blocked. Type the strokes, or allow the mic for this site.";
      } else if (event.error === "no-speech") {
        scoreHeard.textContent = "Didn't hear a score. Try again, or type the strokes.";
      } else {
        scoreHeard.textContent = "Couldn't use the microphone. Type the strokes.";
      }
    };

    recognition.onend = () => {
      listening = false;
      scoreMic.classList.remove("listening");
      scoreMic.setAttribute("aria-pressed", "false");
      if (!scoreMic.disabled) scoreMic.textContent = "Say score";
    };

    try {
      recognition.start();
    } catch (err) {
      listening = false;
      scoreHeard.textContent = "Couldn't start listening. Type the strokes.";
    }
  }

  togHoles.addEventListener("change", applyToggles);
  togPaths.addEventListener("change", applyToggles);
  togFairways.addEventListener("change", applyToggles);
  btnLocate.addEventListener("click", () => startGps(true));
  btnFly.addEventListener("click", flyOver);
  if (btnVideo) btnVideo.addEventListener("click", playHoleVideo);
  if (holeVideo) {
    holeVideo.addEventListener("pause", () => {
      if (activeTeeId() !== "blue") holeVoice.pause();
    });
    holeVideo.addEventListener("play", () => {
      if (activeTeeId() === "blue") return;
      if (!holeVoice.src || holeVoice.ended) return;
      holeVoice.play().catch(() => {});
    });
    holeVideo.addEventListener("volumechange", () => {
      // Blue narration lives on the video track; other tees use holeVoice.
      if (activeTeeId() === "blue") return;
      holeVoice.volume = holeVideo.volume;
      // Do not copy video.muted onto voice — video stays muted for non-blue tees.
    });
  }
  if (videoClose) videoClose.addEventListener("click", closeHoleVideo);
  if (videoModal) {
    videoModal.addEventListener("click", (event) => {
      if (event.target === videoModal) closeHoleVideo();
    });
  }
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeHoleVideo();
  });
  btnCenter.addEventListener("click", () => {
    markTarget = null;
    updateYardageHud();
  });
  btnReset.addEventListener("click", clearHoleSelection);
  if (btnBreaks) btnBreaks.addEventListener("click", zoomGreenBreak);
  scoreMinus.addEventListener("click", () => bumpScore(-1));
  scorePlus.addEventListener("click", () => bumpScore(1));
  scoreInput.addEventListener("input", () => {
    if (!selectedHole) return;
    const raw = scoreInput.value.trim();
    if (raw === "") {
      setScore(selectedHole.course, selectedHole.hole, null);
      return;
    }
    const strokes = OUScore.clampStrokes(raw);
    if (strokes == null) return;
    setScore(selectedHole.course, selectedHole.hole, strokes);
    scoreHeard.textContent =
      strokes + (strokes === 1 ? " stroke saved." : " strokes saved.");
  });
  scoreInput.addEventListener("blur", commitTypedScore);
  scoreMic.addEventListener("click", listenForScore);
  scoreCollapse.addEventListener("click", () => setScoreCollapsed(!scoreCollapsed));
  scoreNext.addEventListener("click", () => {
    if (!selectedHole) return;
    const maxH = layoutHoleCount(selectedHole.course);
    if (selectedHole.hole >= maxH) return;
    focusHole(selectedHole.course, selectedHole.hole + 1);
  });
  const clearActive = document.getElementById("clear-active");
  if (clearActive) clearActive.addEventListener("click", () => clearCourse(COURSE));
  const saveActive = document.getElementById("save-active");
  if (saveActive) {
    saveActive.addEventListener("click", () => {
      saveCourseScore(COURSE).catch(() => {});
    });
  }
  const roundSelect = document.getElementById("round-select");
  if (roundSelect) {
    roundSelect.value = ROUND;
    roundSelect.addEventListener("change", () => {
      ROUND = roundSelect.value === "18" ? "18" : "9";
      try { localStorage.setItem(ROUND_KEY, ROUND); } catch (e) {}
      fillLayoutSelect();
      try { localStorage.setItem(COURSE_KEY, COURSE); } catch (e) {}
      showActiveCourse();
      applyCardChoices();
    });
  }
  const courseSelect = document.getElementById("course-select");
  if (courseSelect) {
    fillLayoutSelect();
    courseSelect.addEventListener("change", () => {
      COURSE = courseSelect.value;
      try { localStorage.setItem(COURSE_KEY, COURSE); } catch (e) {}
      showActiveCourse();
      applyCardChoices();
      syncCompetitionCourse(COURSE);
    });
  }
  if (teeSelect) {
    teeSelect.value = teeId;
    teeSelect.addEventListener("change", () => {
      refreshBrandSub();
      if (TEE_IDS.indexOf(teeSelect.value) === -1) return;
      teeId = teeSelect.value;
      applyCardChoices();
      if (videoModal && !videoModal.hidden) playSelectedVoice();
      syncCompetitionTee(teeId);
    });
  }
  if (hcpSelect) {
    hcpSelect.value = hcpSet;
    hcpSelect.addEventListener("change", () => {
      hcpSet = hcpSelect.value === "women" ? "women" : "men";
      applyCardChoices();
    });
  }

  setPlayingCourse();

const competeEnabled =
    typeof CH_COMPETITION_ENABLED === "undefined" ? true : CH_COMPETITION_ENABLED === true;
  const compete =
    competeEnabled && typeof OUCompetition !== "undefined" ? OUCompetition : null;
  const competeBanner = document.getElementById("compete-banner");
  const competeBannerTitle = document.getElementById("compete-banner-title");
  const competeBannerSub = document.getElementById("compete-banner-sub");
  const competeJoinBtn = document.getElementById("compete-join-btn");
  const competeBoardBtn = document.getElementById("compete-board-btn");
  const competeJoinModal = document.getElementById("compete-join-modal");
  const competeJoinClose = document.getElementById("compete-join-close");
  const competeJoinForm = document.getElementById("compete-join-form");
  const competeJoinError = document.getElementById("compete-join-error");
  const competeJoinTitle = document.getElementById("compete-join-title");
  const competeJoinNote = document.getElementById("compete-join-note");
  const competeJoinSubmit = document.getElementById("compete-join-submit");
  const competeJoinLeave = document.getElementById("compete-join-leave");
  const competeNick = document.getElementById("compete-nick");
  const competeTee = document.getElementById("compete-tee");
  const competeDivision = document.getElementById("compete-division");
  const competeLayout = document.getElementById("compete-layout");
  const competeBoardModal = document.getElementById("compete-board-modal");
  const competeBoardClose = document.getElementById("compete-board-close");
  const competeBoardBody = document.getElementById("compete-board-body");
  const competeLeaveBtn = document.getElementById("compete-leave-btn");
  const competeCourseFilters = document.getElementById("compete-course-filters");
  const competeTvCourseFilters = document.getElementById("compete-tv-course-filters");
  const competeTeeFilters = document.getElementById("compete-tee-filters");
  const competeTvTeeFilters = document.getElementById("compete-tv-tee-filters");
  const competeTv = document.getElementById("compete-tv");
  const competeTvBody = document.getElementById("compete-tv-body");
  const competeTvDay = document.getElementById("compete-tv-day");
  let competeBoard = null;
  /** null = unset; "" = All courses/tees mixed; else id */
  let competeCourseFilter = null;
  let competeTeeFilter = null;
  let competeDivFilter = "";
  let competeLive = null;
  let competeTvLive = null;
  let competeBoardPollTimer = null;
  const COMPETE_BOARD_POLL_MS = 4000;

  if (!competeEnabled) {
    if (competeBanner) competeBanner.hidden = true;
    if (competeJoinModal) competeJoinModal.hidden = true;
    if (competeBoardModal) competeBoardModal.hidden = true;
    if (competeTv) competeTv.hidden = true;
    document.body.classList.remove("compete-tv-on");
  }

  function defaultCompeteTee() {
    const session = compete ? compete.loadSession() : null;
    if (session && session.tee && TEE_IDS.indexOf(session.tee) !== -1) return session.tee;
    if (TEE_IDS.indexOf(teeId) !== -1) return teeId;
    return "white";
  }

  function defaultCompeteCourse() {
    const session = compete ? compete.loadSession() : null;
    if (session && LAYOUTS[session.layout]) return session.layout;
    return LAYOUTS[COURSE] ? COURSE : "hill";
  }

  function ensureCompeteTeeFilter() {
    if (competeTeeFilter == null) competeTeeFilter = defaultCompeteTee();
    return competeTeeFilter;
  }

  function ensureCompeteCourseFilter() {
    if (competeCourseFilter == null) competeCourseFilter = defaultCompeteCourse();
    return competeCourseFilter;
  }

  function boardQuery() {
    const tee = ensureCompeteTeeFilter();
    const layout = ensureCompeteCourseFilter();
    return {
      day: compete.todayEastern(),
      tee: tee || undefined,
      layout: layout || undefined,
      division: competeDivFilter || undefined,
    };
  }

  function liveBoardOpts() {
    return {
      tee: ensureCompeteTeeFilter() || "",
      layout: ensureCompeteCourseFilter() || "",
      division: competeDivFilter,
    };
  }

  function courseHasScores(course) {
    const bag = scores[course] || {};
    return Object.keys(bag).some((k) => bag[k] != null);
  }

  function applyPlayerScorecard(layout, tee) {
    if (LAYOUTS[layout]) {
      COURSE = layout;
      ROUND = layoutMeta(layout).holes === 18 ? "18" : "9";
      const rs = document.getElementById("round-select");
      if (rs) rs.value = ROUND;
      fillLayoutSelect();
      showActiveCourse();
      showPlayingCourse(layout);
    }
    if (TEE_IDS.indexOf(tee) !== -1) {
      teeId = tee;
      if (teeSelect) teeSelect.value = tee;
      applyCardChoices();
    }
  }

  /** Returns false if the user cancelled a course switch confirm. */
  function confirmSwitchScorecard(layout, tee) {
    const sameCourse = layout === COURSE;
    const sameTee = tee === teeId;
    if (sameCourse && sameTee) return true;
    if (!sameCourse && courseHasScores(COURSE)) {
      const label =
        (layoutMeta(layout).label || COURSE_NAMES[layout] || layout) + " · " + (teeName(tee) || tee);
      if (!window.confirm("Switch scorecard to " + label + "?")) return false;
    }
    applyPlayerScorecard(layout, tee);
    return true;
  }

  function syncJoinFormToPlayerUi() {
    if (!competeLayout || !competeTee) return;
    const layout = competeLayout.value || COURSE;
    const tee = competeTee.value || teeId;
    const prevLayout = COURSE;
    const prevTee = teeId;
    if (!confirmSwitchScorecard(layout, tee)) {
      competeLayout.value = LAYOUTS[prevLayout] ? prevLayout : "hill";
      if (TEE_IDS.indexOf(prevTee) !== -1) competeTee.value = prevTee;
    }
  }

  function paintBoardFromCompete(data, fallbackLayout, fallbackTee) {
    if (!data || !data.board) return;
    const session = compete ? compete.loadSession() : null;
    const tee = (session && session.tee) || fallbackTee || "";
    const layout = (session && session.layout) || fallbackLayout || "";
    if (tee) competeTeeFilter = tee;
    if (layout) competeCourseFilter = layout;
    paintBoardFilterChips();
    paintCompetitionBoard(data.board);
  }

  function syncCompetitionScore(course, hole, strokes) {
    if (!competeEnabled || !compete) return;
    const session = compete.loadSession();
    if (!session) return;

    const post = () =>
      compete
        .postScore(hole, strokes)
        .then((data) => paintBoardFromCompete(data, course, session.tee))
        .catch(() => {
          /* offline / not deployed — local scores still work */
        });

    // Layout id on the scorecard must match the flight the player joined.
    // If they switched nines locally, push profile first — otherwise the old
    // guard dropped the hole post and the board stayed empty for that flight.
    if (session.layout !== course) {
      if (!LAYOUTS[course]) return;
      syncCompetitionProfile({ layout: course }).then(post).catch(() => {});
      return;
    }
    post();
  }

  function syncCompetitionProfile(patch) {
    if (!competeEnabled || !compete) return Promise.resolve(null);
    const session = compete.loadSession();
    if (!session) return Promise.resolve(null);
    const next = Object.assign(
      {
        tee: session.tee || teeId,
        layout: session.layout || COURSE,
        division: session.division || "open",
      },
      patch || {}
    );
    if (
      next.tee === session.tee &&
      next.layout === session.layout &&
      next.division === session.division
    ) {
      return Promise.resolve(null);
    }
    return compete
      .updateProfile(next)
      .then((data) => {
        if (next.tee) competeTeeFilter = next.tee;
        if (next.layout) competeCourseFilter = next.layout;
        paintBoardFilterChips();
        refreshCompeteBanner();
        if (data && data.board) paintCompetitionBoard(data.board);
        reconnectCompeteLive();
        return data;
      })
      .catch(() => {
        /* local UI still changed; board sync retries on next score */
        return null;
      });
  }

  function syncCompetitionTee(nextTee) {
    syncCompetitionProfile({ tee: nextTee });
  }

  function syncCompetitionCourse(nextLayout) {
    syncCompetitionProfile({ layout: nextLayout });
  }

  function filterBoardLocally(board) {
    const tee = ensureCompeteTeeFilter();
    const layout = ensureCompeteCourseFilter();
    let rows = (board && board.standings) || [];
    if (layout) rows = rows.filter((s) => s.layout === layout);
    if (tee) rows = rows.filter((s) => s.tee === tee);
    if (competeDivFilter) rows = rows.filter((s) => s.division === competeDivFilter);
    rows = rows.map((s, i) => Object.assign({}, s, { rank: i + 1 }));
    const mixedTees = !tee;
    const mixedCourses = !layout;
    const teePart = mixedTees ? "All tees · mixed" : compete.teeLabel(tee) + " tees";
    const coursePart = mixedCourses
      ? "All courses · mixed"
      : compete.courseLabel(layout);
    let flightLabel = coursePart + " · " + teePart;
    if (mixedTees || mixedCourses) flightLabel += " (not apples-to-apples)";
    return Object.assign({}, board, {
      standings: rows,
      teeFilter: tee || "all",
      layoutFilter: layout || "all",
      mixedTees,
      mixedCourses,
      flightLabel,
      divisionFilter: competeDivFilter || "all",
    });
  }

  function paintCompetitionBoard(board) {
    if (!compete) return;
    competeBoard = board;
    const view = filterBoardLocally(board);
    const html = compete.renderStandingsHtml(view, {
      deviceToken: compete.deviceToken(),
    });
    if (competeBoardBody && competeBoardModal && !competeBoardModal.hidden) {
      competeBoardBody.innerHTML = html;
    }
    if (competeTv && !competeTv.hidden && competeTvBody) {
      competeTvBody.innerHTML = html;
      if (competeTvDay) competeTvDay.textContent = board.day || compete.todayEastern();
    }
  }

  function paintCourseFilterChips() {
    if (!compete) return;
    ensureCompeteCourseFilter();
    const courses = Object.keys(LAYOUTS).map((id) => ({
      id,
      label: layoutMeta(id).label,
    }));
    const make = (host) => {
      if (!host) return;
      const bits = courses
        .map((c) => {
          const on = competeCourseFilter === c.id;
          return (
            '<button type="button" class="compete-filter compete-course-filter' +
            (on ? " is-on" : "") +
            '" data-layout="' +
            c.id +
            '" aria-selected="' +
            (on ? "true" : "false") +
            '">' +
            c.label +
            "</button>"
          );
        })
        .join("");
      const allOn = competeCourseFilter === "";
      host.innerHTML =
        bits +
        '<button type="button" class="compete-filter compete-course-filter' +
        (allOn ? " is-on" : "") +
        '" data-layout="" aria-selected="' +
        (allOn ? "true" : "false") +
        '">All layouts · mixed</button>';
      host.querySelectorAll(".compete-course-filter").forEach((btn) => {
        btn.addEventListener("click", () => {
          const raw = btn.getAttribute("data-layout");
          competeCourseFilter = raw == null ? "" : raw;
          paintBoardFilterChips();
          reloadCompeteBoard();
        });
      });
    };
    make(competeCourseFilters);
    make(competeTvCourseFilters);
  }

  function paintTeeFilterChips() {
    if (!compete) return;
    ensureCompeteTeeFilter();
    const make = (host) => {
      if (!host) return;
      const bits = compete
        .tees()
        .map((t) => {
          const on = competeTeeFilter === t.id;
          return (
            '<button type="button" class="compete-filter compete-tee-filter' +
            (on ? " is-on" : "") +
            '" data-tee="' +
            t.id +
            '" aria-selected="' +
            (on ? "true" : "false") +
            '">' +
            t.label +
            "</button>"
          );
        })
        .join("");
      const allOn = competeTeeFilter === "";
      host.innerHTML =
        bits +
        '<button type="button" class="compete-filter compete-tee-filter' +
        (allOn ? " is-on" : "") +
        '" data-tee="" aria-selected="' +
        (allOn ? "true" : "false") +
        '">All tees · mixed</button>';
      host.querySelectorAll(".compete-tee-filter").forEach((btn) => {
        btn.addEventListener("click", () => {
          const raw = btn.getAttribute("data-tee");
          competeTeeFilter = raw == null ? "" : raw;
          paintBoardFilterChips();
          reloadCompeteBoard();
        });
      });
    };
    make(competeTeeFilters);
    make(competeTvTeeFilters);
  }

  function paintBoardFilterChips() {
    paintCourseFilterChips();
    paintTeeFilterChips();
  }

  function stopCompeteBoardPoll() {
    if (competeBoardPollTimer) {
      clearInterval(competeBoardPollTimer);
      competeBoardPollTimer = null;
    }
  }

  function boardViewOpen() {
    const modalOpen = competeBoardModal && !competeBoardModal.hidden;
    const tvOpen = competeTv && !competeTv.hidden;
    return !!(modalOpen || tvOpen);
  }

  /** HTTP poll while Board/TV is open — covers WS drops and SW-stale fetches. */
  function startCompeteBoardPoll() {
    stopCompeteBoardPoll();
    if (!compete || !boardViewOpen()) return;
    competeBoardPollTimer = setInterval(() => {
      if (!boardViewOpen()) {
        stopCompeteBoardPoll();
        return;
      }
      compete
        .fetchBoard(boardQuery())
        .then((board) => {
          if (board) paintCompetitionBoard(board);
        })
        .catch(() => {
          /* keep last paint; WS may still deliver */
        });
    }, COMPETE_BOARD_POLL_MS);
  }

  function reconnectCompeteLive() {
    const liveOpts = liveBoardOpts();
    if (competeLive) {
      competeLive.close();
      competeLive = compete.connectBoard(paintCompetitionBoard, liveOpts);
    }
    if (competeTvLive) {
      competeTvLive.close();
      competeTvLive = compete.connectBoard(paintCompetitionBoard, liveOpts);
    }
    if (boardViewOpen()) startCompeteBoardPoll();
  }

  function reloadCompeteBoard() {
    if (!compete) return;
    compete
      .fetchBoard(boardQuery())
      .then(paintCompetitionBoard)
      .catch(() => {
        if (competeBoard) paintCompetitionBoard(competeBoard);
      });
    reconnectCompeteLive();
  }

  function refreshCompeteBanner() {
    if (!competeEnabled || !compete || !competeBanner) return;
    competeBanner.hidden = false;
    const session = compete.loadSession();
    if (session) {
      competeBannerTitle.textContent = session.nickname + " · on the board";
      competeBannerSub.textContent =
        compete.teeLabel(session.tee || teeId) +
        " tees · " +
        compete.divisionLabel(session.division) +
        " · " +
        compete.courseLabel(session.layout) +
        " · Gross · Unofficial";
      competeJoinBtn.textContent = "Edit";
      if (competeLeaveBtn) competeLeaveBtn.hidden = false;
    } else {
      competeBannerTitle.textContent = "Join today’s board";
      competeBannerSub.textContent =
        "Optional live leaderboard — flights by tee set on this same course QR.";
      competeJoinBtn.textContent = "Join";
      if (competeLeaveBtn) competeLeaveBtn.hidden = true;
    }
  }

  function openCompeteJoin() {
    if (!competeEnabled || !competeJoinModal) return;
    const session = compete ? compete.loadSession() : null;
    const editing = !!session;
    if (competeNick) competeNick.value = session ? session.nickname : "";
    if (competeTee) competeTee.value = session && session.tee ? session.tee : teeId;
    if (competeDivision) competeDivision.value = session ? session.division : "open";
    if (competeLayout) {
      competeLayout.value = session
        ? session.layout
        : LAYOUTS[COURSE]
          ? COURSE
          : "hill";
    }
    if (competeJoinTitle) {
      competeJoinTitle.textContent = editing
        ? "Edit today’s competition"
        : "Join today’s competition";
    }
    if (competeJoinNote) {
      competeJoinNote.innerHTML = editing
        ? "Update nickname, course, tee, or division. Leave board removes you from today’s leaderboard — your local scorecard stays on this phone."
        : "Gross · Unofficial · Flights are by <strong>tee set</strong> first. Division is optional. Same course QR (not the outing app).";
    }
    if (competeJoinSubmit) {
      competeJoinSubmit.textContent = editing ? "Save changes" : "Join board";
    }
    if (competeJoinLeave) competeJoinLeave.hidden = !editing;
    if (competeJoinError) {
      competeJoinError.hidden = true;
      competeJoinError.textContent = "";
    }
    competeJoinModal.hidden = false;
  }

  function closeCompeteJoin() {
    if (competeJoinModal) competeJoinModal.hidden = true;
  }

  /** Opt out of today’s board. Keeps local scorecard; clears competition session only. */
  function leaveCompetitionBoard() {
    if (!compete) return;
    if (
      !window.confirm(
        "Leave today’s competition board?\n\nYou’ll be removed from the live leaderboard. Your hole scores stay on this phone."
      )
    ) {
      return;
    }
    const leaveBtn = competeJoinLeave;
    const boardLeaveBtn = competeLeaveBtn;
    if (leaveBtn) leaveBtn.disabled = true;
    if (boardLeaveBtn) boardLeaveBtn.disabled = true;
    compete
      .leave()
      .then((data) => {
        refreshCompeteBanner();
        closeCompeteJoin();
        if (data && data.board) paintCompetitionBoard(data.board);
        else if (competeBoardBody && competeBoardModal && !competeBoardModal.hidden) {
          reloadCompeteBoard();
        }
      })
      .catch((err) => {
        if (competeJoinError && competeJoinModal && !competeJoinModal.hidden) {
          competeJoinError.hidden = false;
          competeJoinError.textContent =
            (err && err.message) || "Could not leave. Try again.";
        }
        refreshCompeteBanner();
      })
      .finally(() => {
        if (leaveBtn) leaveBtn.disabled = false;
        if (boardLeaveBtn) boardLeaveBtn.disabled = false;
      });
  }

  /**
   * Local hole bag for competition sync. Prefer the active scorecard layout;
   * fall back to orphan nine bags when an 18-hole layout was chosen after scoring a nine.
   */
  function localCompeteScoreBag(layout) {
    const id = layout && LAYOUTS[layout] ? layout : COURSE;
    const bag = scores[id] || {};
    if (Object.keys(bag).some((k) => bag[k] != null)) return bag;
    const meta = layoutMeta(id);
    if (meta.holes === 9 && meta.front && scores[meta.front]) {
      return scores[meta.front] || {};
    }
    if (meta.holes === 18 && meta.front && meta.back) {
      const out = {};
      const front = scores[meta.front] || {};
      const back = scores[meta.back] || {};
      for (let n = 1; n <= 9; n += 1) {
        if (front[n] != null) out[n] = front[n];
      }
      for (let n = 1; n <= 9; n += 1) {
        if (back[n] != null) out[n + 9] = back[n];
      }
      return out;
    }
    return bag;
  }

  /**
   * Same persistence path Edit→Save uses: align tee/layout/division to the card,
   * then bulk-push every local hole to the Durable Object immediately.
   */
  function pushAllLocalCompeteScores() {
    if (!competeEnabled || !compete) return Promise.resolve(null);
    const session = compete.loadSession();
    if (!session) return Promise.resolve(null);

    const layout = LAYOUTS[COURSE] ? COURSE : session.layout;
    const tee = TEE_IDS.indexOf(teeId) !== -1 ? teeId : session.tee;
    const division = session.division || "open";
    const entries = compete.scoresPayload(localCompeteScoreBag(layout));

    const ensureProfile = () => {
      if (
        session.layout === layout &&
        session.tee === tee &&
        (session.division || "open") === division
      ) {
        return Promise.resolve(null);
      }
      return syncCompetitionProfile({ layout, tee, division });
    };

    const postSequential = () => {
      let last = null;
      return entries
        .reduce(
          (chain, entry) =>
            chain.then(() =>
              compete.postScore(entry.hole, entry.strokes).then((data) => {
                last = data;
                return data;
              })
            ),
          Promise.resolve(null)
        )
        .then(() => last);
    };

    return ensureProfile()
      .then(() => {
        if (!entries.length) return null;
        // Prefer bulk /scores (same seed as Edit→Save); fall back to per-hole posts
        // when the Worker has not been redeployed with that route yet.
        if (typeof compete.syncScores === "function") {
          return compete.syncScores(entries).catch(() => postSequential());
        }
        return postSequential();
      })
      .then((data) => {
        if (layout) competeCourseFilter = layout;
        if (tee) competeTeeFilter = tee;
        paintBoardFilterChips();
        if (data && data.board) paintCompetitionBoard(data.board);
        return data;
      })
      .catch(() => null);
  }

  /** @deprecated use pushAllLocalCompeteScores */
  function resyncLocalScoresToCompete() {
    return pushAllLocalCompeteScores();
  }

  function openCompeteBoard(preloadedBoard) {
    if (!competeEnabled || !compete || !competeBoardModal) return;
    competeBoardModal.hidden = false;
    const session = compete.loadSession();
    if (competeLeaveBtn) competeLeaveBtn.hidden = !session;
    // Prefer the joined player's own flight so a copper join is not hidden
    // behind a leftover white/copper chip from a prior visit.
    // Also prefer the active scorecard when it differs — Board reopen syncs to it.
    const flightLayout =
      (LAYOUTS[COURSE] && COURSE) ||
      (session && session.layout && LAYOUTS[session.layout] ? session.layout : null);
    const flightTee =
      (TEE_IDS.indexOf(teeId) !== -1 && teeId) ||
      (session && session.tee && TEE_IDS.indexOf(session.tee) !== -1 ? session.tee : null);
    if (flightLayout) competeCourseFilter = flightLayout;
    else ensureCompeteCourseFilter();
    if (flightTee) competeTeeFilter = flightTee;
    else ensureCompeteTeeFilter();
    paintBoardFilterChips();
    // Paint join response immediately (modal is now open — paintCompetitionBoard writes DOM).
    if (preloadedBoard) paintCompetitionBoard(preloadedBoard);
    const showBoard = (board) => {
      if (board) paintCompetitionBoard(board);
    };
    // Bulk-push local holes on every Board open (Join alone used to leave thru empty
    // until the user opened Edit and hit Save changes).
    pushAllLocalCompeteScores()
      .then((data) => {
        if (data && data.board) {
          showBoard(data.board);
          return null;
        }
        return compete.fetchBoard(boardQuery());
      })
      .then((board) => {
        if (board) showBoard(board);
      })
      .catch(() => {
        if (competeBoardBody) {
          competeBoardBody.innerHTML =
            '<p class="compete-empty">Board unavailable. Redeploy the course Worker with Competition bindings.</p>';
        }
      });
    if (competeLive) competeLive.close();
    competeLive = compete.connectBoard(paintCompetitionBoard, liveBoardOpts());
    startCompeteBoardPoll();
  }

  function closeCompeteBoard() {
    if (competeBoardModal) competeBoardModal.hidden = true;
    if (competeLive) {
      competeLive.close();
      competeLive = null;
    }
    // Keep polling if clubhouse TV is still up; otherwise stop.
    if (competeTv && !competeTv.hidden) startCompeteBoardPoll();
    else stopCompeteBoardPoll();
  }

  function enterCompeteTv() {
    if (!competeEnabled || !compete || !competeTv) return;
    document.body.classList.add("compete-tv-on");
    competeTv.hidden = false;
    if (competeTvDay) competeTvDay.textContent = compete.todayEastern();
    ensureCompeteCourseFilter();
    ensureCompeteTeeFilter();
    paintBoardFilterChips();
    compete
      .fetchBoard(boardQuery())
      .then(paintCompetitionBoard)
      .catch(() => {
        if (competeTvBody) {
          competeTvBody.innerHTML =
            '<p class="compete-empty">Live board unavailable until the Worker is redeployed.</p>';
        }
      });
    if (competeTvLive) competeTvLive.close();
    competeTvLive = compete.connectBoard(paintCompetitionBoard, liveBoardOpts());
    startCompeteBoardPoll();
  }

  if (compete) {
    ensureCompeteCourseFilter();
    ensureCompeteTeeFilter();
    paintBoardFilterChips();
    refreshCompeteBanner();
    if (compete.isBoardMode()) enterCompeteTv();
    else if (compete.wantsJoinSheet()) openCompeteJoin();

    if (competeJoinBtn) competeJoinBtn.addEventListener("click", openCompeteJoin);
    if (competeBoardBtn) competeBoardBtn.addEventListener("click", openCompeteBoard);
    if (competeJoinClose) competeJoinClose.addEventListener("click", closeCompeteJoin);
    if (competeBoardClose) competeBoardClose.addEventListener("click", closeCompeteBoard);
    if (competeJoinModal) {
      competeJoinModal.addEventListener("click", (event) => {
        if (event.target === competeJoinModal) closeCompeteJoin();
      });
    }
    if (competeBoardModal) {
      competeBoardModal.addEventListener("click", (event) => {
        if (event.target === competeBoardModal) closeCompeteBoard();
      });
    }
    if (competeLayout) {
      competeLayout.addEventListener("change", syncJoinFormToPlayerUi);
    }
    if (competeTee) {
      competeTee.addEventListener("change", syncJoinFormToPlayerUi);
    }
    if (competeJoinForm) {
      competeJoinForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const nickname = (competeNick && competeNick.value) || "";
        const tee = (competeTee && competeTee.value) || teeId;
        const division = (competeDivision && competeDivision.value) || "open";
        const layout = (competeLayout && competeLayout.value) || "hill";
        if (!confirmSwitchScorecard(layout, tee)) return;
        // After confirm, COURSE/teeId match the join flight — collect from that bag
        // (and nine fallbacks) so Join seeds the same holes Edit→Save would.
        const scoreLayout = LAYOUTS[COURSE] ? COURSE : layout;
        const scoreList = compete.scoresPayload(localCompeteScoreBag(scoreLayout));
        const submitBtn = competeJoinSubmit || competeJoinForm.querySelector("button[type=submit]");
        if (submitBtn) submitBtn.disabled = true;
        compete
          .join({
            nickname,
            tee,
            division,
            layout: scoreLayout,
            scores: scoreList,
          })
          .then((data) => {
            // Join already confirmed scorecard switch; keep UI in sync.
            applyPlayerScorecard(scoreLayout, tee);
            competeCourseFilter = scoreLayout;
            competeTeeFilter = tee;
            paintBoardFilterChips();
            refreshCompeteBanner();
            closeCompeteJoin();
            // Edit→Save is also join()+scores; force the same bulk push so Join
            // never leaves thru empty when holes were already on the card.
            return pushAllLocalCompeteScores().then((synced) => ({
              join: data,
              synced,
            }));
          })
          .then((pack) => {
            const board =
              (pack.synced && pack.synced.board) ||
              (pack.join && pack.join.board) ||
              null;
            openCompeteBoard(board);
          })
          .catch((err) => {
            if (competeJoinError) {
              competeJoinError.hidden = false;
              competeJoinError.textContent =
                (err && err.message) || "Could not join. Try again after deploy.";
            }
          })
          .finally(() => {
            if (submitBtn) submitBtn.disabled = false;
          });
      });
    }
    if (competeJoinLeave) {
      competeJoinLeave.addEventListener("click", leaveCompetitionBoard);
    }
    if (competeLeaveBtn) {
      competeLeaveBtn.addEventListener("click", leaveCompetitionBoard);
    }
    document.querySelectorAll(".compete-div-filter").forEach((btn) => {
      btn.addEventListener("click", () => {
        competeDivFilter = btn.getAttribute("data-division") || "";
        document.querySelectorAll(".compete-div-filter").forEach((b) => {
          const on = b === btn;
          b.classList.toggle("is-on", on);
          b.setAttribute("aria-selected", on ? "true" : "false");
        });
        reloadCompeteBoard();
      });
    });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      if (competeJoinModal && !competeJoinModal.hidden) closeCompeteJoin();
      else if (competeBoardModal && !competeBoardModal.hidden) closeCompeteBoard();
    });
  }

  init().catch((err) => {
    console.error(err);
    setGpsStatus("Could not load course map data.", "err");
  });
})();
