// Copper Hills Golf Outing Prototype — Real-time PWA Client (Cloudflare Worker + SQLite Durable Objects)
(function () {
  "use strict";

  const FORMAT_LABELS = {
    scramble: "4-Person Scramble",
    bestball: "Best Ball (Gross)",
    bestball_net: "Best Ball (Net)",
    stroke: "Individual Stroke",
    stableford: "Stableford Points"
  };

  const STATUS_META = {
    setup: { label: "Setup", cls: "pill-warn" },
    live: { label: "Live", cls: "pill-live" },
    locked: { label: "Locked", cls: "pill-danger" },
    published: { label: "Official", cls: "pill-gold" }
  };

  // Red-square / single white W (new path + ?v= busts green dual-WW SW/browser caches)
  const BRAND_MARK_SRC = "/icons/splash-logo.png?v=3";

  // ---- Anonymous device identity (no accounts, no personal info) ----
  function getDeviceToken() {
    let t = localStorage.getItem("ch_outing_device_token");
    if (!t) {
      t = (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}_${Math.random().toString(36).slice(2)}`).slice(0, 48);
      localStorage.setItem("ch_outing_device_token", t);
    }
    return t;
  }

  const DEVICE_TOKEN = getDeviceToken();

  // ---- Client State ----
  const state = {
    view: "lobby", // lobby | group_pick | player | tv | admin | owner | create
    tab: "play",   // play | score | board | auction | more
    adminTab: "overview", // overview | groups | qr | sponsors | auction | audit
    events: [],
    eventCode: "",
    groupId: "",
    holeNum: 1,
    flightFilter: "ALL",
    expandedRowId: null,
    data: null, // server snapshot { event, course, groups, scores, leaderboard, sponsors, auctionItems }
    ws: null,
    wsStatus: "offline", // connecting | live | offline
    reconnectTimer: null,
    pingTimer: null,
    tvRotateTimer: null,
    tvSponsorIdx: 0,
    tvFlightIdx: 0,
    ownerKey: sessionStorage.getItem("ch_outing_owner_key") || "",
    ownerUnlocked: false,
    adminPin: "",
    adminRole: null, // "owner" | "staff" | null
    adminUnlocked: false,
    auditRows: [],
    mapCtrl: null,
    yardage: null,
    online: navigator.onLine
  };

  // ---- Helpers ----
  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function initials(name) {
    const parts = String(name || "WW")
      .replace(/[^A-Za-z0-9 ]/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (!parts.length) return "WW";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }

  function sponsorLogoSrc(s) {
    if (s?.logoUrl) return s.logoUrl;
    if (s?.url) {
      try {
        const host = new URL(s.url).hostname.replace(/^www\./i, "");
        if (host) return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`;
      } catch {}
    }
    return "";
  }

  function renderSponsorBadge(s, extraStyle = "") {
    const src = sponsorLogoSrc(s);
    const fb = esc(initials(s?.name));
    const bg = esc(s?.accent || "#c8a33a");
    if (src) {
      return `<div class="sponsor-monogram" style="background:${bg};${extraStyle}"><img src="${esc(src)}" alt="${esc(s?.name || "")}" data-fallback="${fb}" onerror="this.parentElement.textContent=this.dataset.fallback" /></div>`;
    }
    return `<div class="sponsor-monogram" style="background:${bg};${extraStyle}">${fb}</div>`;
  }

  function resizeLogoFile(file) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith("image/")) {
        reject(new Error("Please choose a PNG, JPG, WebP, or SVG image."));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read image file."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Could not decode image."));
        img.onload = () => {
          const size = 128;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d");
          ctx.clearRect(0, 0, size, size);
          const scale = Math.min((size - 12) / img.width, (size - 12) / img.height);
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          ctx.drawImage(img, Math.round((size - w) / 2), Math.round((size - h) / 2), w, h);
          let out = canvas.toDataURL("image/png");
          if (out.length > 48000) {
            out = canvas.toDataURL("image/jpeg", 0.82);
          }
          resolve(out);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  let toastTimer = null;
  function showToast(msg, isError = false) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.className = isError ? "toast error" : "toast";
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 3200);
  }

  function strokesReceived(hcp, holeHcp) {
    const h = Math.round(Number(hcp) || 0);
    if (h === 0) return 0;
    if (h > 0) return Math.floor(h / 18) + (holeHcp <= h % 18 ? 1 : 0);
    const abs = Math.abs(h);
    const val = Math.floor(abs / 18) + (19 - holeHcp <= abs % 18 ? 1 : 0);
    return val === 0 ? 0 : -val;
  }

  function formatRel(score, par) {
    if (score == null) return "—";
    const d = score - par;
    if (d === 0) return "E";
    return d > 0 ? `+${d}` : String(d);
  }

  function scoreColorClass(score, par) {
    if (score == null) return "";
    if (score < par) return "score-under";
    if (score > par) return "score-over";
    return "score-even";
  }

  function courseHoleCount() {
    const n = state.data?.course?.holes?.length;
    return n === 9 ? 9 : 18;
  }

  function holeOrderForGroup(group) {
    const maxH = courseHoleCount();
    const start = Math.max(1, Math.min(maxH, Number(group?.startHole) || 1));
    const arr = [];
    for (let i = 0; i < maxH; i++) arr.push(((start - 1 + i) % maxH) + 1);
    return arr;
  }

  function layoutNineLabel(courseId, holeNum) {
    const id = String(courseId || "");
    const pairs = {
      hillmarsh: ["hill", "marsh"], marshhill: ["marsh", "hill"],
      hilljungle: ["hill", "jungle"], junglehill: ["jungle", "hill"],
      marshjungle: ["marsh", "jungle"], junglemarsh: ["jungle", "marsh"],
    };
    const names = { hill: "Hill", marsh: "Marsh", jungle: "Jungle" };
    if (pairs[id]) {
      const nine = holeNum <= 9 ? pairs[id][0] : pairs[id][1];
      return names[nine] || nine;
    }
    return names[id] || "";
  }

  function getSelectedGroup() {
    if (!state.data || !state.groupId) return null;
    return state.data.groups.find((g) => g.id === state.groupId) || null;
  }

  function getScoreValue(groupId, playerId, hole) {
    // Check offline queue first for optimistic UI
    const q = loadQueue(state.eventCode);
    for (let i = q.length - 1; i >= 0; i--) {
      const m = q[i];
      if (m.groupId === groupId && m.playerId === playerId && m.hole === hole) {
        return m.strokes;
      }
    }
    const row = state.data?.scores?.find(
      (s) => s.groupId === groupId && s.playerId === playerId && s.hole === hole
    );
    return row ? row.strokes : null;
  }

  // ---- Offline Mutation Queue ----
  function queueKey(code) {
    return `ch_outing_queue_${(code || "").toUpperCase()}`;
  }

  function loadQueue(code) {
    if (!code) return [];
    try {
      return JSON.parse(localStorage.getItem(queueKey(code)) || "[]");
    } catch {
      return [];
    }
  }

  function saveQueue(code, arr) {
    if (!code) return;
    localStorage.setItem(queueKey(code), JSON.stringify(arr));
  }

  async function flushQueue() {
    const code = state.eventCode;
    if (!code) return;
    const q = loadQueue(code);
    if (!q.length) return;
    try {
      const res = await api(`/api/events/${encodeURIComponent(code)}/scores`, {
        method: "POST",
        body: { entries: q }
      });
      if (res.ok) {
        saveQueue(code, []);
        if (res.state) state.data = res.state;
        showToast(`Synced ${q.length} offline score${q.length === 1 ? "" : "s"}`);
        render();
      }
    } catch (err) {
      // If rejected permanently (locked/not keeper), drop & notify; if network error, keep queued
      if (err && (err.status === 403 || err.status === 400 || err.status === 404)) {
        saveQueue(code, []);
        showToast(err.message || "Queued score rejected by server", true);
        render();
      }
    }
  }

  function adminAuthOpts() {
    if (state.adminRole === "owner" && state.ownerKey) return { ownerKey: state.ownerKey };
    if (state.adminPin) return { adminPin: state.adminPin };
    return {};
  }

  function adminCsvQuery() {
    if (state.adminRole === "owner" && state.ownerKey) return `?ownerKey=${encodeURIComponent(state.ownerKey)}`;
    if (state.adminPin) return `?pin=${encodeURIComponent(state.adminPin)}`;
    return "";
  }

  // ---- API Helper ----
  async function api(path, opts = {}) {
    const headers = {
      "x-device-token": DEVICE_TOKEN,
      ...(opts.ownerKey ? { "x-owner-key": opts.ownerKey } : {}),
      ...(opts.adminPin ? { "x-admin-pin": opts.adminPin } : {}),
      ...(opts.body ? { "content-type": "application/json" } : {})
    };
    const res = await fetch(path, {
      method: opts.method || "GET",
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
    const text = await res.text();
    let payload = {};
    try {
      payload = text ? JSON.parse(text) : {};
    } catch {
      payload = { raw: text };
    }
    if (!res.ok) {
      const e = new Error(payload.error || `Request failed (${res.status})`);
      e.status = res.status;
      e.code = payload.code;
      e.payload = payload;
      throw e;
    }
    return payload;
  }

  // ---- WebSocket Live Sync ----
  function closeSocket() {
    clearTimeout(state.reconnectTimer);
    clearInterval(state.pingTimer);
    if (state.ws) {
      try {
        state.ws.onclose = null;
        state.ws.close();
      } catch {}
      state.ws = null;
    }
    state.wsStatus = "offline";
  }

  function connectSocket(code) {
    closeSocket();
    if (!code) return;
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${proto}//${location.host}/ws/${encodeURIComponent(code)}?token=${encodeURIComponent(DEVICE_TOKEN)}`;
    state.wsStatus = "connecting";
    const ws = new WebSocket(wsUrl);
    state.ws = ws;

    ws.onopen = () => {
      state.wsStatus = "live";
      state.pingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "ping" }));
        }
      }, 25000);
      flushQueue();
      updateConnectionPill();
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.state) {
          state.data = msg.state;
          const activeTag = document.activeElement?.tagName;
          const isEditingForm =
            (state.view === "admin" || state.view === "create") &&
            (activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT");
          if (isEditingForm) {
            updateConnectionPill();
            return;
          }
          if (state.view === "player" && state.tab === "play") {
            updateConnectionPill();
            syncPlayTabLiveBadges();
            return;
          }
          render();
        }
      } catch {}
    };

    ws.onclose = () => {
      state.wsStatus = "offline";
      clearInterval(state.pingTimer);
      updateConnectionPill();
      if (state.eventCode === code) {
        state.reconnectTimer = setTimeout(() => connectSocket(code), 3000);
      }
    };

    ws.onerror = () => {
      try {
        ws.close();
      } catch {}
    };
  }

  function getPlayerStatusPill() {
    const ev = state.data?.event;
    const qLen = loadQueue(state.eventCode).length;
    if (qLen > 0) return { cls: "pill-warn", dot: true, label: `Queued (${qLen})` };
    if (ev?.isExpired) return { cls: "pill-danger", dot: false, label: "Archived" };
    if (ev?.status === "locked") return { cls: "pill-danger", dot: false, label: "Locked" };
    if (ev?.status === "published") return { cls: "pill-gold", dot: false, label: "Official" };
    if (ev?.status === "setup") return { cls: "pill-warn", dot: false, label: "Setup" };
    if (state.wsStatus === "live") return { cls: "pill-live", dot: true, label: "Live" };
    return { cls: "pill-warn", dot: true, label: "Syncing" };
  }

  function updateConnectionPill() {
    const el = document.getElementById("conn-pill");
    if (!el) return;
    if (state.view !== "admin") {
      const p = getPlayerStatusPill();
      el.className = `pill ${p.cls}`;
      el.innerHTML = `${p.dot ? '<span class="dot"></span>' : ""}${esc(p.label)}`;
      return;
    }
    const qLen = loadQueue(state.eventCode).length;
    if (qLen > 0) {
      el.className = "pill pill-warn";
      el.innerHTML = `<span class="dot"></span>Queued (${qLen})`;
    } else if (state.wsStatus === "live") {
      el.className = "pill pill-live";
      el.innerHTML = `<span class="dot"></span>Live`;
    } else {
      el.className = "pill pill-warn";
      el.innerHTML = `<span class="dot"></span>Syncing`;
    }
  }

  // ---- Navigation & Event Loading ----
  async function loadOwnerEvents() {
    if (!state.ownerKey) {
      state.events = [];
      state.ownerUnlocked = false;
      return false;
    }
    try {
      const res = await api("/api/owner/events", { ownerKey: state.ownerKey });
      state.events = res.events || [];
      state.ownerUnlocked = true;
      return true;
    } catch {
      state.events = [];
      state.ownerUnlocked = false;
      return false;
    }
  }

  async function openEvent(code, opts = {}) {
    const clean = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!clean) {
      showToast("Enter a valid outing code", true);
      return;
    }
    try {
      const snapshot = await api(`/api/events/${encodeURIComponent(clean)}/state`);
      state.eventCode = clean;
      state.data = snapshot;
      localStorage.setItem("ch_outing_last_event", clean);

      const savedGroup = opts.groupId || localStorage.getItem(`ch_outing_group_${clean}`) || "";
      const validGroup = snapshot.groups.find((g) => g.id === savedGroup);
      state.groupId = validGroup ? validGroup.id : "";
      if (validGroup) {
        state.holeNum = validGroup.startHole || 1;
      }

      // Auto-unlock Admin as Owner if already authenticated in Owner Console, else restore Staff PIN
      const savedPin = sessionStorage.getItem(`ch_outing_pin_${clean}`) || "";
      if (state.ownerKey && state.ownerUnlocked) {
        state.adminRole = "owner";
        state.adminUnlocked = true;
        state.adminPin = "";
      } else if (savedPin) {
        state.adminPin = savedPin;
        state.adminRole = "staff";
        state.adminUnlocked = true;
      } else {
        state.adminPin = "";
        state.adminRole = null;
        state.adminUnlocked = false;
      }

      connectSocket(clean);

      if (opts.mode === "tv") {
        state.view = "tv";
        startTvRotation();
      } else if (opts.mode === "admin") {
        state.view = "admin";
        state.adminTab = "overview";
        if (state.adminUnlocked) fetchAudit();
      } else if (state.groupId) {
        state.view = "player";
        state.tab = opts.tab || "play";
      } else {
        state.view = "group_pick";
      }

      syncUrl();
      render();
    } catch (err) {
      showToast(err.message || "Could not load outing", true);
    }
  }

  function syncUrl() {
    const u = new URL(location.href);
    u.search = "";
    if (state.view === "owner" || state.view === "create") {
      u.searchParams.set("owner", "1");
    } else if (state.eventCode) {
      u.searchParams.set("event", state.eventCode);
      if (state.view === "tv") u.searchParams.set("tv", "1");
      else if (state.view === "admin") u.searchParams.set("admin", "1");
      else if (state.groupId && state.view === "player") u.searchParams.set("group", state.groupId);
    }
    history.replaceState(null, "", u.toString());
  }

  function selectGroup(groupId, autoClaim = false, label = "") {
    const g = state.data?.groups?.find((x) => x.id === groupId);
    if (!g) return;
    state.groupId = g.id;
    state.holeNum = g.startHole || 1;
    localStorage.setItem(`ch_outing_group_${state.eventCode}`, g.id);
    state.view = "player";
    state.tab = "play";
    syncUrl();
    if (autoClaim && !g.hasKeeper) {
      claimScorekeeper(g.id, label || g.cart || g.players?.[0]?.name || "Scorekeeper", false);
    } else {
      render();
    }
  }

  async function claimScorekeeper(groupId, label = "", force = false) {
    try {
      const res = await api(`/api/events/${encodeURIComponent(state.eventCode)}/groups/${encodeURIComponent(groupId)}/claim`, {
        method: "POST",
        ...(state.adminUnlocked ? adminAuthOpts() : {}),
        body: { label, force }
      });
      if (res.state) state.data = res.state;
      showToast("You are now the group scorekeeper");
      render();
    } catch (err) {
      showToast(err.message || "Could not claim scorekeeper", true);
    }
  }

  async function releaseScorekeeper(groupId) {
    try {
      const res = await api(`/api/events/${encodeURIComponent(state.eventCode)}/groups/${encodeURIComponent(groupId)}/release`, {
        method: "POST",
        ...(state.adminUnlocked ? adminAuthOpts() : {}),
        body: {}
      });
      if (res.state) state.data = res.state;
      showToast("Scorekeeper card released — any teammate can claim it");
      render();
    } catch (err) {
      showToast(err.message || "Could not release card", true);
    }
  }

  async function submitScore(groupId, playerId, hole, strokes, opts = {}) {
    const mutation = {
      mutationId: `m_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
      groupId,
      playerId: playerId || "team",
      hole: Number(hole),
      strokes: strokes == null ? null : Number(strokes),
      reason: opts.reason || ""
    };

    const q = loadQueue(state.eventCode);
    if (!opts.asAdmin) {
      q.push(mutation);
      saveQueue(state.eventCode, q);
      render();
    }

    try {
      const res = await api(`/api/events/${encodeURIComponent(state.eventCode)}/scores`, {
        method: "POST",
        ...(opts.asAdmin ? adminAuthOpts() : {}),
        body: { entries: [mutation] }
      });
      if (!opts.asAdmin) {
        const remaining = loadQueue(state.eventCode).filter((x) => x.mutationId !== mutation.mutationId);
        saveQueue(state.eventCode, remaining);
      }
      if (res.state) state.data = res.state;
      if (opts.asAdmin) {
        showToast("Official score override saved & logged");
        fetchAudit();
      }
      render();
    } catch (err) {
      if (err && err.status && err.status >= 400 && err.status < 500) {
        if (!opts.asAdmin) {
          const remaining = loadQueue(state.eventCode).filter((x) => x.mutationId !== mutation.mutationId);
          saveQueue(state.eventCode, remaining);
        }
        showToast(err.message || "Score update rejected", true);
        render();
      } else {
        showToast("Offline — score saved on phone and queued to sync");
        updateConnectionPill();
      }
    }
  }

  async function fetchAudit() {
    if (!state.eventCode || !state.adminUnlocked) return;
    try {
      const res = await api(`/api/events/${encodeURIComponent(state.eventCode)}/audit`, adminAuthOpts());
      state.auditRows = res.audit || [];
      if (state.view === "admin" && state.adminTab === "audit") render();
    } catch {}
  }

  function startTvRotation() {
    clearInterval(state.tvRotateTimer);
    state.tvRotateTimer = setInterval(() => {
      if (state.view !== "tv" || !state.data) {
        clearInterval(state.tvRotateTimer);
        return;
      }
      state.tvSponsorIdx = (state.tvSponsorIdx + 1) % 18;
      render();
    }, 9000);
  }

  // ---- Render Views ----
  function render() {
    const root = document.getElementById("app");
    if (!root) return;

    const isWide = state.view === "admin" || state.view === "create" || state.view === "owner";
    const isTv = state.view === "tv";
    root.className = `app-shell${isWide ? " wide-mode" : ""}${isTv ? " tv-mode" : ""}`;

    if (state.view === "lobby") {
      destroyMap();
      root.innerHTML = renderLobby();
      bindLobbyEvents();
      return;
    }

    if (state.view === "owner") {
      destroyMap();
      root.innerHTML = renderOwnerConsole();
      bindOwnerEvents();
      return;
    }

    if (state.view === "create") {
      destroyMap();
      root.innerHTML = renderCreateEvent();
      bindCreateEventHandlers();
      return;
    }

    if (state.view === "group_pick") {
      destroyMap();
      root.innerHTML = renderTopbar() + `<main class="main-content">${renderGroupPicker()}</main>`;
      bindGroupPickerEvents();
      return;
    }

    if (state.view === "tv") {
      destroyMap();
      root.innerHTML = renderTvView();
      bindTvEvents();
      return;
    }

    if (state.view === "admin") {
      destroyMap();
      root.innerHTML = renderTopbar() + `<main class="main-content">${renderAdminView()}</main>`;
      bindAdminEvents();
      return;
    }

    // Player App view
    destroyMap();
    root.innerHTML =
      renderTopbar() +
      `<main class="main-content">${renderActiveTab()}</main>` +
      renderBottomNav();

    bindPlayerEvents();
    if (state.tab === "play") mountOrUpdateMap();
  }

  function destroyMap() {
    if (state.mapCtrl) {
      try {
        state.mapCtrl.destroy();
      } catch {}
    }
    state.mapCtrl = null;
  }

  function renderTopbar() {
    const ev = state.data?.event;
    const course = state.data?.course;
    let pillsHtml;
    if (state.view === "admin") {
      const st = STATUS_META[ev?.status || "live"] || STATUS_META.live;
      const qLen = loadQueue(state.eventCode).length;
      const connCls = qLen > 0 ? "pill-warn" : state.wsStatus === "live" ? "pill-live" : "pill-warn";
      const connText = qLen > 0 ? `Queued (${qLen})` : state.wsStatus === "live" ? "Live" : "Syncing";
      pillsHtml = `
          <span class="pill ${st.cls}">${esc(st.label)}</span>
          <span id="conn-pill" class="pill ${connCls}"><span class="dot"></span>${connText}</span>`;
    } else {
      const p = getPlayerStatusPill();
      pillsHtml = `
          <span id="conn-pill" class="pill ${p.cls}">${p.dot ? '<span class="dot"></span>' : ""}${esc(p.label)}</span>`;
    }
    return `
      <header class="topbar no-print">
        <div class="brand-chip" id="topBrandBtn" style="cursor:pointer" title="Back to Copper Hills Outing Lobby">
          <img class="brand-chip-logo" src="/icons/logo-lockup-sm.png?v=3" alt="Copper Hills Golf Club" />
          <div class="brand-titles">
            <div class="ev-name">${esc(ev?.name || "Copper Hills Outing")}</div>
            <div class="ev-sub">${esc(course?.name || "Copper Hills")} · Code <strong>${esc(ev?.code || "")}</strong></div>
          </div>
        </div>
        <div class="status-pills">${pillsHtml}
        </div>
      </header>
    `;
  }

  function renderLobby() {
    const lastCode = localStorage.getItem("ch_outing_last_event") || "";
    return `
      <main class="main-content" style="padding-bottom:32px">
        <div class="join-hero">
          <img class="splash-logo" src="${BRAND_MARK_SRC}" alt="Copper Hills Golf Club" />
          <h1 class="visually-hidden">COPPER HILLS</h1>
          <p class="eyebrow">Outing Mode · Oxford, MI</p>
          <p class="muted" style="max-width:34ch;margin:6px auto 0">
            Zero sign-up. Scan your cart QR code or enter your outing code to play with live GPS &amp; real-time scoring.
          </p>
        </div>

        <div class="card card-gold">
          <p class="eyebrow">Join an outing</p>
          <form id="joinCodeForm" class="code-form">
            <input class="input code-input" id="joinCodeInput" maxlength="8" placeholder="CODE" value="${esc(lastCode)}" autocomplete="off" />
            <button type="submit" class="btn btn-primary">Join</button>
          </form>
          <p class="muted" style="margin-top:8px">
            Enter the code printed on your golf cart placard or outing sheet. Demo code: <strong>CHGC</strong>.
          </p>
        </div>
      </main>
    `;
  }

  function renderOwnerConsole() {
    if (!state.ownerUnlocked) {
      return `
        <header class="topbar">
          <div class="brand-chip">
            <img class="brand-chip-logo" src="/icons/logo-lockup-sm.png?v=3" alt="Copper Hills Golf Club" />
            <div class="brand-titles">
              <div class="ev-name">MyLoop Owner Console</div>
              <div class="ev-sub">Platform Provisioning &amp; Licensing</div>
            </div>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" id="btnOwnerToLobby">Player Lobby</button>
        </header>
        <main class="main-content">
          <div class="card card-gold" style="max-width:440px;margin:28px auto">
            <p class="eyebrow">MyLoop Platform Owner Only</p>
            <h2 class="display-title" style="margin-bottom:8px">Owner Key</h2>
            <p class="muted" style="margin-bottom:12px">
              Enter your private <code>MYLOOP_OWNER_KEY</code> to create, license, and manage outings and hole sponsors.
            </p>
            <form id="ownerKeyForm">
              <div class="field">
                <label>Owner Key</label>
                <input class="input" type="password" id="ownerKeyInput" required autocomplete="off" placeholder="Enter MyLoop Owner Key" />
              </div>
              <div class="btn-row">
                <button type="submit" class="btn btn-primary">Unlock Owner Console</button>
              </div>
            </form>
          </div>
        </main>
      `;
    }

    const rows = state.events.length
      ? state.events
          .map((e) => {
            const st = e.isExpired ? { label: "Expired", cls: "pill-danger" } : STATUS_META[e.status] || STATUS_META.live;
            const cName = "Copper Hills";
            const windowTxt = e.expiresAt ? `Window: ${e.validFrom || e.date} → ${e.expiresAt}` : "No expiry";
            return `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0;border-bottom:1px solid var(--line);flex-wrap:wrap">
                <div style="min-width:0;flex:1">
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                    <strong style="color:var(--cream);font-size:15.5px">${esc(e.name)}</strong>
                    <span class="pill pill-gold" style="font-size:10px;padding:2px 7px">${esc(e.code)}</span>
                    <span class="pill ${st.cls}" style="font-size:10px;padding:2px 7px">${esc(st.label)}</span>
                  </div>
                  <div class="muted" style="margin-top:3px">${esc(cName)} · ${esc(FORMAT_LABELS[e.format] || e.format)} · Event date ${esc(e.date)} · ${esc(windowTxt)}</div>
                </div>
                <div class="btn-row">
                  <button type="button" class="btn btn-primary btn-sm" data-owner-manage="${esc(e.code)}">Manage</button>
                  <a class="btn btn-outline-gold btn-sm" href="/?event=${encodeURIComponent(e.code)}&tv=1" target="_blank" rel="noopener noreferrer">TV ↗</a>
                  <a class="btn btn-ghost btn-sm" href="/?event=${encodeURIComponent(e.code)}" target="_blank" rel="noopener noreferrer">Player ↗</a>
                  <button type="button" class="btn btn-danger btn-sm" data-owner-delete="${esc(e.code)}">Delete</button>
                </div>
              </div>`;
          })
          .join("")
      : `<p class="muted">No outings provisioned yet.</p>`;

    return `
      <header class="topbar">
        <div class="brand-chip">
          <img class="brand-chip-logo" src="/icons/logo-lockup-sm.png?v=3" alt="Copper Hills Golf Club" />
          <div class="brand-titles">
            <div class="ev-name">MyLoop Owner Console</div>
            <div class="ev-sub">Copper Hills Golf Course · Oxford, MI</div>
          </div>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-primary btn-sm" id="btnNewEvent">+ Provision Outing</button>
          <button type="button" class="btn btn-ghost btn-sm" id="btnOwnerSignOut">Sign Out</button>
        </div>
      </header>
      <main class="main-content">
        <div class="card">
          <div class="section-head">
            <h2>Provisioned Outings (${state.events.length})</h2>
            <span class="pill pill-gold">MYLOOP OWNER</span>
          </div>
          ${rows}
        </div>
      </main>
    `;
  }

  function renderCreateEvent() {
    const today = new Date().toISOString().slice(0, 10);
    const plus2 = new Date(Date.now() + 2 * 86400 * 1000).toISOString().slice(0, 10);
    return `
      <header class="topbar">
        <div class="brand-chip">
          <img class="brand-chip-logo" src="/icons/logo-lockup-sm.png?v=3" alt="Copper Hills Golf Club" />
          <div class="brand-titles">
            <div class="ev-name">Provision New Copper Hills Outing</div>
            <div class="ev-sub">MyLoop Owner Only</div>
          </div>
        </div>
        <button type="button" class="btn btn-ghost btn-sm" id="btnBackOwner">← Owner Console</button>
      </header>
      <main class="main-content">
        <form id="createEventForm" class="card card-gold" style="max-width:720px;margin:0 auto">
          <p class="eyebrow">MyLoop Licensing &amp; Setup</p>
          <h2 class="display-title" style="margin-bottom:12px">Provision a Paid Copper Hills Outing</h2>

          <div class="grid-2">
            <div class="field">
              <label>Event Name</label>
              <input class="input" name="name" required placeholder="e.g. Copper Hills Member-Guest Classic" />
            </div>
            <div class="field">
              <label>Join Code (optional, 3–8 chars)</label>
              <input class="input" name="code" maxlength="8" placeholder="Auto-generated e.g. WW26" style="text-transform:uppercase" />
            </div>
          </div>

          <div class="grid-3">
            <div class="field">
              <label>Course</label>
              <select class="input" name="courseId">
                <optgroup label="18 holes">
                  <option value="hillmarsh" selected>Hill → Marsh</option>
                  <option value="marshhill">Marsh → Hill</option>
                  <option value="hilljungle">Hill → Jungle</option>
                  <option value="junglehill">Jungle → Hill</option>
                  <option value="marshjungle">Marsh → Jungle</option>
                  <option value="junglemarsh">Jungle → Marsh</option>
                </optgroup>
                <optgroup label="9 holes">
                  <option value="hill">Hill</option>
                  <option value="marsh">Marsh</option>
                  <option value="jungle">Jungle</option>
                </optgroup>
              </select>
            </div>
            <div class="field">
              <label>Default Tee</label>
              <select class="input" name="teeId">
                <option value="copper" selected>Copper</option>
                <option value="blue">Blue</option>
                <option value="white">White</option>
                <option value="green">Green</option>
                <option value="yellow">Yellow</option>
              </select>
            </div>
            <div class="field">
              <label>Event Date</label>
              <input class="input" type="date" name="date" value="${today}" />
            </div>
          </div>

          <div class="grid-3">
            <div class="field">
              <label>Active Window Start</label>
              <input class="input" type="date" name="validFrom" value="${today}" />
            </div>
            <div class="field">
              <label>Auto-Expire After (prevents reuse)</label>
              <input class="input" type="date" name="expiresAt" value="${plus2}" />
            </div>
            <div class="field">
              <label>Initial Status</label>
              <select class="input" name="status">
                <option value="live" selected>Live (Scoring Open)</option>
                <option value="setup">Setup (Pre-event)</option>
              </select>
            </div>
          </div>

          <div class="grid-3">
            <div class="field">
              <label>Format</label>
              <select class="input" name="format">
                <option value="scramble">4-Person Scramble</option>
                <option value="bestball">Best Ball (Gross)</option>
                <option value="bestball_net">Best Ball (Net)</option>
                <option value="stroke">Individual Stroke Play</option>
                <option value="stableford">Stableford Points</option>
              </select>
            </div>
            <div class="field">
              <label>Start Type</label>
              <select class="input" name="startType">
                <option value="shotgun">Shotgun Start</option>
                <option value="tee_times">Tee Times</option>
              </select>
            </div>
            <div class="field">
              <label>Start Time</label>
              <input class="input" name="startTime" value="9:00 AM" />
            </div>
          </div>

          <div class="field">
            <label>Optional Day-Of Staff PIN (4+ chars — leave blank for Owner-only control)</label>
            <input class="input" name="pin" placeholder="Leave blank so only MyLoop Owner can administer" />
          </div>

          <div class="field">
            <label>Clubhouse / Awards Note</label>
            <input class="input" name="clubNote" value="Dinner & awards in the The Copper Club Restaurant / Patio immediately following play." />
          </div>

          <div class="btn-row" style="margin-top:8px">
            <button type="submit" class="btn btn-primary">Provision Outing &amp; Open Admin</button>
          </div>
        </form>
      </main>
    `;
  }

  function renderGroupPicker() {
    const ev = state.data.event;
    const course = state.data.course;
    const rows = state.data.groups
      .map((g) => {
        const playersText = (g.players || []).map((p) => p.name).join(" · ");
        const keeperBadge = g.isYouKeeper
          ? `<span class="pill pill-live">You score</span>`
          : g.hasKeeper
          ? `<span class="pill pill-gold">${esc(g.keeperLabel || "Claimed")}</span>`
          : `<span class="pill">Open</span>`;
        return `
          <div class="group-pick-card ${g.id === state.groupId ? "selected" : ""}">
            <div style="min-width:0;flex:1">
              <div style="font-weight:700;color:var(--cream)">${esc(g.name)} <span class="muted">· ${esc(g.flight)}</span></div>
              <div class="muted">Starts Hole ${g.startHole}${g.cart ? ` · ${esc(g.cart)}` : ""}</div>
              <div class="muted" style="font-size:12px;margin-top:2px">${esc(playersText)}</div>
            </div>
            <div style="display:flex;flex-direction:column;align-items:flex-end;gap:6px">
              ${keeperBadge}
              <div class="btn-row">
                ${
                  !g.hasKeeper
                    ? `<button type="button" class="btn btn-primary btn-sm" data-pick-group="${esc(g.id)}" data-claim="1">Score</button>`
                    : ""
                }
                <button type="button" class="btn btn-ghost btn-sm" data-pick-group="${esc(g.id)}" data-claim="0">${g.hasKeeper ? "Join" : "View"}</button>
              </div>
            </div>
          </div>
        `;
      })
      .join("");

    return `
      <div class="card card-gold">
        <p class="eyebrow">${esc(course.fullName)} · ${esc(ev.teeId.toUpperCase())} Tees</p>
        <h2 class="display-title">${esc(ev.name)}</h2>
        <p class="muted" style="margin-top:4px">
          ${esc(FORMAT_LABELS[ev.format] || ev.format)} · ${ev.startType === "shotgun" ? "Shotgun" : "Tee Times"} ${esc(ev.startTime)} · ${esc(ev.date)}
        </p>
        <div class="btn-row" style="margin-top:10px">
          <button type="button" class="btn btn-ghost btn-sm" id="btnChangeEvent">Switch Event</button>
        </div>
      </div>

      <div class="card">
        <div class="section-head">
          <h2>Pick Your Group</h2>
          <span class="muted">1 scorekeeper per group</span>
        </div>
        ${rows || '<p class="muted">Groups will appear here once finalized for the outing.</p>'}
      </div>
    `;
  }

  function renderActiveTab() {
    if (state.tab === "play") return renderPlayTab();
    if (state.tab === "score") return renderScoreTab();
    if (state.tab === "board") return renderBoardTab();
    if (state.tab === "auction") return renderAuctionTab();
    return renderMoreTab();
  }

  function renderPlayTab() {
    const ev = state.data.event;
    const course = state.data.course;
    const group = getSelectedGroup();
    const order = holeOrderForGroup(group);
    const holeInfo = course.holes.find((h) => h.hole === state.holeNum) || course.holes[0];
    const cardYds = holeInfo.yards?.[ev.teeId] || holeInfo.yards?.copper || 0;
    const sponsor = state.data.sponsors.find((s) => s.hole === state.holeNum) || {
      hole: state.holeNum,
      name: `Hole ${state.holeNum}`,
      tagline: course.name,
      accent: "#c8a33a"
    };

    const y = state.yardage;
    const front = y && y.hole === state.holeNum ? y.front : "—";
    const mid = y && y.hole === state.holeNum ? y.mid : "—";
    const back = y && y.hole === state.holeNum ? y.back : "—";
    const plays = y && y.hole === state.holeNum ? y.playsLike : "—";
    const elevNote =
      y && y.hole === state.holeNum
        ? y.elevDeltaYd === 0
          ? "level"
          : y.elevDeltaYd > 0
          ? `+${y.elevDeltaYd} uphill`
          : `${y.elevDeltaYd} downhill`
        : "elev";
    const gpsLabel =
      y?.source === "live"
        ? `Live GPS${y.accuracy ? ` ±${y.accuracy}m` : ""}`
        : y?.source === "tap"
        ? "Map Tap Distance"
        : "Tee Box Preview";

    const dotsHtml = order
      .map((h) => {
        const hasSc = group
          ? ev.format === "scramble"
            ? getScoreValue(group.id, "team", h) != null
            : (group.players || []).some((p) => getScoreValue(group.id, p.id, h) != null)
          : false;
        return `<button type="button" class="hole-dot ${h === state.holeNum ? "active" : ""} ${hasSc ? "scored" : ""}" data-jump-hole="${h}">${h}</button>`;
      })
      .join("");

    const sponsorInner = `
      ${renderSponsorBadge(sponsor)}
      <div class="sponsor-body">
        <div class="eyebrow" style="margin-bottom:1px">Hole ${state.holeNum} Sponsor</div>
        <div class="name">${esc(sponsor.name)}</div>
        ${sponsor.tagline ? `<div class="tag">${esc(sponsor.tagline)}</div>` : ""}
        ${sponsor.contest ? `<div class="contest-badge">★ ${esc(sponsor.contest)}${sponsor.contestWinner ? ` · Leader: ${esc(sponsor.contestWinner)}` : ""}</div>` : ""}
      </div>
      ${sponsor.url ? `<span class="pill pill-gold" style="flex-shrink:0">Visit ↗</span>` : ""}
    `;

    const sponsorCard = sponsor.url
      ? `<a class="sponsor-card" href="${esc(sponsor.url)}" target="_blank" rel="noopener noreferrer">${sponsorInner}</a>`
      : `<div class="sponsor-card">${sponsorInner}</div>`;

    return `
      <div class="hole-nav">
        <button type="button" class="hole-nav-btn" id="btnPrevHole" aria-label="Previous hole">‹</button>
        <div class="hole-nav-center">
          <h2>Hole ${holeInfo.hole}${layoutNineLabel(ev.courseId, holeInfo.hole) ? ` · ${layoutNineLabel(ev.courseId, holeInfo.hole)}` : ""}</h2>
          <div class="meta">Par ${holeInfo.par} · ${cardYds} yds (${esc(ev.teeId)}) · HCP ${holeInfo.hcpMen}</div>
        </div>
        <button type="button" class="hole-nav-btn" id="btnNextHole" aria-label="Next hole">›</button>
      </div>

      <div class="hole-strip" aria-label="Shotgun hole order">${dotsHtml}</div>

      <div class="map-wrap">
        <div id="outing-map"></div>
        <button type="button" class="map-badge" id="btnGpsReset">◎ ${esc(gpsLabel)}</button>
        <div class="map-tip">Tap fairway to measure · Mapbox Satellite</div>
      </div>

      <div class="yardage-hud">
        <div class="yh-cell">
          <div class="lbl">Front</div>
          <div class="val" id="yh-front">${front}</div>
          <div class="sub">yds</div>
        </div>
        <div class="yh-cell primary">
          <div class="lbl">Middle</div>
          <div class="val" id="yh-mid">${mid}</div>
          <div class="sub">green</div>
        </div>
        <div class="yh-cell">
          <div class="lbl">Back</div>
          <div class="val" id="yh-back">${back}</div>
          <div class="sub">yds</div>
        </div>
        <div class="yh-cell">
          <div class="lbl">Plays Like</div>
          <div class="val" id="yh-plays">${plays}</div>
          <div class="sub" id="yh-elev">${esc(elevNote)}</div>
        </div>
      </div>

      ${sponsorCard}

      <div class="btn-row">
        <button type="button" class="btn btn-primary btn-block" id="btnGoScoreHole">
          Enter Score for Hole ${holeInfo.hole}
        </button>
      </div>
    `;
  }

  function renderScoreTab() {
    const ev = state.data.event;
    const course = state.data.course;
    const group = getSelectedGroup();
    if (!group) {
      return `<div class="card"><p class="muted">Pick a group first to view or enter scores.</p><button class="btn btn-primary" style="margin-top:10px" id="btnSwitchGroupInline">Pick Group</button></div>`;
    }

    const isEventLive = ev.scoringOpen !== undefined ? ev.scoringOpen : ev.status === "live";
    const canEdit = isEventLive && group.isYouKeeper;
    const order = holeOrderForGroup(group);

    let lockCls = "lock-banner";
    let lockTitle = "";
    let lockDesc = "";
    let lockActions = "";

    if (ev.isExpired) {
      lockCls += " locked";
      lockTitle = "Outing Window Closed (Archive)";
      lockDesc = "This outing has concluded and scores are preserved read-only.";
    } else if (ev.isBeforeWindow) {
      lockCls += " locked";
      lockTitle = `Scoring Opens ${ev.validFrom}`;
      lockDesc = "Live scoring opens on the scheduled outing date.";
    } else if (!isEventLive) {
      lockCls += " locked";
      lockTitle = ev.status === "setup" ? "Scoring Not Open Yet" : "Scoring Locked by Organizer";
      lockDesc =
        ev.status === "setup"
          ? "The organizer has not opened live scoring yet."
          : "All cards are locked for official results. Contact the clubhouse for any score adjustment.";
    } else if (group.isYouKeeper) {
      lockTitle = `You are Scorekeeper · ${group.name}`;
      lockDesc = "Only your phone can edit this group’s card. Teammates & Clubhouse TV update live.";
      lockActions = `<button type="button" class="btn btn-ghost btn-sm" id="btnPassKeeper" style="margin-top:8px">Pass scorekeeper to teammate</button>`;
    } else if (group.hasKeeper) {
      lockCls += " viewer";
      lockTitle = `Viewing Live · ${group.keeperLabel || "Teammate"} is scoring`;
      lockDesc = "Scores sync to your phone automatically — no double entry.";
      lockActions = `<button type="button" class="btn btn-outline-gold btn-sm" id="btnForceTakeover" style="margin-top:8px">Take over scorekeeper</button>`;
    } else {
      lockCls += " unclaimed";
      lockTitle = `No scorekeeper claimed for ${group.name}`;
      lockDesc = "One golfer in the group taps below to enter scores for everyone.";
      lockActions = `<button type="button" class="btn btn-primary btn-sm" id="btnClaimNow" style="margin-top:8px">I’m the Scorekeeper</button>`;
    }

    // Active hole quick-entry card
    const holeInfo = course.holes.find((h) => h.hole === state.holeNum) || course.holes[0];
    let quickEntryHtml = "";

    if (ev.format === "scramble") {
      const sc = getScoreValue(group.id, "team", holeInfo.hole);
      quickEntryHtml = `
        <div class="card card-gold">
          <div class="section-head">
            <h2>Hole ${holeInfo.hole} · Par ${holeInfo.par}</h2>
            <span class="muted">Team Scramble</span>
          </div>
          <div class="player-score-block">
            <div>
              <div style="font-weight:700;color:var(--cream)">${esc(group.name)}</div>
              <div class="muted">${sc != null ? `To par: ${formatRel(sc, holeInfo.par)}` : "Tap + or Par to record"}</div>
            </div>
            <div class="score-stepper">
              <button type="button" class="step-btn" data-step="dec" data-pid="team" data-hole="${holeInfo.hole}" ${canEdit ? "" : "disabled"}>−</button>
              <span class="score-val ${scoreColorClass(sc, holeInfo.par)}">${sc == null ? "—" : sc}</span>
              <button type="button" class="step-btn" data-step="inc" data-pid="team" data-hole="${holeInfo.hole}" ${canEdit ? "" : "disabled"}>+</button>
            </div>
          </div>
          ${
            canEdit
              ? `<div class="btn-row" style="margin-top:8px">
                  <button type="button" class="btn btn-ghost btn-sm" data-set-exact="${holeInfo.par - 1}" data-pid="team" data-hole="${holeInfo.hole}">Birdie (${holeInfo.par - 1})</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-set-exact="${holeInfo.par}" data-pid="team" data-hole="${holeInfo.hole}">Par (${holeInfo.par})</button>
                  <button type="button" class="btn btn-ghost btn-sm" data-set-exact="${holeInfo.par + 1}" data-pid="team" data-hole="${holeInfo.hole}">Bogey (${holeInfo.par + 1})</button>
                  <button type="button" class="btn btn-outline-gold btn-sm" id="btnNextHoleFromScore" style="margin-left:auto">Next Hole ›</button>
                </div>`
              : ""
          }
        </div>
      `;
    } else {
      // Multi-player format (Best Ball / Stroke / Stableford)
      const useNet = ev.format !== "bestball";
      const playerBlocks = (group.players || [])
        .map((p) => {
          const sc = getScoreValue(group.id, p.id, holeInfo.hole);
          const recv = useNet ? strokesReceived(p.hcp, holeInfo.hcpMen) : 0;
          const dots = recv > 0 ? `<span class="stroke-dots" title="Receives ${recv} stroke(s)">${"•".repeat(Math.min(3, recv))}</span>` : "";
          const netLabel = sc != null && recv !== 0 ? ` · Net ${sc - recv}` : "";
          return `
            <div class="player-score-block">
              <div>
                <div style="font-weight:700;color:var(--cream)">${esc(p.name)}${dots}</div>
                <div class="muted">HCP ${p.hcp || 0}${netLabel}</div>
              </div>
              <div class="score-stepper">
                <button type="button" class="step-btn" data-step="dec" data-pid="${esc(p.id)}" data-hole="${holeInfo.hole}" ${canEdit ? "" : "disabled"}>−</button>
                <span class="score-val ${scoreColorClass(sc, holeInfo.par)}">${sc == null ? "—" : sc}</span>
                <button type="button" class="step-btn" data-step="inc" data-pid="${esc(p.id)}" data-hole="${holeInfo.hole}" ${canEdit ? "" : "disabled"}>+</button>
              </div>
            </div>
          `;
        })
        .join("");
      quickEntryHtml = `
        <div class="card card-gold">
          <div class="section-head">
            <h2>Hole ${holeInfo.hole} · Par ${holeInfo.par}</h2>
            <span class="muted">HCP #${holeInfo.hcpMen}</span>
          </div>
          ${playerBlocks}
          <div class="btn-row" style="margin-top:6px">
            <button type="button" class="btn btn-ghost btn-sm" id="btnPrevHoleFromScore">‹ Prev Hole</button>
            <button type="button" class="btn btn-outline-gold btn-sm" id="btnNextHoleFromScore" style="margin-left:auto">Next Hole ›</button>
          </div>
        </div>
      `;
    }

    // Full 18-hole card table in shotgun order
    let grossSum = 0;
    let parPlayed = 0;
    const rowsHtml = order
      .map((hNum) => {
        const hi = course.holes.find((x) => x.hole === hNum);
        const yds = hi.yards?.[ev.teeId] || hi.yards?.copper || "";
        if (ev.format === "scramble") {
          const sc = getScoreValue(group.id, "team", hNum);
          if (sc != null) {
            grossSum += sc;
            parPlayed += hi.par;
          }
          return `
            <tr class="${hNum === state.holeNum ? "current-hole" : ""}" data-select-hole="${hNum}" style="cursor:pointer">
              <td><strong>${hNum}</strong></td>
              <td>${hi.par}</td>
              <td class="muted">${yds}</td>
              <td class="${scoreColorClass(sc, hi.par)}">${sc == null ? "—" : sc}</td>
              <td class="${scoreColorClass(sc, hi.par)}">${formatRel(sc, hi.par)}</td>
            </tr>
          `;
        } else {
          // Summary per hole across players
          const vals = (group.players || []).map((p) => getScoreValue(group.id, p.id, hNum)).filter((v) => v != null);
          const best = vals.length ? Math.min(...vals) : null;
          if (best != null) {
            grossSum += best;
            parPlayed += hi.par;
          }
          return `
            <tr class="${hNum === state.holeNum ? "current-hole" : ""}" data-select-hole="${hNum}" style="cursor:pointer">
              <td><strong>${hNum}</strong></td>
              <td>${hi.par}</td>
              <td class="muted">${yds}</td>
              <td>${vals.length ? vals.join(" / ") : "—"}</td>
              <td class="${scoreColorClass(best, hi.par)}">${best == null ? "—" : formatRel(best, hi.par)}</td>
            </tr>
          `;
        }
      })
      .join("");

    const totalRel = parPlayed > 0 ? formatRel(grossSum, parPlayed) : "—";

    return `
      <div class="${lockCls}">
        <div style="font-weight:700;color:var(--cream)">${esc(lockTitle)}</div>
        <div class="muted" style="color:var(--cream);opacity:.85;margin-top:2px">${esc(lockDesc)}</div>
        ${lockActions}
      </div>

      ${quickEntryHtml}

      <div class="card">
        <div class="section-head">
          <h2>${courseHoleCount()}-Hole Card</h2>
          <span class="pill pill-gold">${ev.format === "scramble" ? `Total ${totalRel} (${grossSum || "—"})` : `Tap any hole`}</span>
        </div>
        <table class="score-table">
          <thead>
            <tr>
              <th>Hole</th>
              <th>Par</th>
              <th>Yds</th>
              <th>${ev.format === "scramble" ? "Score" : "Scores"}</th>
              <th>+/−</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;
  }

  function renderBoardTab() {
    const ev = state.data.event;
    const lb = state.data.leaderboard || [];
    const flights = ["ALL", ...Array.from(new Set(lb.map((r) => r.flight).filter(Boolean)))];
    const filtered = state.flightFilter === "ALL" ? lb : lb.filter((r) => r.flight === state.flightFilter);

    const pills = flights
      .map(
        (f) =>
          `<button type="button" class="filter-pill ${state.flightFilter === f ? "active" : ""}" data-flight="${esc(f)}">${f === "ALL" ? "All Flights" : esc(f)}</button>`
      )
      .join("");

    const rowsHtml = filtered
      .map((r) => {
        const isYou = r.groupId === state.groupId;
        const expanded = state.expandedRowId === r.id;
        const scClass =
          r.points != null
            ? "score-under"
            : r.toPar == null
            ? ""
            : r.toPar < 0
            ? "score-under"
            : r.toPar > 0
            ? "score-over"
            : "score-even";

        let detailHtml = "";
        if (expanded) {
          const frontH = [1, 2, 3, 4, 5, 6, 7, 8, 9];
          const maxH = courseHoleCount();
          const backH = maxH > 9 ? [10, 11, 12, 13, 14, 15, 16, 17, 18] : [];
          const renderNine = (label, arr) => `
            <table class="mini-card" style="margin-bottom:6px">
              <tr><th>${label}</th>${arr.map((h) => `<th>${h}</th>`).join("")}<th>Tot</th></tr>
              <tr>
                <td>Score</td>
                ${arr
                  .map((h) => {
                    const hs = r.holeScores?.[h];
                    return `<td class="${hs ? scoreColorClass(hs.gross, hs.par) : ""}">${hs ? hs.gross : "·"}</td>`;
                  })
                  .join("")}
                <td><strong>${arr.reduce((a, h) => a + (r.holeScores?.[h]?.gross || 0), 0) || "—"}</strong></td>
              </tr>
            </table>
          `;
          detailHtml = `<div class="lb-detail">${renderNine("OUT", frontH)}${renderNine("IN", backH)}<div class="muted">Gross: ${r.gross ?? "—"} · Net: ${r.net ?? "—"} · Flight: ${esc(r.flight)}</div></div>`;
        }

        return `
          <div class="lb-row ${isYou ? "you" : ""}" data-expand-row="${esc(r.id)}">
            <div class="lb-rank">${esc(r.rankDisplay)}</div>
            <div>
              <div class="lb-name">${esc(r.name)}${isYou ? " ★" : ""}</div>
              <div class="lb-sub">${esc(r.flight)}${r.subtitle ? ` · ${esc(r.subtitle)}` : ""}</div>
            </div>
            <div class="lb-thru">${r.thru === courseHoleCount() ? "F" : r.thru > 0 ? `Th ${r.thru}` : "—"}</div>
            <div class="lb-score ${scClass}">${esc(r.toParDisplay)}</div>
          </div>
          ${detailHtml}
        `;
      })
      .join("");

    const contests = (state.data.sponsors || []).filter((s) => s.contest);
    const contestHtml = contests.length
      ? `
        <div class="card">
          <div class="section-head">
            <h2>On-Course Contests</h2>
          </div>
          ${contests
            .map(
              (c) => `
                <div style="display:flex;justify-content:space-between;gap:8px;padding:7px 0;border-bottom:1px solid var(--line)">
                  <div><strong>Hole ${c.hole}</strong> · ${esc(c.contest)} <span class="muted">(${esc(c.name)})</span></div>
                  <div style="color:var(--gold-bright);font-weight:700">${esc(c.contestWinner || "In play")}</div>
                </div>`
            )
            .join("")}
        </div>
      `
      : "";

    return `
      <div class="card">
        <div class="section-head">
          <h2>Live Leaderboard</h2>
          <span class="muted">${esc(FORMAT_LABELS[ev.format] || ev.format)}</span>
        </div>
        <div class="filter-pills">${pills}</div>
        ${rowsHtml || '<p class="muted">No groups in this flight.</p>'}
        ${
          ev.status === "published"
            ? `<div style="margin-top:12px"><a class="btn btn-outline-gold btn-sm" href="/api/events/${encodeURIComponent(ev.code)}/export.csv">Download Official Results CSV</a></div>`
            : ""
        }
      </div>
      ${contestHtml}
    `;
  }

  function renderAuctionTab() {
    const items = state.data.auctionItems || [];
    const listHtml = items.length
      ? items
          .map(
            (it) => `
              <article class="auction-item">
                <div class="auction-code">${esc(it.code)}</div>
                <div style="flex:1;min-width:0">
                  <div style="font-weight:700;color:var(--cream)">${esc(it.title)}</div>
                  <div class="muted">Donor: ${esc(it.donor || "Copper Hills Partner")}</div>
                  <div style="display:flex;gap:8px;align-items:center;margin-top:6px;flex-wrap:wrap">
                    ${it.value ? `<span class="pill pill-gold">Est. ${esc(it.value)}</span>` : ""}
                    <span class="pill">View only · Bid at clubhouse</span>
                  </div>
                  ${it.note ? `<div class="muted" style="margin-top:5px;font-size:12px">${esc(it.note)}</div>` : ""}
                </div>
              </article>
            `
          )
          .join("")
      : `<div class="card"><p class="muted">No silent auction items posted for this outing.</p></div>`;

    return `
      <div class="card card-gold">
        <p class="eyebrow">Silent Auction Catalog</p>
        <h2 class="display-title">Browse While You Play</h2>
        <p class="muted" style="margin-top:4px">
          Catalog preview only — no bidding or payments inside the app. Place bids at the live tables in the The Copper Club Restaurant.
        </p>
      </div>
      ${listHtml}
    `;
  }

  function renderMoreTab() {
    const ev = state.data.event;
    const course = state.data.course;
    const group = getSelectedGroup();
    const sponsorsList = (state.data.sponsors || [])
      .map(
        (s) => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 0;border-bottom:1px solid var(--line)">
            <div style="display:flex;align-items:center;gap:9px;min-width:0;flex:1">
              ${renderSponsorBadge(s, "width:30px;height:30px;border-radius:8px;font-size:13px")}
              <div style="min-width:0">
                <div>
                  <strong>H${s.hole}</strong> · ${esc(s.name)}
                  ${s.contest ? `<span class="pill pill-gold" style="margin-left:5px;font-size:10px;padding:2px 6px">${esc(s.contest)}</span>` : ""}
                </div>
                ${s.tagline ? `<div class="muted" style="font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(s.tagline)}</div>` : ""}
              </div>
            </div>
            ${
              s.url
                ? `<a class="btn btn-outline-gold btn-sm" href="${esc(s.url)}" target="_blank" rel="noopener noreferrer" style="flex-shrink:0;min-height:30px;padding:4px 10px;font-size:12px">Visit ↗</a>`
                : ""
            }
          </div>
        `
      )
      .join("");

    return `
      <div class="card card-gold">
        <p class="eyebrow">Event Info</p>
        <h2 class="display-title">${esc(ev.name)}</h2>
        <p class="muted" style="margin-top:6px">
          <strong>${esc(course.fullName)}</strong> · ${esc(ev.teeId.toUpperCase())} Tees · ${esc(FORMAT_LABELS[ev.format] || ev.format)}<br/>
          ${ev.startType === "shotgun" ? "Shotgun" : "Tee Times"}: ${esc(ev.startTime)} · ${esc(ev.date)}<br/>
          Your Group: <strong>${esc(group?.name || "None")}</strong>${group ? ` (Start Hole ${group.startHole})` : ""}
        </p>
        ${ev.clubNote ? `<p style="margin-top:10px;font-size:13.5px;color:var(--cream)">${esc(ev.clubNote)}</p>` : ""}
      </div>

      <div class="card">
        <div class="section-head"><h2>Quick Actions</h2></div>
        <div class="btn-row">
          <button type="button" class="btn btn-ghost btn-sm" id="btnSwitchGroup">Switch Group</button>
          <button type="button" class="btn btn-ghost btn-sm" id="btnSwitchEvent">Switch Event</button>
        </div>
      </div>

      <div class="card">
        <div class="section-head">
          <h2>${courseHoleCount()} Hole Sponsors</h2>
          <span class="muted">Copper Hills Outing Partners</span>
        </div>
        ${sponsorsList}
      </div>
    `;
  }

  function renderBottomNav() {
    const tabs = [
      { id: "play", ico: "◎", label: "Play" },
      { id: "score", ico: "✎", label: "Score" },
      { id: "board", ico: "▲", label: "Board" },
      { id: "auction", ico: "◇", label: "Auction" },
      { id: "more", ico: "⋯", label: "More" }
    ];
    return `
      <nav class="bottom-nav no-print" aria-label="Primary">
        ${tabs
          .map(
            (t) => `
              <button type="button" class="tab-btn ${state.tab === t.id ? "active" : ""}" data-tab="${t.id}">
                <span class="ico">${t.ico}</span>
                <span>${t.label}</span>
              </button>`
          )
          .join("")}
      </nav>
    `;
  }

  // ---- Clubhouse TV Broadcast View ----
  function renderTvView() {
    const ev = state.data.event;
    const course = state.data.course;
    const lb = state.data.leaderboard || [];
    const sponsors = state.data.sponsors || [];
    const sp = sponsors[state.tvSponsorIdx % Math.max(1, sponsors.length)];
    const contests = sponsors.filter((s) => s.contest);
    const st = STATUS_META[ev.status] || STATUS_META.live;
    const joinUrl = `${location.origin}/?event=${encodeURIComponent(ev.code)}`;
    const qrSvg = globalThis.OUQR ? globalThis.OUQR.toSvg(joinUrl, 130) : "";

    return `
      <div class="tv-header">
        <div style="display:flex;align-items:center;gap:14px">
          <img src="/icons/logo-lockup-sm.png?v=3" alt="Copper Hills Golf Club" style="height:54px;width:auto;border-radius:0;border:0" />
          <div>
            <div class="eyebrow">${esc(course.fullName)} · ${esc(FORMAT_LABELS[ev.format] || ev.format)}</div>
            <div class="tv-title">${esc(ev.name)}</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:10px">
          <span class="pill ${st.cls}" style="font-size:13px;padding:6px 12px">${esc(st.label)}</span>
          <span class="pill pill-live" style="font-size:13px;padding:6px 12px"><span class="dot"></span>${state.data.connectedClients || 1} connected</span>
          <button type="button" class="btn btn-ghost btn-sm no-print" id="btnExitTv">Exit TV</button>
        </div>
      </div>

      <div class="tv-grid">
        <div class="card" style="padding:10px 0">
          <div class="tv-board-row head">
            <div style="text-align:center">Pos</div>
            <div>Team / Player</div>
            <div>Flight</div>
            <div style="text-align:center">Thru</div>
            <div style="text-align:right">Score</div>
          </div>
          ${lb
            .slice(0, 14)
            .map((r, i) => {
              const scCls =
                r.points != null
                  ? "score-under"
                  : r.toPar == null
                  ? ""
                  : r.toPar < 0
                  ? "score-under"
                  : r.toPar > 0
                  ? "score-over"
                  : "score-even";
              return `
                <div class="tv-board-row ${i === 0 && r.thru > 0 ? "leader" : ""}">
                  <div style="font-family:var(--font-display);font-size:28px;color:var(--gold-bright);text-align:center">${esc(r.rankDisplay)}</div>
                  <div>
                    <div style="font-weight:700;color:var(--cream)">${esc(r.name)}</div>
                    <div class="muted" style="font-size:12.5px">${esc(r.subtitle || "")}</div>
                  </div>
                  <div class="muted">${esc(r.flight)}</div>
                  <div style="text-align:center;color:var(--muted)">${r.thru === courseHoleCount() ? "F" : r.thru > 0 ? r.thru : "—"}</div>
                  <div class="${scCls}" style="font-family:var(--font-display);font-size:32px;text-align:right">${esc(r.toParDisplay)}</div>
                </div>
              `;
            })
            .join("")}
        </div>

        <div>
          ${
            sp
              ? `
            <div class="card card-gold">
              <div class="eyebrow">Hole ${sp.hole} Sponsor Spotlight</div>
              <div style="display:flex;align-items:center;gap:12px;margin-top:8px">
                ${renderSponsorBadge(sp, "width:56px;height:56px;font-size:26px")}
                <div>
                  <div style="font-size:20px;font-weight:700;color:var(--cream)">${esc(sp.name)}</div>
                  <div class="muted">${esc(sp.tagline || "")}</div>
                </div>
              </div>
            </div>
          `
              : ""
          }

          <div class="card">
            <div class="eyebrow" style="margin-bottom:8px">On-Course Contests</div>
            ${contests
              .map(
                (c) => `
                  <div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--line)">
                    <span><strong>H${c.hole}</strong> ${esc(c.contest)}</span>
                    <strong style="color:var(--gold-bright)">${esc(c.contestWinner || "In play")}</strong>
                  </div>`
              )
              .join("")}
          </div>

          <div class="card" style="display:flex;align-items:center;gap:14px">
            <div style="flex-shrink:0">${qrSvg}</div>
            <div>
              <div class="eyebrow">Follow Live on Your Phone</div>
              <div style="font-family:var(--font-display);font-size:34px;color:var(--gold-bright);letter-spacing:.1em">${esc(ev.code)}</div>
              <div class="muted">Scan QR or open this URL and enter code <strong>${esc(ev.code)}</strong>. No login required.</div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  // ---- Organizer / Owner Admin View ----
  function renderAdminView() {
    const ev = state.data.event;
    if (!state.adminUnlocked) {
      return `
        <div class="card card-gold" style="max-width:460px;margin:28px auto">
          <p class="eyebrow">Authorized Access Only</p>
          <h2 class="display-title" style="margin-bottom:8px">Event Admin</h2>
          <p class="muted" style="margin-bottom:12px">
            Enter the <strong>MyLoop Owner Key</strong> (full control, sponsors, licensing) or the event’s <strong>Day-Of Staff PIN</strong> (scorekeeper unlocks, contest leaders, lock/publish) for <strong>${esc(ev.name)}</strong> (${esc(ev.code)}).
          </p>
          <form id="adminPinForm">
            <div class="field">
              <label>MyLoop Owner Key or Day-Of Staff PIN</label>
              <input class="input" type="password" id="adminPinInput" required autocomplete="off" placeholder="Enter Owner Key or Staff PIN" />
            </div>
            <div class="btn-row">
              <button type="submit" class="btn btn-primary">Unlock</button>
              <button type="button" class="btn btn-ghost" id="btnLeaveAdmin">Back to Outing</button>
            </div>
          </form>
        </div>
      `;
    }

    const isOwner = state.adminRole === "owner";
    const tabs = isOwner
      ? [
          { id: "overview", label: "Event & License" },
          { id: "groups", label: `Groups (${state.data.groups.length})` },
          { id: "qr", label: "QR Codes" },
          { id: "sponsors", label: "Sponsors & Contests" },
          { id: "auction", label: `Auction (${state.data.auctionItems.length})` },
          { id: "audit", label: "Overrides & Audit" }
        ]
      : [
          { id: "overview", label: "Day-Of Status" },
          { id: "groups", label: `Scorekeepers (${state.data.groups.length})` },
          { id: "qr", label: "QR Codes" },
          { id: "contests", label: "Contest Leaders" },
          { id: "audit", label: "Overrides & Audit" }
        ];

    if (!tabs.some((t) => t.id === state.adminTab)) {
      state.adminTab = "overview";
    }

    let bodyHtml = "";
    if (state.adminTab === "overview") {
      const expNote = ev.expiresAt
        ? `Active window: <strong>${esc(ev.validFrom || ev.date)}</strong> → <strong>${esc(ev.expiresAt)}</strong>${ev.isExpired ? ' · <span style="color:#fca5a5">EXPIRED</span>' : ""}`
        : "No expiration date set";
      bodyHtml = `
        <div class="card card-gold">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <p class="eyebrow" style="margin:0">Event Lifecycle</p>
            <span class="pill ${isOwner ? "pill-gold" : ""}">${isOwner ? "MYLOOP OWNER" : "DAY-OF STAFF"}</span>
          </div>
          <div class="btn-row" style="margin:10px 0 12px">
            ${["setup", "live", "locked", "published"]
              .map(
                (st) =>
                  `<button type="button" class="btn btn-sm ${ev.status === st ? "btn-primary" : "btn-ghost"}" data-set-status="${st}" ${!isOwner && ev.isExpired ? "disabled" : ""}>${esc(STATUS_META[st].label)}</button>`
              )
              .join("")}
            <a class="btn btn-outline-gold btn-sm" style="margin-left:auto" href="/api/events/${encodeURIComponent(ev.code)}/export.csv${adminCsvQuery()}">Export Results CSV</a>
          </div>
          <p class="muted">${expNote}</p>
        </div>

        ${
          isOwner
            ? `
        <form id="adminEventForm" class="card">
          <div class="section-head"><h2>Owner Event &amp; License Settings</h2></div>
          <div class="grid-2">
            <div class="field"><label>Event Name</label><input class="input" name="name" value="${esc(ev.name)}" /></div>
            <div class="field"><label>Event Date</label><input class="input" type="date" name="date" value="${esc(ev.date)}" /></div>
          </div>
          <div class="grid-2">
            <div class="field"><label>Active Window Start</label><input class="input" type="date" name="validFrom" value="${esc(ev.validFrom)}" /></div>
            <div class="field"><label>Auto-Expire After (prevents event reuse)</label><input class="input" type="date" name="expiresAt" value="${esc(ev.expiresAt)}" /></div>
          </div>
          <div class="grid-3">
            <div class="field">
              <label>Course</label>
              <select class="input" name="courseId">
                <optgroup label="18 holes">
                  ${[
                    ["hillmarsh", "Hill → Marsh"],
                    ["marshhill", "Marsh → Hill"],
                    ["hilljungle", "Hill → Jungle"],
                    ["junglehill", "Jungle → Hill"],
                    ["marshjungle", "Marsh → Jungle"],
                    ["junglemarsh", "Jungle → Marsh"]
                  ]
                    .map(([id, label]) => `<option value="${id}" ${ev.courseId === id ? "selected" : ""}>${label}</option>`)
                    .join("")}
                </optgroup>
                <optgroup label="9 holes">
                  ${[
                    ["hill", "Hill"],
                    ["marsh", "Marsh"],
                    ["jungle", "Jungle"]
                  ]
                    .map(([id, label]) => `<option value="${id}" ${ev.courseId === id ? "selected" : ""}>${label}</option>`)
                    .join("")}
                </optgroup>
              </select>
            </div>
            <div class="field">
              <label>Tee Set</label>
              <select class="input" name="teeId">
                ${[
                  ["copper", "Copper"],
                  ["blue", "Blue"],
                  ["white", "White"],
                  ["green", "Green"],
                  ["yellow", "Yellow"]
                ]
                  .map(([t, label]) => `<option value="${t}" ${ev.teeId === t ? "selected" : ""}>${label}</option>`)
                  .join("")}
              </select>
            </div>
            <div class="field">
              <label>Format</label>
              <select class="input" name="format">
                ${Object.entries(FORMAT_LABELS)
                  .map(([k, v]) => `<option value="${k}" ${ev.format === k ? "selected" : ""}>${esc(v)}</option>`)
                  .join("")}
              </select>
            </div>
          </div>
          <div class="grid-2">
            <div class="field"><label>Start Time</label><input class="input" name="startTime" value="${esc(ev.startTime)}" /></div>
            <div class="field">
              <label>Start Type</label>
              <select class="input" name="startType">
                <option value="shotgun" ${ev.startType === "shotgun" ? "selected" : ""}>Shotgun</option>
                <option value="tee_times" ${ev.startType === "tee_times" ? "selected" : ""}>Tee Times</option>
              </select>
            </div>
          </div>
          <div class="field"><label>Clubhouse / Dinner Note</label><input class="input" name="clubNote" value="${esc(ev.clubNote)}" /></div>
          <div class="field"><label>Update Day-Of Staff PIN (optional; leave unchanged if blank, or set 4+ chars)</label><input class="input" name="newPin" autocomplete="off" placeholder="Leave blank to keep current Staff PIN" /></div>
          <div class="btn-row">
            <button type="submit" class="btn btn-primary btn-sm">Save Owner Settings</button>
            <button type="button" class="btn btn-danger btn-sm" id="btnDisableStaffPin">Disable Staff PIN</button>
          </div>
        </form>
        `
            : `
        <form id="staffNoteForm" class="card">
          <div class="section-head"><h2>Clubhouse / Awards Announcement</h2></div>
          <p class="muted" style="margin-bottom:8px">Event configuration, dates, and sponsor inventory are managed by MyLoop.</p>
          <div class="field"><label>Clubhouse Note</label><input class="input" name="clubNote" value="${esc(ev.clubNote)}" ${ev.isExpired ? "disabled" : ""} /></div>
          <button type="submit" class="btn btn-primary btn-sm" ${ev.isExpired ? "disabled" : ""}>Update Note</button>
        </form>
        `
        }
      `;
    } else if (state.adminTab === "groups") {
      const ownerGroupForms = isOwner
        ? `
        <div class="grid-2" style="align-items:start">
          <form id="addGroupForm" class="card">
            <div class="section-head"><h2>Add Group</h2></div>
            <div class="grid-2">
              <div class="field"><label>Group / Team Name</label><input class="input" name="name" required placeholder="e.g. Oxford Foursome" /></div>
              <div class="field"><label>Flight</label><input class="input" name="flight" value="Gold Flight" /></div>
            </div>
            <div class="grid-2">
              <div class="field"><label>Starting Hole (1–${courseHoleCount()})</label><input class="input" type="number" name="startHole" min="1" max="${courseHoleCount()}" value="1" /></div>
              <div class="field"><label>Cart #</label><input class="input" name="cart" placeholder="Cart 7" /></div>
            </div>
            <div class="field">
              <label>Players (one per line: Name or Name, HCP)</label>
              <textarea class="input" name="players" placeholder="Alex Morgan, 8&#10;Jordan Reed, 12&#10;Sam Patel, 15&#10;Casey Brooks, 18"></textarea>
            </div>
            <button type="submit" class="btn btn-primary btn-sm">Add Group</button>
          </form>

          <form id="csvImportForm" class="card">
            <div class="section-head"><h2>Bulk CSV Roster Import</h2></div>
            <p class="muted" style="margin-bottom:8px">
              Format per line: <code>Group, Flight, StartHole, Cart, Player1(hcp); Player2(hcp); ...</code>
            </p>
            <textarea class="input" name="csv" placeholder="Team Alpha, Gold Flight, 1, Cart 1, Alex(8); Jordan(12); Sam(14); Casey(18)&#10;Team Beta, Black Flight, 2, Cart 2, Taylor(6); Devon(11); Chris(15); Jamie(20)"></textarea>
            <label style="display:flex;align-items:center;gap:8px;margin:8px 0;font-size:13px">
              <input type="checkbox" name="replace" /> Replace existing groups &amp; scores
            </label>
            <button type="submit" class="btn btn-outline-gold btn-sm">Import Roster CSV</button>
          </form>
        </div>`
        : "";

      bodyHtml = `
        ${ownerGroupForms}
        <div class="card">
          <div class="section-head"><h2>${isOwner ? `Current Groups (${state.data.groups.length})` : `Active Scorekeepers (${state.data.groups.length})`}</h2></div>
          ${state.data.groups
            .map(
              (g) => `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 0;border-bottom:1px solid var(--line);flex-wrap:wrap">
                  <div>
                    <strong>${esc(g.name)}</strong> <span class="muted">· ${esc(g.flight)} · Hole ${g.startHole}${g.cart ? ` · ${esc(g.cart)}` : ""}</span>
                    <div class="muted" style="font-size:12px">${esc((g.players || []).map((p) => `${p.name}${p.hcp ? ` (${p.hcp})` : ""}`).join(", "))}</div>
                    <div class="muted" style="font-size:12px">Scorekeeper: ${g.hasKeeper ? `<strong>${esc(g.keeperLabel)}</strong>` : "Unclaimed"}</div>
                  </div>
                  <div class="btn-row">
                    ${g.hasKeeper ? `<button type="button" class="btn btn-ghost btn-sm" data-admin-release="${esc(g.id)}">Unlock Card</button>` : ""}
                    ${isOwner ? `<button type="button" class="btn btn-danger btn-sm" data-admin-del-group="${esc(g.id)}">Delete</button>` : ""}
                  </div>
                </div>`
            )
            .join("")}
        </div>
      `;
    } else if (state.adminTab === "contests") {
      const contestHoles = (state.data.sponsors || []).filter((s) => s.contest);
      bodyHtml = `
        <div class="card">
          <div class="section-head">
            <h2>On-Course Contest Leaders</h2>
            <span class="muted">Sponsor branding is managed by MyLoop</span>
          </div>
          ${
            contestHoles.length
              ? contestHoles
                  .map(
                    (s) => `
                <form class="contest-only-form" data-hole="${s.hole}" style="padding:10px 0;border-bottom:1px solid var(--line)">
                  <div style="display:grid;grid-template-columns:56px 1.2fr 1.2fr auto;gap:8px;align-items:end">
                    <div style="font-family:var(--font-display);font-size:24px;color:var(--gold-bright)">H${s.hole}</div>
                    <div>
                      <div style="font-weight:700;color:var(--cream)">${esc(s.contest)}</div>
                      <div class="muted" style="font-size:12px">Sponsor: ${esc(s.name)}</div>
                    </div>
                    <div class="field" style="margin:0"><label>Current Leader</label><input class="input" name="contestWinner" value="${esc(s.contestWinner)}" placeholder="Name / distance" ${ev.isExpired ? "disabled" : ""} /></div>
                    <button type="submit" class="btn btn-outline-gold btn-sm" ${ev.isExpired ? "disabled" : ""}>Save</button>
                  </div>
                </form>`
                  )
                  .join("")
              : `<p class="muted">No contests configured on this outing.</p>`
          }
        </div>
      `;
    } else if (state.adminTab === "qr") {
      const eventUrl = `${location.origin}/?event=${encodeURIComponent(ev.code)}`;
      const tvUrl = `${location.origin}/?event=${encodeURIComponent(ev.code)}&tv=1`;
      const qr = (u) => (globalThis.OUQR ? globalThis.OUQR.toSvg(u, 170) : "");
      bodyHtml = `
        <div class="card no-print" style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <div>
            <strong>Cart Placard &amp; Clubhouse QR Codes</strong>
            <div class="muted">Print directly for golf cart steering wheels — players scan and land straight in their group.</div>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="btnPrintQr">Print QR Placards</button>
        </div>
        <div class="qr-grid">
          <div class="qr-card">
            <div class="eyebrow">All Players</div>
            <strong>${esc(ev.name)}</strong>
            ${qr(eventUrl)}
            <div style="font-family:var(--font-display);font-size:24px;color:var(--gold-bright)">CODE: ${esc(ev.code)}</div>
            <div class="muted" style="font-size:11px;word-break:break-all">${esc(eventUrl)}</div>
          </div>
          <div class="qr-card">
            <div class="eyebrow">Clubhouse Display</div>
            <strong>Live TV Scoreboard</strong>
            ${qr(tvUrl)}
            <div class="muted" style="font-size:11px;word-break:break-all">${esc(tvUrl)}</div>
          </div>
          ${state.data.groups
            .map((g) => {
              const gUrl = `${location.origin}/?event=${encodeURIComponent(ev.code)}&group=${encodeURIComponent(g.id)}`;
              return `
                <div class="qr-card">
                  <div class="eyebrow">Hole ${g.startHole} · ${esc(g.cart || g.flight)}</div>
                  <strong>${esc(g.name)}</strong>
                  ${qr(gUrl)}
                  <div class="muted" style="font-size:11px">${esc((g.players || []).map((p) => p.name).join(" · "))}</div>
                </div>
              `;
            })
            .join("")}
        </div>
      `;
    } else if (state.adminTab === "sponsors") {
      bodyHtml = `
        <div class="card">
          <div class="section-head">
            <h2>${courseHoleCount()} Hole Sponsors &amp; Contests</h2>
            <span class="muted">Edits sync live to all phones</span>
          </div>
          ${state.data.sponsors
            .map((s) => {
              const isUploaded = Boolean(s.logoUrl && s.logoUrl.startsWith("data:image/"));
              const logoInputVal = isUploaded ? "" : s.logoUrl || "";
              return `
                <form class="sponsor-edit-form" data-hole="${s.hole}" style="padding:12px 0;border-bottom:1px solid var(--line)">
                  <div style="display:grid;grid-template-columns:52px 1.2fr 1.2fr 1fr 1fr auto;gap:8px;align-items:end">
                    <div style="display:flex;flex-direction:column;align-items:center;gap:4px">
                      <div style="font-family:var(--font-display);font-size:22px;line-height:1;color:var(--gold-bright)">H${s.hole}</div>
                      ${renderSponsorBadge(s, "width:34px;height:34px;border-radius:8px;font-size:14px")}
                    </div>
                    <div class="field" style="margin:0"><label>Sponsor</label><input class="input" name="name" value="${esc(s.name)}" /></div>
                    <div class="field" style="margin:0"><label>Tagline</label><input class="input" name="tagline" value="${esc(s.tagline)}" /></div>
                    <div class="field" style="margin:0"><label>Contest</label><input class="input" name="contest" value="${esc(s.contest)}" placeholder="Closest to Pin" /></div>
                    <div class="field" style="margin:0"><label>Contest Leader</label><input class="input" name="contestWinner" value="${esc(s.contestWinner)}" placeholder="Name / dist" /></div>
                    <button type="submit" class="btn btn-outline-gold btn-sm">Save</button>
                  </div>
                  <div style="display:grid;grid-template-columns:52px 1fr 1fr auto;gap:8px;align-items:end;margin-top:8px">
                    <div></div>
                    <div class="field" style="margin:0"><label>Website URL (auto-loads site icon if no logo uploaded)</label><input class="input" name="url" type="url" inputmode="url" value="${esc(s.url)}" placeholder="https://www.ford.com" /></div>
                    <div class="field" style="margin:0"><label>Logo Image URL (optional)</label><input class="input" name="logoUrl" type="url" inputmode="url" value="${esc(logoInputVal)}" placeholder="${isUploaded ? "Uploaded logo saved — paste URL to replace" : "Leave blank to auto-use website icon"}" /></div>
                    <div class="btn-row" style="flex-wrap:nowrap">
                      <label class="btn btn-ghost btn-sm" style="margin:0;cursor:pointer">
                        Upload Logo
                        <input type="file" accept="image/*" class="sponsor-logo-file" data-hole="${s.hole}" hidden />
                      </label>
                      ${s.logoUrl ? `<button type="button" class="btn btn-danger btn-sm sponsor-logo-clear" data-hole="${s.hole}">Clear</button>` : ""}
                    </div>
                  </div>
                </form>`;
            })
            .join("")}
        </div>
      `;
    } else if (state.adminTab === "auction") {
      bodyHtml = `
        <form id="addAuctionForm" class="card">
          <div class="section-head"><h2>Add Silent Auction Item (Browse-Only)</h2></div>
          <div class="grid-3">
            <div class="field"><label>Item #</label><input class="input" name="code" placeholder="07" value="${String(state.data.auctionItems.length + 1).padStart(2, "0")}" /></div>
            <div class="field"><label>Title</label><input class="input" name="title" required placeholder="Foursome at Copper Hills" /></div>
            <div class="field"><label>Est. Value</label><input class="input" name="value" placeholder="$400" /></div>
          </div>
          <div class="grid-2">
            <div class="field"><label>Donor</label><input class="input" name="donor" placeholder="Copper Hills Golf Shop" /></div>
            <div class="field"><label>Notes</label><input class="input" name="note" placeholder="Bidding at live clubhouse table" /></div>
          </div>
          <button type="submit" class="btn btn-primary btn-sm">Add Auction Item</button>
        </form>
        <div class="card">
          <div class="section-head"><h2>Catalog (${state.data.auctionItems.length})</h2></div>
          ${state.data.auctionItems
            .map(
              (a) => `
                <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid var(--line)">
                  <div><strong>#${esc(a.code)} ${esc(a.title)}</strong> <span class="muted">· ${esc(a.donor)} · ${esc(a.value)}</span></div>
                  <button type="button" class="btn btn-danger btn-sm" data-del-auction="${esc(a.id)}">Remove</button>
                </div>`
            )
            .join("")}
        </div>
      `;
    } else if (state.adminTab === "audit") {
      bodyHtml = `
        <form id="overrideScoreForm" class="card card-gold">
          <div class="section-head"><h2>Organizer Score Override</h2><span class="muted">Works even when locked · logged to audit</span></div>
          <div class="grid-3">
            <div class="field">
              <label>Group</label>
              <select class="input" name="groupId" id="ovGroupSelect">
                ${state.data.groups.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label>Player (or Team)</label>
              <select class="input" name="playerId" id="ovPlayerSelect">
                <option value="team">Team (Scramble)</option>
              </select>
            </div>
            <div class="field">
              <label>Hole (1–${courseHoleCount()})</label>
              <input class="input" type="number" name="hole" min="1" max="${courseHoleCount()}" value="1" required />
            </div>
          </div>
          <div class="grid-2">
            <div class="field"><label>New Strokes (blank to clear)</label><input class="input" type="number" name="strokes" min="1" max="20" /></div>
            <div class="field"><label>Reason (required for audit)</label><input class="input" name="reason" required placeholder="e.g. Scorecard verified at scoring table" /></div>
          </div>
          <button type="submit" class="btn btn-primary btn-sm">Apply Audited Override</button>
        </form>

        <div class="card">
          <div class="section-head">
            <h2>Score Audit Log</h2>
            <button type="button" class="btn btn-ghost btn-sm" id="btnRefreshAudit">Refresh</button>
          </div>
          ${
            state.auditRows.length
              ? state.auditRows
                  .map(
                    (a) => `
                      <div style="padding:8px 0;border-bottom:1px solid var(--line);font-size:13px">
                        <div>
                          <strong>${esc(a.groupName || a.groupId)}</strong> · H${a.hole}
                          (${a.oldStrokes == null ? "—" : a.oldStrokes} → <strong>${a.newStrokes == null ? "cleared" : a.newStrokes}</strong>)
                          <span class="pill ${a.actorRole === "organizer" ? "pill-gold" : ""}" style="margin-left:5px;font-size:10px;padding:1px 6px">${esc(a.actorRole)}</span>
                        </div>
                        <div class="muted" style="font-size:12px">${esc(a.actorLabel || "")} · ${esc(a.reason || "")} · ${new Date(a.createdAt).toLocaleTimeString()}</div>
                      </div>`
                  )
                  .join("")
              : `<p class="muted">No score edits recorded yet.</p>`
          }
        </div>
      `;
    }

    return `
      <div class="no-print" style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px;flex-wrap:wrap">
        <div class="admin-tabs" style="margin:0">
          ${tabs
            .map(
              (t) =>
                `<button type="button" class="filter-pill ${state.adminTab === t.id ? "active" : ""}" data-admin-tab="${t.id}">${esc(t.label)}</button>`
            )
            .join("")}
        </div>
        <div class="btn-row">
          ${isOwner ? `<button type="button" class="btn btn-ghost btn-sm" id="btnBackOwnerFromAdmin">Owner Console</button>` : ""}
          <a class="btn btn-outline-gold btn-sm" href="/?event=${encodeURIComponent(state.eventCode || ev.code)}&tv=1" target="_blank" rel="noopener noreferrer">Clubhouse TV ↗</a>
          <a class="btn btn-ghost btn-sm" href="/?event=${encodeURIComponent(state.eventCode || ev.code)}" target="_blank" rel="noopener noreferrer">Player View ↗</a>
        </div>
      </div>
      ${bodyHtml}
    `;
  }

  function syncPlayTabLiveBadges() {
    const group = getSelectedGroup();
    const ev = state.data?.event;
    if (!group || !ev) return;
    document.querySelectorAll("[data-jump-hole]").forEach((btn) => {
      const h = Number(btn.dataset.jumpHole);
      const hasSc =
        ev.format === "scramble"
          ? getScoreValue(group.id, "team", h) != null
          : (group.players || []).some((p) => getScoreValue(group.id, p.id, h) != null);
      btn.classList.toggle("scored", hasSc);
    });
  }

  // ---- Map Mounting ----
  function mountOrUpdateMap() {
    if (!state.data || !globalThis.OUGps) return;
    const ev = state.data.event;
    const mapEl = document.getElementById("outing-map");
    if (state.mapCtrl && (!mapEl || !mapEl._leaflet_id)) {
      destroyMap();
    }
    if (!state.mapCtrl) {
      state.mapCtrl = new globalThis.OUGps.OutingMapController("outing-map", (y) => {
        state.yardage = y;
        const set = (id, val) => {
          const el = document.getElementById(id);
          if (el) el.textContent = val;
        };
        set("yh-front", y.front);
        set("yh-mid", y.mid);
        set("yh-back", y.back);
        set("yh-plays", y.playsLike);
        set(
          "yh-elev",
          y.elevDeltaYd === 0 ? "level" : y.elevDeltaYd > 0 ? `+${y.elevDeltaYd} uphill` : `${y.elevDeltaYd} downhill`
        );
        const badge = document.getElementById("btnGpsReset");
        if (badge) {
          badge.textContent =
            y.source === "live"
              ? `◎ Live GPS${y.accuracy ? ` ±${y.accuracy}m` : ""}`
              : y.source === "tap"
              ? "◎ Tap Distance · Reset"
              : "◎ Tee Box Preview · Tap for GPS";
        }
      });
      state.mapCtrl.init(ev.courseId, ev.teeId, state.holeNum).then(() => {
        state.mapCtrl?.startLiveGps();
        state.mapCtrl?.invalidateSize();
      });
    } else {
      state.mapCtrl.setHole(ev.courseId, ev.teeId, state.holeNum);
      state.mapCtrl.invalidateSize();
    }
  }

  // ---- Event Bindings ----
  function bindLobbyEvents() {
    document.getElementById("joinCodeForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      openEvent(document.getElementById("joinCodeInput")?.value);
    });
  }

  function bindOwnerEvents() {
    document.getElementById("btnOwnerToLobby")?.addEventListener("click", goLobby);
    document.getElementById("btnOwnerSignOut")?.addEventListener("click", () => {
      state.ownerKey = "";
      state.ownerUnlocked = false;
      state.adminRole = null;
      state.adminUnlocked = false;
      sessionStorage.removeItem("ch_outing_owner_key");
      render();
    });
    document.getElementById("ownerKeyForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const key = document.getElementById("ownerKeyInput")?.value.trim();
      if (!key) return;
      try {
        await api("/api/owner/verify", { method: "POST", ownerKey: key });
        state.ownerKey = key;
        state.ownerUnlocked = true;
        sessionStorage.setItem("ch_outing_owner_key", key);
        await loadOwnerEvents();
        showToast("MyLoop Owner Console unlocked");
        render();
      } catch (err) {
        showToast(err.message || "Invalid Owner Key", true);
      }
    });
    document.getElementById("btnNewEvent")?.addEventListener("click", () => {
      state.view = "create";
      syncUrl();
      render();
    });
    document.querySelectorAll("[data-owner-manage]").forEach((btn) => {
      btn.addEventListener("click", () => openEvent(btn.dataset.ownerManage, { mode: "admin" }));
    });
    document.querySelectorAll("[data-owner-delete]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const code = btn.dataset.ownerDelete;
        if (!confirm(`Permanently delete outing ${code} and all its scores?`)) return;
        try {
          await api(`/api/owner/events/${encodeURIComponent(code)}`, {
            method: "DELETE",
            ownerKey: state.ownerKey
          });
          showToast(`Deleted outing ${code}`);
          await loadOwnerEvents();
          render();
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });
  }

  function bindCreateEventHandlers() {
    document.getElementById("btnBackOwner")?.addEventListener("click", async () => {
      state.view = "owner";
      await loadOwnerEvents();
      syncUrl();
      render();
    });
    document.getElementById("createEventForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const body = Object.fromEntries(fd.entries());
      try {
        const res = await api("/api/owner/events", {
          method: "POST",
          ownerKey: state.ownerKey,
          body
        });
        const code = res.state.event.code;
        await loadOwnerEvents();
        showToast(`Provisioned outing ${code}`);
        await openEvent(code, { mode: "admin" });
      } catch (err) {
        showToast(err.message || "Could not provision outing", true);
      }
    });
  }

  function bindGroupPickerEvents() {
    document.getElementById("topBrandBtn")?.addEventListener("click", goLobby);
    document.getElementById("btnChangeEvent")?.addEventListener("click", goLobby);
    document.querySelectorAll("[data-pick-group]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectGroup(btn.dataset.pickGroup, btn.dataset.claim === "1");
      });
    });
  }

  function bindPlayerEvents() {
    document.getElementById("topBrandBtn")?.addEventListener("click", goLobby);

    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.tab = btn.dataset.tab;
        render();
      });
    });

    const stepHole = (delta) => {
      const order = holeOrderForGroup(getSelectedGroup());
      const idx = order.indexOf(state.holeNum);
      const n = order.length || courseHoleCount();
      state.holeNum = order[(idx + delta + n) % n];
      render();
    };

    document.getElementById("btnPrevHole")?.addEventListener("click", () => stepHole(-1));
    document.getElementById("btnNextHole")?.addEventListener("click", () => stepHole(1));
    document.getElementById("btnPrevHoleFromScore")?.addEventListener("click", () => stepHole(-1));
    document.getElementById("btnNextHoleFromScore")?.addEventListener("click", () => stepHole(1));

    document.querySelectorAll("[data-jump-hole]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.holeNum = Number(btn.dataset.jumpHole);
        render();
      });
    });

    document.getElementById("btnGpsReset")?.addEventListener("click", () => {
      state.mapCtrl?.resetToGps();
    });

    document.getElementById("btnGoScoreHole")?.addEventListener("click", () => {
      state.tab = "score";
      render();
    });

    document.getElementById("btnSwitchGroupInline")?.addEventListener("click", () => {
      state.view = "group_pick";
      render();
    });

    // Scorekeeper Lock buttons
    document.getElementById("btnClaimNow")?.addEventListener("click", () => {
      const g = getSelectedGroup();
      if (!g) return;
      claimScorekeeper(g.id, g.cart || g.players?.[0]?.name || "Scorekeeper", false);
    });

    document.getElementById("btnPassKeeper")?.addEventListener("click", () => {
      const g = getSelectedGroup();
      if (g) releaseScorekeeper(g.id);
    });

    document.getElementById("btnForceTakeover")?.addEventListener("click", () => {
      const g = getSelectedGroup();
      if (!g) return;
      if (!confirm(`Take over scoring for ${g.name} from ${g.keeperLabel || "your teammate"}?`)) return;
      claimScorekeeper(g.id, g.cart || "Scorekeeper", true);
    });

    // Score steppers
    document.querySelectorAll("[data-step]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const g = getSelectedGroup();
        if (!g) return;
        const pid = btn.dataset.pid || "team";
        const hole = Number(btn.dataset.hole);
        const hi = state.data.course.holes.find((x) => x.hole === hole);
        const cur = getScoreValue(g.id, pid, hole);
        let next;
        if (cur == null) {
          next = btn.dataset.step === "inc" ? hi.par : Math.max(1, hi.par - 1);
        } else {
          next = Math.max(1, Math.min(20, cur + (btn.dataset.step === "inc" ? 1 : -1)));
        }
        submitScore(g.id, pid, hole, next);
      });
    });

    document.querySelectorAll("[data-set-exact]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const g = getSelectedGroup();
        if (!g) return;
        submitScore(g.id, btn.dataset.pid || "team", Number(btn.dataset.hole), Number(btn.dataset.setExact));
      });
    });

    document.querySelectorAll("[data-select-hole]").forEach((tr) => {
      tr.addEventListener("click", () => {
        state.holeNum = Number(tr.dataset.selectHole);
        render();
      });
    });

    // Leaderboard filters & expand
    document.querySelectorAll("[data-flight]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.flightFilter = btn.dataset.flight;
        render();
      });
    });
    document.querySelectorAll("[data-expand-row]").forEach((row) => {
      row.addEventListener("click", () => {
        const id = row.dataset.expandRow;
        state.expandedRowId = state.expandedRowId === id ? null : id;
        render();
      });
    });

    // More tab actions
    document.getElementById("btnSwitchGroup")?.addEventListener("click", () => {
      state.view = "group_pick";
      syncUrl();
      render();
    });
    document.getElementById("btnSwitchEvent")?.addEventListener("click", goLobby);
    document.getElementById("btnLaunchTv")?.addEventListener("click", () => {
      state.view = "tv";
      startTvRotation();
      syncUrl();
      render();
    });
    document.getElementById("btnLaunchAdmin")?.addEventListener("click", () => {
      state.view = "admin";
      if (state.adminUnlocked) fetchAudit();
      syncUrl();
      render();
    });
  }

  function bindTvEvents() {
    document.getElementById("btnExitTv")?.addEventListener("click", () => {
      clearInterval(state.tvRotateTimer);
      if (window.opener || window.history.length <= 1) {
        window.close();
      }
      state.view = state.adminUnlocked || state.ownerUnlocked ? "admin" : state.groupId ? "player" : "group_pick";
      syncUrl();
      render();
    });
  }

  function bindAdminEvents() {
    document.getElementById("topBrandBtn")?.addEventListener("click", goLobby);
    document.getElementById("btnLeaveAdmin")?.addEventListener("click", () => {
      state.view = state.groupId ? "player" : "group_pick";
      syncUrl();
      render();
    });
    document.getElementById("btnBackOwnerFromAdmin")?.addEventListener("click", async () => {
      closeSocket();
      state.view = "owner";
      await loadOwnerEvents();
      syncUrl();
      render();
    });

    document.getElementById("adminPinForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const secret = document.getElementById("adminPinInput")?.value.trim();
      if (!secret) return;
      try {
        // Send as both X-Owner-Key and X-Admin-Pin — server verifies Owner Key first, then Staff PIN
        const res = await api(`/api/events/${encodeURIComponent(state.eventCode)}/admin/verify`, {
          method: "POST",
          ownerKey: secret,
          adminPin: secret
        });
        state.adminRole = res.role || "staff";
        state.adminUnlocked = true;
        if (state.adminRole === "owner") {
          state.ownerKey = secret;
          state.ownerUnlocked = true;
          state.adminPin = "";
          sessionStorage.setItem("ch_outing_owner_key", secret);
          showToast("Unlocked as MyLoop Owner");
        } else {
          state.adminPin = secret;
          sessionStorage.setItem(`ch_outing_pin_${state.eventCode}`, secret);
          showToast("Unlocked as Day-Of Staff");
        }
        fetchAudit();
        render();
      } catch (err) {
        showToast(err.message || "Invalid Owner Key or Staff PIN", true);
      }
    });

    document.querySelectorAll("[data-admin-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.adminTab = btn.dataset.adminTab;
        if (state.adminTab === "audit") fetchAudit();
        render();
      });
    });

    // Lifecycle buttons
    document.querySelectorAll("[data-set-status]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          const res = await api(`/api/events/${encodeURIComponent(state.eventCode)}/admin/event`, {
            method: "PATCH",
            ...adminAuthOpts(),
            body: { status: btn.dataset.setStatus }
          });
          state.data = res.state;
          showToast(`Event status → ${btn.dataset.setStatus.toUpperCase()}`);
          render();
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });

    // Owner event settings form
    document.getElementById("adminEventForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      if (!String(body.newPin || "").trim()) delete body.newPin;
      try {
        const res = await api(`/api/events/${encodeURIComponent(state.eventCode)}/admin/event`, {
          method: "PATCH",
          ...adminAuthOpts(),
          body
        });
        state.data = res.state;
        showToast("Owner settings saved");
        render();
      } catch (err) {
        showToast(err.message, true);
      }
    });

    document.getElementById("btnDisableStaffPin")?.addEventListener("click", async () => {
      if (!confirm("Disable the Day-Of Staff PIN for this event? Only your MyLoop Owner Key will be able to open Admin.")) return;
      try {
        const res = await api(`/api/events/${encodeURIComponent(state.eventCode)}/admin/event`, {
          method: "PATCH",
          ...adminAuthOpts(),
          body: { newPin: "" }
        });
        state.data = res.state;
        showToast("Day-Of Staff PIN disabled (Owner-only mode)");
        render();
      } catch (err) {
        showToast(err.message, true);
      }
    });

    // Staff clubhouse note form
    document.getElementById("staffNoteForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const res = await api(`/api/events/${encodeURIComponent(state.eventCode)}/admin/event`, {
          method: "PATCH",
          ...adminAuthOpts(),
          body: { clubNote: fd.get("clubNote") }
        });
        state.data = res.state;
        showToast("Clubhouse announcement updated");
        render();
      } catch (err) {
        showToast(err.message, true);
      }
    });

    // Staff contest-leader-only form (cannot alter sponsor branding)
    document.querySelectorAll(".contest-only-form").forEach((form) => {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const hole = Number(form.dataset.hole);
        const fd = new FormData(form);
        try {
          const res = await api(`/api/events/${encodeURIComponent(state.eventCode)}/admin/contests/${hole}`, {
            method: "PUT",
            ...adminAuthOpts(),
            body: { contestWinner: fd.get("contestWinner") }
          });
          state.data = res.state;
          showToast(`Hole ${hole} contest leader updated`);
          render();
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });

    // Add single group (Owner only)
    document.getElementById("addGroupForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const players = String(fd.get("players") || "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line, i) => {
          const [n, h] = line.split(",");
          return { id: `p${i + 1}`, name: (n || "").trim(), hcp: Number(h) || 0 };
        });
      try {
        const res = await api(`/api/events/${encodeURIComponent(state.eventCode)}/admin/groups`, {
          method: "POST",
          ...adminAuthOpts(),
          body: {
            name: fd.get("name"),
            flight: fd.get("flight"),
            startHole: Number(fd.get("startHole")) || 1,
            cart: fd.get("cart"),
            players
          }
        });
        state.data = res.state;
        showToast("Group added");
        render();
      } catch (err) {
        showToast(err.message, true);
      }
    });

    // CSV bulk import (Owner only)
    document.getElementById("csvImportForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const raw = String(fd.get("csv") || "").trim();
      const replace = fd.get("replace") === "on";
      const groups = raw
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !/^group\s*,/i.test(l))
        .map((line) => {
          const cols = line.split(",").map((c) => c.trim());
          const playersRaw = (cols.slice(4).join(",") || "").split(";").map((s) => s.trim()).filter(Boolean);
          const players = playersRaw.map((pStr, i) => {
            const m = pStr.match(/^(.*?)\s*\((-?\d+)\)\s*$/);
            return m
              ? { id: `p${i + 1}`, name: m[1].trim(), hcp: Number(m[2]) }
              : { id: `p${i + 1}`, name: pStr, hcp: 0 };
          });
          return {
            name: cols[0] || "Group",
            flight: cols[1] || "Open",
            startHole: Number(cols[2]) || 1,
            cart: cols[3] || "",
            players
          };
        });
      if (!groups.length) {
        showToast("Paste at least one CSV row", true);
        return;
      }
      try {
        const res = await api(`/api/events/${encodeURIComponent(state.eventCode)}/admin/groups/import`, {
          method: "POST",
          ...adminAuthOpts(),
          body: { groups, replace }
        });
        state.data = res.state;
        showToast(`Imported ${res.imported} groups`);
        render();
      } catch (err) {
        showToast(err.message, true);
      }
    });

    document.querySelectorAll("[data-admin-release]").forEach((btn) => {
      btn.addEventListener("click", () => releaseScorekeeper(btn.dataset.adminRelease));
    });

    document.querySelectorAll("[data-admin-del-group]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!confirm("Delete this group and its scores?")) return;
        try {
          const res = await api(
            `/api/events/${encodeURIComponent(state.eventCode)}/admin/groups/${encodeURIComponent(btn.dataset.adminDelGroup)}`,
            { method: "DELETE", ...adminAuthOpts() }
          );
          state.data = res.state;
          showToast("Group removed");
          render();
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });

    document.getElementById("btnPrintQr")?.addEventListener("click", () => window.print());

    // Sponsor edits (Owner only)
    document.querySelectorAll(".sponsor-edit-form").forEach((form) => {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const hole = Number(form.dataset.hole);
        const existing = state.data.sponsors.find((s) => s.hole === hole) || {};
        const fd = new FormData(form);
        const siteUrl = String(fd.get("url") || "").trim();
        const typedLogoUrl = String(fd.get("logoUrl") || "").trim();
        const isHttp = (v) => /^https?:\/\/\S+$/i.test(v);
        if ((siteUrl && !isHttp(siteUrl)) || (typedLogoUrl && !isHttp(typedLogoUrl))) {
          showToast("Website and logo links must start with https://", true);
          return;
        }
        const finalLogoUrl =
          typedLogoUrl || (existing.logoUrl && existing.logoUrl.startsWith("data:image/") ? existing.logoUrl : "");
        try {
          const res = await api(`/api/events/${encodeURIComponent(state.eventCode)}/admin/sponsors/${hole}`, {
            method: "PUT",
            ...adminAuthOpts(),
            body: {
              ...existing,
              name: fd.get("name"),
              tagline: fd.get("tagline"),
              url: siteUrl,
              logoUrl: finalLogoUrl,
              contest: fd.get("contest"),
              contestWinner: fd.get("contestWinner")
            }
          });
          state.data = res.state;
          showToast(`Hole ${hole} sponsor updated live`);
          render();
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });

    document.querySelectorAll(".sponsor-logo-file").forEach((input) => {
      input.addEventListener("change", async () => {
        const file = input.files?.[0];
        if (!file) return;
        const hole = Number(input.dataset.hole);
        const existing = state.data.sponsors.find((s) => s.hole === hole) || {};
        try {
          const dataUrl = await resizeLogoFile(file);
          const res = await api(`/api/events/${encodeURIComponent(state.eventCode)}/admin/sponsors/${hole}`, {
            method: "PUT",
            ...adminAuthOpts(),
            body: { ...existing, logoUrl: dataUrl }
          });
          state.data = res.state;
          showToast(`Hole ${hole} logo uploaded & synced live`);
          render();
        } catch (err) {
          showToast(err.message || "Could not upload logo", true);
        }
      });
    });

    document.querySelectorAll(".sponsor-logo-clear").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const hole = Number(btn.dataset.hole);
        const existing = state.data.sponsors.find((s) => s.hole === hole) || {};
        try {
          const res = await api(`/api/events/${encodeURIComponent(state.eventCode)}/admin/sponsors/${hole}`, {
            method: "PUT",
            ...adminAuthOpts(),
            body: { ...existing, logoUrl: "" }
          });
          state.data = res.state;
          showToast(`Hole ${hole} custom logo cleared`);
          render();
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });

    // Auction add/delete (Owner only)
    document.getElementById("addAuctionForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      try {
        const res = await api(`/api/events/${encodeURIComponent(state.eventCode)}/admin/auction`, {
          method: "POST",
          ...adminAuthOpts(),
          body
        });
        state.data = res.state;
        showToast("Auction item added");
        render();
      } catch (err) {
        showToast(err.message, true);
      }
    });

    document.querySelectorAll("[data-del-auction]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        try {
          const res = await api(
            `/api/events/${encodeURIComponent(state.eventCode)}/admin/auction/${encodeURIComponent(btn.dataset.delAuction)}`,
            { method: "DELETE", ...adminAuthOpts() }
          );
          state.data = res.state;
          showToast("Auction item removed");
          render();
        } catch (err) {
          showToast(err.message, true);
        }
      });
    });

    // Override score form
    const ovGroup = document.getElementById("ovGroupSelect");
    const ovPlayer = document.getElementById("ovPlayerSelect");
    const populateOvPlayers = () => {
      if (!ovGroup || !ovPlayer) return;
      const g = state.data.groups.find((x) => x.id === ovGroup.value);
      const opts = [`<option value="team">Team (Scramble)</option>`];
      (g?.players || []).forEach((p) => opts.push(`<option value="${esc(p.id)}">${esc(p.name)}</option>`));
      ovPlayer.innerHTML = opts.join("");
    };
    if (ovGroup) {
      populateOvPlayers();
      ovGroup.addEventListener("change", populateOvPlayers);
    }

    document.getElementById("overrideScoreForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const stRaw = String(fd.get("strokes") || "").trim();
      await submitScore(
        fd.get("groupId"),
        fd.get("playerId"),
        Number(fd.get("hole")),
        stRaw === "" ? null : Number(stRaw),
        { asAdmin: true, reason: fd.get("reason") }
      );
    });

    document.getElementById("btnRefreshAudit")?.addEventListener("click", fetchAudit);
  }

  async function goLobby() {
    closeSocket();
    clearInterval(state.tvRotateTimer);
    state.eventCode = "";
    state.groupId = "";
    state.data = null;
    state.view = "lobby";
    syncUrl();
    render();
  }

  // ---- Boot ----
  window.addEventListener("online", () => {
    state.online = true;
    flushQueue();
    if (state.eventCode && state.wsStatus !== "live") connectSocket(state.eventCode);
  });
  window.addEventListener("offline", () => {
    state.online = false;
    updateConnectionPill();
  });

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js?v=15").catch(() => {});
  }

  async function boot() {
    const params = new URLSearchParams(location.search);
    const code = params.get("event");
    const groupId = params.get("group");
    const isTv = params.get("tv") === "1";
    const isAdmin = params.get("admin") === "1";
    const isOwner = params.get("owner") === "1";

    if (state.ownerKey) {
      await loadOwnerEvents();
    }

    if (isOwner) {
      state.view = "owner";
      syncUrl();
      render();
      return;
    }

    if (code) {
      await openEvent(code, {
        groupId: groupId || undefined,
        mode: isTv ? "tv" : isAdmin ? "admin" : undefined
      });
    } else {
      render();
    }
  }

  boot();
})();
