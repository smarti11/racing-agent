import { DurableObject } from "cloudflare:workers";
import {
  OU_COURSES,
  OU_TEES,
  FORMATS,
  DEFAULT_GGGC_SPONSORS,
  DEFAULT_GGGC_AUCTION,
  DEFAULT_GGGC_GROUPS
} from "./ou-courses.js";
import { computeLeaderboard, buildResultsCsv } from "./scoring.js";

const DEFAULT_DEMO_CODE = "GGGC";
const DEFAULT_DEMO_PIN = "2026";
const VALID_STATUSES = new Set(["setup", "live", "locked", "published"]);
const VALID_FORMATS = new Set(FORMATS.map((f) => f.id));

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders
    }
  });
}

function normalizeCode(raw) {
  return String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
}

function makeId(prefix = "id") {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

async function hashPin(code, pin) {
  const data = new TextEncoder().encode(`myloop:${code}:${String(pin || "").trim()}`);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function sanitizePlayers(players) {
  if (!Array.isArray(players)) return [];
  return players
    .map((p, idx) => {
      if (typeof p === "string") {
        const name = p.trim();
        return name ? { id: `p${idx + 1}`, name, hcp: 0 } : null;
      }
      const name = String(p?.name || "").trim();
      if (!name) return null;
      const id = String(p?.id || `p${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || `p${idx + 1}`;
      const hcpNum = Number(p?.hcp);
      const hcp = Number.isFinite(hcpNum) ? Math.max(-10, Math.min(54, Math.round(hcpNum))) : 0;
      return { id, name: name.slice(0, 48), hcp };
    })
    .filter(Boolean)
    .slice(0, 6);
}

// ============================================================================
// EventRegistry Durable Object (SQLite-backed directory of outing events)
// ============================================================================
export class EventRegistry extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS events (
        code TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        date TEXT NOT NULL,
        course_id TEXT NOT NULL,
        format TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/list") {
      const rows = this.sql
        .exec("SELECT code, name, date, course_id, format, status, created_at, updated_at FROM events ORDER BY updated_at DESC")
        .toArray();
      return json({
        events: rows.map((r) => ({
          code: r.code,
          name: r.name,
          date: r.date,
          courseId: r.course_id,
          format: r.format,
          status: r.status,
          createdAt: r.created_at,
          updatedAt: r.updated_at
        }))
      });
    }

    if (request.method === "POST" && url.pathname === "/upsert") {
      const body = await request.json();
      const now = new Date().toISOString();
      this.sql.exec(
        `INSERT INTO events (code, name, date, course_id, format, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(code) DO UPDATE SET
           name = excluded.name,
           date = excluded.date,
           course_id = excluded.course_id,
           format = excluded.format,
           status = excluded.status,
           updated_at = excluded.updated_at`,
        body.code,
        body.name,
        body.date || "",
        body.courseId || "sharf",
        body.format || "scramble",
        body.status || "live",
        body.createdAt || now,
        now
      );
      return json({ ok: true });
    }

    if (request.method === "DELETE" && url.pathname.startsWith("/remove/")) {
      const code = normalizeCode(url.pathname.slice("/remove/".length));
      this.sql.exec("DELETE FROM events WHERE code = ?", code);
      return json({ ok: true });
    }

    return json({ error: "Not found" }, 404);
  }
}

// ============================================================================
// OutingRoom Durable Object (SQLite-backed state + WebSocket real-time hub)
// ============================================================================
export class OutingRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.initSchema();
  }

  initSchema() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS event_meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        date TEXT NOT NULL,
        course_id TEXT NOT NULL,
        tee_id TEXT NOT NULL,
        format TEXT NOT NULL,
        start_type TEXT NOT NULL,
        start_time TEXT NOT NULL,
        status TEXT NOT NULL,
        admin_pin_hash TEXT NOT NULL,
        club_note TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS groups (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        flight TEXT NOT NULL DEFAULT 'Open',
        start_hole INTEGER NOT NULL DEFAULT 1,
        tee_time TEXT NOT NULL DEFAULT '',
        cart TEXT NOT NULL DEFAULT '',
        players_json TEXT NOT NULL,
        keeper_token TEXT,
        keeper_label TEXT,
        keeper_claimed_at TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS scores (
        group_id TEXT NOT NULL,
        player_id TEXT NOT NULL,
        hole INTEGER NOT NULL,
        strokes INTEGER,
        updated_by_token TEXT,
        updated_by_role TEXT,
        updated_by_label TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (group_id, player_id, hole)
      );

      CREATE TABLE IF NOT EXISTS score_audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        mutation_id TEXT UNIQUE,
        group_id TEXT NOT NULL,
        group_name TEXT,
        player_id TEXT NOT NULL,
        hole INTEGER NOT NULL,
        old_strokes INTEGER,
        new_strokes INTEGER,
        actor_role TEXT NOT NULL,
        actor_label TEXT,
        reason TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sponsors (
        hole INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        tagline TEXT NOT NULL DEFAULT '',
        url TEXT NOT NULL DEFAULT '',
        accent TEXT NOT NULL DEFAULT '#c8a33a',
        logo_url TEXT NOT NULL DEFAULT '',
        contest TEXT NOT NULL DEFAULT '',
        contest_winner TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS auction_items (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        title TEXT NOT NULL,
        donor TEXT NOT NULL DEFAULT '',
        value TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        sort_order INTEGER NOT NULL DEFAULT 0
      );
    `);
  }

  getEventRow() {
    const rows = this.sql.exec("SELECT * FROM event_meta WHERE id = 1").toArray();
    return rows[0] || null;
  }

  getGroupsRaw() {
    return this.sql
      .exec("SELECT * FROM groups ORDER BY sort_order ASC, start_hole ASC, name ASC")
      .toArray()
      .map((r) => ({
        id: r.id,
        name: r.name,
        flight: r.flight,
        startHole: r.start_hole,
        teeTime: r.tee_time,
        cart: r.cart,
        players: JSON.parse(r.players_json || "[]"),
        keeperToken: r.keeper_token || null,
        keeperLabel: r.keeper_label || "",
        keeperClaimedAt: r.keeper_claimed_at || null,
        sortOrder: r.sort_order
      }));
  }

  getScoresRaw() {
    return this.sql
      .exec("SELECT group_id, player_id, hole, strokes, updated_by_role, updated_by_label, updated_at FROM scores")
      .toArray()
      .map((r) => ({
        groupId: r.group_id,
        playerId: r.player_id,
        hole: r.hole,
        strokes: r.strokes,
        updatedByRole: r.updated_by_role,
        updatedByLabel: r.updated_by_label,
        updatedAt: r.updated_at
      }));
  }

  getSponsors() {
    return this.sql
      .exec("SELECT hole, name, tagline, url, accent, logo_url, contest, contest_winner FROM sponsors ORDER BY hole ASC")
      .toArray()
      .map((r) => ({
        hole: r.hole,
        name: r.name,
        tagline: r.tagline,
        url: r.url,
        accent: r.accent,
        logoUrl: r.logo_url,
        contest: r.contest,
        contestWinner: r.contest_winner
      }));
  }

  getAuctionItems() {
    return this.sql
      .exec("SELECT id, code, title, donor, value, note, sort_order FROM auction_items ORDER BY sort_order ASC, code ASC")
      .toArray()
      .map((r) => ({
        id: r.id,
        code: r.code,
        title: r.title,
        donor: r.donor,
        value: r.value,
        note: r.note,
        sortOrder: r.sort_order
      }));
  }

  buildState(deviceToken = "") {
    const ev = this.getEventRow();
    if (!ev) return null;
    const eventObj = {
      code: ev.code,
      name: ev.name,
      date: ev.date,
      courseId: ev.course_id,
      teeId: ev.tee_id,
      format: ev.format,
      startType: ev.start_type,
      startTime: ev.start_time,
      status: ev.status,
      clubNote: ev.club_note || "",
      createdAt: ev.created_at,
      updatedAt: ev.updated_at
    };
    const groupsRaw = this.getGroupsRaw();
    const scores = this.getScoresRaw();
    const leaderboard = computeLeaderboard({ event: eventObj, groups: groupsRaw, scores });

    const groups = groupsRaw.map((g) => ({
      id: g.id,
      name: g.name,
      flight: g.flight,
      startHole: g.startHole,
      teeTime: g.teeTime,
      cart: g.cart,
      players: g.players,
      hasKeeper: Boolean(g.keeperToken),
      isYouKeeper: Boolean(deviceToken && g.keeperToken && g.keeperToken === deviceToken),
      keeperLabel: g.keeperLabel || "",
      keeperClaimedAt: g.keeperClaimedAt
    }));

    return {
      event: eventObj,
      course: OU_COURSES[ev.course_id] || OU_COURSES.sharf,
      groups,
      scores,
      leaderboard,
      sponsors: this.getSponsors(),
      auctionItems: this.getAuctionItems(),
      connectedClients: this.ctx.getWebSockets().length,
      serverTime: new Date().toISOString()
    };
  }

  async syncRegistry() {
    const ev = this.getEventRow();
    if (!ev) return;
    try {
      const reg = this.env.EVENT_REGISTRY.get(this.env.EVENT_REGISTRY.idFromName("registry"));
      await reg.fetch("https://registry/upsert", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          code: ev.code,
          name: ev.name,
          date: ev.date,
          courseId: ev.course_id,
          format: ev.format,
          status: ev.status,
          createdAt: ev.created_at
        })
      });
    } catch {
      // Non-fatal if registry update races during local dev shutdown
    }
  }

  broadcast(kind = "update") {
    const sockets = this.ctx.getWebSockets();
    if (!sockets.length) return;
    // Build a shared base payload; per-socket deviceToken customizes isYouKeeper
    for (const ws of sockets) {
      try {
        const attachment = ws.deserializeAttachment() || {};
        const state = this.buildState(attachment.deviceToken || "");
        ws.send(JSON.stringify({ type: kind, state }));
      } catch {
        try {
          ws.close(1011, "Broadcast error");
        } catch {}
      }
    }
  }

  async verifyAdmin(request, ev) {
    const url = new URL(request.url);
    const pin = request.headers.get("x-admin-pin") || url.searchParams.get("pin") || "";
    if (!pin) return false;
    const hashed = await hashPin(ev.code, pin);
    return hashed === ev.admin_pin_hash;
  }

  async seedDefaultDemo(code) {
    const now = new Date().toISOString();
    const pinHash = await hashPin(code, DEFAULT_DEMO_PIN);
    this.sql.exec(
      `INSERT INTO event_meta (id, code, name, date, course_id, tee_id, format, start_type, start_time, status, admin_pin_hash, club_note, created_at, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      code,
      "Golden Grizzlies Golf Classic",
      new Date().toISOString().slice(0, 10),
      "sharf",
      "gold",
      "scramble",
      "shotgun",
      "9:00 AM",
      "live",
      pinHash,
      "Dinner & awards in the Steve Sharf Clubhouse at 2:30 PM · Silent auction tables close 2:15 PM.",
      now,
      now
    );

    DEFAULT_GGGC_GROUPS.forEach((g, idx) => {
      const gid = `grp_${idx + 1}`;
      const players = sanitizePlayers(g.players);
      this.sql.exec(
        `INSERT INTO groups (id, name, flight, start_hole, tee_time, cart, players_json, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        gid,
        g.name,
        g.flight,
        g.startHole,
        "9:00 AM",
        g.cart,
        JSON.stringify(players),
        idx
      );
    });

    // Seed realistic in-progress scramble scores for groups 2..6 so leaderboard feels alive immediately,
    // while leaving Group 1 (Team Tooman) open for instant claim & live scoring!
    // Sharf front-9 pars: 4, 4, 3, 4, 4, 5, 3, 4, 5 (36)
    const sampleTeamScores = {
      grp_2: [3, 4, 2, 4, 3, 4, 3, 4, 5], // -4 thru 9 on Sharf
      grp_3: [4, 3, 3, 4, 4, 4, 3, 4],    // -2 thru 8
      grp_4: [4, 4, 3, 4, 4, 5, 3],       // E thru 7
      grp_5: [3, 4, 3, 4, 4, 5],          // -1 thru 6
      grp_6: [4, 4, 2, 4, 3, 5, 3]        // -2 thru 7
    };
    for (const [gid, arr] of Object.entries(sampleTeamScores)) {
      arr.forEach((st, i) => {
        const hole = i + 1;
        this.sql.exec(
          `INSERT INTO scores (group_id, player_id, hole, strokes, updated_by_role, updated_by_label, updated_at)
           VALUES (?, 'team', ?, ?, 'organizer', 'Starter seed', ?)`,
          gid,
          hole,
          st,
          now
        );
      });
    }

    for (const sp of DEFAULT_GGGC_SPONSORS) {
      this.sql.exec(
        `INSERT INTO sponsors (hole, name, tagline, url, accent, logo_url, contest, contest_winner)
         VALUES (?, ?, ?, ?, ?, '', ?, '')`,
        sp.hole,
        sp.name,
        sp.tagline,
        sp.url,
        sp.accent,
        sp.contest
      );
    }

    DEFAULT_GGGC_AUCTION.forEach((item, idx) => {
      this.sql.exec(
        `INSERT INTO auction_items (id, code, title, donor, value, note, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        `auc_${idx + 1}`,
        item.code,
        item.title,
        item.donor,
        item.value,
        item.note,
        idx
      );
    });

    await this.syncRegistry();
  }

  async createNewEvent(code, payload) {
    if (this.getEventRow()) {
      return { error: `Event code ${code} already exists.`, status: 409 };
    }
    const now = new Date().toISOString();
    const courseId = OU_COURSES[payload.courseId] ? payload.courseId : "sharf";
    const teeId = OU_TEES.some((t) => t.id === payload.teeId) ? payload.teeId : "gold";
    const format = VALID_FORMATS.has(payload.format) ? payload.format : "scramble";
    const startType = payload.startType === "tee_times" ? "tee_times" : "shotgun";
    const startTime = String(payload.startTime || "9:00 AM").trim().slice(0, 32);
    const status = VALID_STATUSES.has(payload.status) ? payload.status : "live";
    const name = String(payload.name || `OU Outing ${code}`).trim().slice(0, 80);
    const date = String(payload.date || now.slice(0, 10)).trim().slice(0, 20);
    const pin = String(payload.pin || DEFAULT_DEMO_PIN).trim();
    if (pin.length < 4) {
      return { error: "Organizer PIN must be at least 4 characters.", status: 400 };
    }
    const pinHash = await hashPin(code, pin);
    const clubNote = String(payload.clubNote || "Steve Sharf Clubhouse · Oakland University Golf & Learning Center").trim().slice(0, 240);

    this.sql.exec(
      `INSERT INTO event_meta (id, code, name, date, course_id, tee_id, format, start_type, start_time, status, admin_pin_hash, club_note, created_at, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      code,
      name,
      date,
      courseId,
      teeId,
      format,
      startType,
      startTime,
      status,
      pinHash,
      clubNote,
      now,
      now
    );

    // Seed default 18 sponsors (editable in admin)
    for (const sp of DEFAULT_GGGC_SPONSORS) {
      this.sql.exec(
        `INSERT INTO sponsors (hole, name, tagline, url, accent, logo_url, contest, contest_winner)
         VALUES (?, ?, ?, ?, ?, '', ?, '')`,
        sp.hole,
        sp.name,
        sp.tagline,
        sp.url,
        sp.accent,
        sp.contest
      );
    }

    // Optional starter groups or 4 blank groups so the organizer can start immediately
    const initialGroups =
      Array.isArray(payload.groups) && payload.groups.length
        ? payload.groups
        : [
            { name: "Group 1", flight: "Flight A", startHole: 1, cart: "Cart 1", players: [{ name: "Player 1", hcp: 10 }, { name: "Player 2", hcp: 14 }, { name: "Player 3", hcp: 16 }, { name: "Player 4", hcp: 18 }] },
            { name: "Group 2", flight: "Flight A", startHole: 2, cart: "Cart 2", players: [{ name: "Player 1", hcp: 8 }, { name: "Player 2", hcp: 12 }, { name: "Player 3", hcp: 15 }, { name: "Player 4", hcp: 20 }] }
          ];

    initialGroups.forEach((g, idx) => {
      const players = sanitizePlayers(g.players);
      this.sql.exec(
        `INSERT INTO groups (id, name, flight, start_hole, tee_time, cart, players_json, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        makeId("grp"),
        String(g.name || `Group ${idx + 1}`).trim().slice(0, 60),
        String(g.flight || "Open").trim().slice(0, 40),
        Math.max(1, Math.min(18, Number(g.startHole) || 1)),
        String(g.teeTime || startTime).trim().slice(0, 24),
        String(g.cart || "").trim().slice(0, 24),
        JSON.stringify(players),
        idx
      );
    });

    await this.syncRegistry();
    return { ok: true };
  }

  async webSocketMessage(ws, message) {
    try {
      const msg = JSON.parse(String(message));
      if (msg.type === "ping") {
        ws.send(JSON.stringify({ type: "pong", t: Date.now() }));
      } else if (msg.type === "hello" && typeof msg.deviceToken === "string") {
        ws.serializeAttachment({ deviceToken: msg.deviceToken.slice(0, 64) });
        const state = this.buildState(msg.deviceToken.slice(0, 64));
        if (state) ws.send(JSON.stringify({ type: "state", state }));
      }
    } catch {
      // Ignore malformed frames
    }
  }

  async webSocketClose(ws) {
    try {
      ws.close();
    } catch {}
  }

  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    const deviceToken = (request.headers.get("x-device-token") || url.searchParams.get("token") || "").slice(0, 64);

    // WebSocket upgrade
    if (path === "/ws" && request.headers.get("upgrade")?.toLowerCase() === "websocket") {
      const code = normalizeCode(url.searchParams.get("code") || "");
      if (!this.getEventRow() && code === DEFAULT_DEMO_CODE) {
        await this.seedDefaultDemo(DEFAULT_DEMO_CODE);
      }
      if (!this.getEventRow()) {
        return json({ error: "Event not found" }, 404);
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ deviceToken });
      const state = this.buildState(deviceToken);
      server.send(JSON.stringify({ type: "state", state }));
      return new Response(null, { status: 101, webSocket: client });
    }

    // Create event
    if (request.method === "POST" && path === "/create") {
      const body = await request.json();
      const code = normalizeCode(body.code);
      if (!code || code.length < 3) {
        return json({ error: "Event code must be 3–8 letters/numbers." }, 400);
      }
      const res = await this.createNewEvent(code, body);
      if (res.error) return json({ error: res.error }, res.status || 400);
      return json({ ok: true, state: this.buildState(deviceToken) }, 201);
    }

    // Auto-seed default GGGC demo event on first access
    const reqCode = normalizeCode(url.searchParams.get("code") || "");
    if (!this.getEventRow() && reqCode === DEFAULT_DEMO_CODE) {
      await this.seedDefaultDemo(DEFAULT_DEMO_CODE);
    }

    const ev = this.getEventRow();
    if (!ev) {
      return json({ error: "Event not found. Check your event code." }, 404);
    }

    // GET /state
    if (request.method === "GET" && path === "/state") {
      return json(this.buildState(deviceToken));
    }

    // GET /export.csv
    if (request.method === "GET" && path === "/export.csv") {
      const isAdmin = await this.verifyAdmin(request, ev);
      if (!isAdmin && ev.status !== "published") {
        return json({ error: "Organizer PIN required until results are published." }, 403);
      }
      const state = this.buildState(deviceToken);
      const csv = buildResultsCsv({ event: state.event, leaderboard: state.leaderboard });
      return new Response(csv, {
        status: 200,
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="${ev.code.toLowerCase()}-results.csv"`,
          "cache-control": "no-store"
        }
      });
    }

    // POST /claim
    if (request.method === "POST" && path === "/claim") {
      if (!deviceToken) return json({ error: "Missing device token." }, 400);
      const body = await request.json();
      const groupId = String(body.groupId || "");
      const label = String(body.label || "").trim().slice(0, 40);
      const force = Boolean(body.force);
      const isAdmin = await this.verifyAdmin(request, ev);

      const gRows = this.sql.exec("SELECT * FROM groups WHERE id = ?", groupId).toArray();
      if (!gRows.length) return json({ error: "Group not found." }, 404);
      const g = gRows[0];

      if (g.keeper_token && g.keeper_token !== deviceToken && !isAdmin && !force) {
        return json(
          {
            error: `${g.keeper_label || "Another phone"} is currently scorekeeper for ${g.name}. Ask them to tap “Pass scorekeeper”, or confirm takeover if their battery died.`,
            code: "KEEPER_LOCKED",
            keeperLabel: g.keeper_label || "Teammate"
          },
          409
        );
      }

      const now = new Date().toISOString();
      // Release any other group this same device held (one group per phone)
      this.sql.exec(
        "UPDATE groups SET keeper_token = NULL, keeper_label = NULL, keeper_claimed_at = NULL WHERE keeper_token = ? AND id != ?",
        deviceToken,
        groupId
      );
      this.sql.exec(
        "UPDATE groups SET keeper_token = ?, keeper_label = ?, keeper_claimed_at = ? WHERE id = ?",
        deviceToken,
        label || g.cart || "Scorekeeper",
        now,
        groupId
      );
      this.broadcast("update");
      return json({ ok: true, state: this.buildState(deviceToken) });
    }

    // POST /release
    if (request.method === "POST" && path === "/release") {
      const body = await request.json();
      const groupId = String(body.groupId || "");
      const isAdmin = await this.verifyAdmin(request, ev);
      const gRows = this.sql.exec("SELECT * FROM groups WHERE id = ?", groupId).toArray();
      if (!gRows.length) return json({ error: "Group not found." }, 404);
      const g = gRows[0];
      if (!isAdmin && g.keeper_token && g.keeper_token !== deviceToken) {
        return json({ error: "Only the current scorekeeper or organizer can release the card." }, 403);
      }
      this.sql.exec(
        "UPDATE groups SET keeper_token = NULL, keeper_label = NULL, keeper_claimed_at = NULL WHERE id = ?",
        groupId
      );
      this.broadcast("update");
      return json({ ok: true, state: this.buildState(deviceToken) });
    }

    // POST /scores (supports single entry or batch offline queue replay)
    if (request.method === "POST" && path === "/scores") {
      const body = await request.json();
      const isAdmin = await this.verifyAdmin(request, ev);
      const entries = Array.isArray(body.entries) ? body.entries : [body];
      if (!entries.length || entries.length > 100) {
        return json({ error: "Invalid score batch." }, 400);
      }

      if (!isAdmin && ev.status !== "live") {
        const msg =
          ev.status === "setup"
            ? "Scoring has not opened yet (event is in Setup)."
            : "Scoring is locked by the organizer.";
        return json({ error: msg, code: "EVENT_NOT_LIVE" }, 403);
      }

      const now = new Date().toISOString();
      const applied = [];
      const skipped = [];

      for (const entry of entries) {
        const groupId = String(entry.groupId || "");
        const playerId = String(entry.playerId || "team").slice(0, 32) || "team";
        const hole = Number(entry.hole);
        const strokesRaw = entry.strokes;
        const strokes = strokesRaw == null || strokesRaw === "" ? null : Number(strokesRaw);
        const mutationId = entry.mutationId ? String(entry.mutationId).slice(0, 64) : null;
        const reason = String(entry.reason || "").trim().slice(0, 140);

        if (!groupId || !Number.isInteger(hole) || hole < 1 || hole > 18) {
          return json({ error: "Invalid group or hole number." }, 400);
        }
        if (strokes !== null && (!Number.isInteger(strokes) || strokes < 1 || strokes > 20)) {
          return json({ error: "Strokes must be an integer between 1 and 20 (or null to clear)." }, 400);
        }

        // Idempotent offline replay check
        if (mutationId) {
          const dup = this.sql.exec("SELECT id FROM score_audit WHERE mutation_id = ?", mutationId).toArray();
          if (dup.length) {
            skipped.push(mutationId);
            continue;
          }
        }

        const gRows = this.sql.exec("SELECT id, name, keeper_token, keeper_label FROM groups WHERE id = ?", groupId).toArray();
        if (!gRows.length) return json({ error: `Group ${groupId} not found.` }, 404);
        const g = gRows[0];

        if (!isAdmin) {
          if (!deviceToken || g.keeper_token !== deviceToken) {
            return json(
              {
                error: "You are not the active scorekeeper for this group.",
                code: "NOT_KEEPER"
              },
              403
            );
          }
        }

        const existingRows = this.sql
          .exec("SELECT strokes FROM scores WHERE group_id = ? AND player_id = ? AND hole = ?", groupId, playerId, hole)
          .toArray();
        const oldStrokes = existingRows.length ? existingRows[0].strokes : null;

        const actorRole = isAdmin ? "organizer" : "keeper";
        const actorLabel = isAdmin
          ? String(entry.actorLabel || "Organizer").slice(0, 40)
          : g.keeper_label || "Scorekeeper";

        if (strokes === null) {
          this.sql.exec(
            "DELETE FROM scores WHERE group_id = ? AND player_id = ? AND hole = ?",
            groupId,
            playerId,
            hole
          );
        } else {
          this.sql.exec(
            `INSERT INTO scores (group_id, player_id, hole, strokes, updated_by_token, updated_by_role, updated_by_label, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(group_id, player_id, hole) DO UPDATE SET
               strokes = excluded.strokes,
               updated_by_token = excluded.updated_by_token,
               updated_by_role = excluded.updated_by_role,
               updated_by_label = excluded.updated_by_label,
               updated_at = excluded.updated_at`,
            groupId,
            playerId,
            hole,
            strokes,
            isAdmin ? "organizer" : deviceToken,
            actorRole,
            actorLabel,
            now
          );
        }

        this.sql.exec(
          `INSERT INTO score_audit (mutation_id, group_id, group_name, player_id, hole, old_strokes, new_strokes, actor_role, actor_label, reason, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          mutationId,
          groupId,
          g.name,
          playerId,
          hole,
          oldStrokes,
          strokes,
          actorRole,
          actorLabel,
          reason || (isAdmin ? "Organizer adjustment" : "Live score entry"),
          now
        );
        applied.push({ groupId, playerId, hole, strokes, mutationId });
      }

      if (applied.length) {
        this.broadcast("update");
      }
      return json({ ok: true, applied, skipped, state: this.buildState(deviceToken) });
    }

    // ---- ADMIN ROUTES (PIN required) ----
    if (path === "/admin/verify" && request.method === "POST") {
      const ok = await this.verifyAdmin(request, ev);
      return ok ? json({ ok: true }) : json({ error: "Invalid organizer PIN." }, 403);
    }

    if (path === "/audit" && request.method === "GET") {
      if (!(await this.verifyAdmin(request, ev))) {
        return json({ error: "Organizer PIN required." }, 403);
      }
      const rows = this.sql
        .exec("SELECT * FROM score_audit ORDER BY id DESC LIMIT 250")
        .toArray()
        .map((r) => ({
          id: r.id,
          groupId: r.group_id,
          groupName: r.group_name,
          playerId: r.player_id,
          hole: r.hole,
          oldStrokes: r.old_strokes,
          newStrokes: r.new_strokes,
          actorRole: r.actor_role,
          actorLabel: r.actor_label,
          reason: r.reason,
          createdAt: r.created_at
        }));
      return json({ audit: rows });
    }

    if (path.startsWith("/admin/")) {
      if (!(await this.verifyAdmin(request, ev))) {
        return json({ error: "Invalid or missing organizer PIN." }, 403);
      }
      const now = new Date().toISOString();

      // PATCH /admin/event
      if (path === "/admin/event" && request.method === "PATCH") {
        const body = await request.json();
        const name = body.name != null ? String(body.name).trim().slice(0, 80) : ev.name;
        const date = body.date != null ? String(body.date).trim().slice(0, 20) : ev.date;
        const courseId = body.courseId && OU_COURSES[body.courseId] ? body.courseId : ev.course_id;
        const teeId = body.teeId && OU_TEES.some((t) => t.id === body.teeId) ? body.teeId : ev.tee_id;
        const format = body.format && VALID_FORMATS.has(body.format) ? body.format : ev.format;
        const startType = body.startType === "tee_times" ? "tee_times" : body.startType === "shotgun" ? "shotgun" : ev.start_type;
        const startTime = body.startTime != null ? String(body.startTime).trim().slice(0, 32) : ev.start_time;
        const status = body.status && VALID_STATUSES.has(body.status) ? body.status : ev.status;
        const clubNote = body.clubNote != null ? String(body.clubNote).trim().slice(0, 240) : ev.club_note;
        let pinHash = ev.admin_pin_hash;
        if (body.newPin && String(body.newPin).trim().length >= 4) {
          pinHash = await hashPin(ev.code, body.newPin);
        }

        this.sql.exec(
          `UPDATE event_meta SET
            name = ?, date = ?, course_id = ?, tee_id = ?, format = ?,
            start_type = ?, start_time = ?, status = ?, admin_pin_hash = ?,
            club_note = ?, updated_at = ?
           WHERE id = 1`,
          name || ev.name,
          date,
          courseId,
          teeId,
          format,
          startType,
          startTime,
          status,
          pinHash,
          clubNote,
          now
        );
        await this.syncRegistry();
        this.broadcast("update");
        return json({ ok: true, state: this.buildState(deviceToken) });
      }

      // POST /admin/groups (upsert one group)
      if (path === "/admin/groups" && request.method === "POST") {
        const body = await request.json();
        const id = body.id ? String(body.id).slice(0, 36) : makeId("grp");
        const name = String(body.name || "").trim().slice(0, 60);
        if (!name) return json({ error: "Group name is required." }, 400);
        const flight = String(body.flight || "Open").trim().slice(0, 40) || "Open";
        const startHole = Math.max(1, Math.min(18, Number(body.startHole) || 1));
        const teeTime = String(body.teeTime || ev.start_time).trim().slice(0, 24);
        const cart = String(body.cart || "").trim().slice(0, 24);
        const players = sanitizePlayers(body.players);
        const existing = this.sql.exec("SELECT id FROM groups WHERE id = ?", id).toArray();

        if (existing.length) {
          this.sql.exec(
            `UPDATE groups SET name = ?, flight = ?, start_hole = ?, tee_time = ?, cart = ?, players_json = ?
             WHERE id = ?`,
            name,
            flight,
            startHole,
            teeTime,
            cart,
            JSON.stringify(players),
            id
          );
        } else {
          const maxRow = this.sql.exec("SELECT COALESCE(MAX(sort_order), -1) AS m FROM groups").toArray()[0];
          this.sql.exec(
            `INSERT INTO groups (id, name, flight, start_hole, tee_time, cart, players_json, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            id,
            name,
            flight,
            startHole,
            teeTime,
            cart,
            JSON.stringify(players),
            (maxRow?.m ?? -1) + 1
          );
        }
        this.broadcast("update");
        return json({ ok: true, groupId: id, state: this.buildState(deviceToken) });
      }

      // POST /admin/groups/import (bulk CSV import)
      if (path === "/admin/groups/import" && request.method === "POST") {
        const body = await request.json();
        const list = Array.isArray(body.groups) ? body.groups : [];
        if (!list.length || list.length > 72) {
          return json({ error: "Provide between 1 and 72 groups." }, 400);
        }
        if (body.replace) {
          this.sql.exec("DELETE FROM scores");
          this.sql.exec("DELETE FROM groups");
        }
        const maxRow = this.sql.exec("SELECT COALESCE(MAX(sort_order), -1) AS m FROM groups").toArray()[0];
        let order = (maxRow?.m ?? -1) + 1;
        for (const g of list) {
          const name = String(g.name || "").trim().slice(0, 60);
          if (!name) continue;
          const players = sanitizePlayers(g.players);
          this.sql.exec(
            `INSERT INTO groups (id, name, flight, start_hole, tee_time, cart, players_json, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            makeId("grp"),
            name,
            String(g.flight || "Open").trim().slice(0, 40) || "Open",
            Math.max(1, Math.min(18, Number(g.startHole) || 1)),
            String(g.teeTime || ev.start_time).trim().slice(0, 24),
            String(g.cart || "").trim().slice(0, 24),
            JSON.stringify(players),
            order++
          );
        }
        this.broadcast("update");
        return json({ ok: true, imported: list.length, state: this.buildState(deviceToken) });
      }

      // DELETE /admin/groups/:groupId
      if (path.startsWith("/admin/groups/") && request.method === "DELETE") {
        const gid = decodeURIComponent(path.slice("/admin/groups/".length));
        this.sql.exec("DELETE FROM scores WHERE group_id = ?", gid);
        this.sql.exec("DELETE FROM groups WHERE id = ?", gid);
        this.broadcast("update");
        return json({ ok: true, state: this.buildState(deviceToken) });
      }

      // PUT /admin/sponsors/:hole
      if (path.startsWith("/admin/sponsors/") && request.method === "PUT") {
        const hole = Number(path.slice("/admin/sponsors/".length));
        if (!Number.isInteger(hole) || hole < 1 || hole > 18) {
          return json({ error: "Hole must be 1–18." }, 400);
        }
        const body = await request.json();
        const name = String(body.name || `Hole ${hole} Sponsor`).trim().slice(0, 80);
        const tagline = String(body.tagline || "").trim().slice(0, 120);
        const spUrl = String(body.url || "").trim().slice(0, 200);
        const safeUrl = /^https?:\/\//i.test(spUrl) ? spUrl : "";
        const accent = /^#[0-9a-fA-F]{6}$/.test(String(body.accent || "")) ? body.accent : "#c8a33a";
        const rawLogo = String(body.logoUrl || "").trim();
        let logoUrl = "";
        if (/^https?:\/\//i.test(rawLogo)) {
          logoUrl = rawLogo.slice(0, 300);
        } else if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(rawLogo) && rawLogo.length <= 49152) {
          logoUrl = rawLogo;
        }
        const contest = String(body.contest || "").trim().slice(0, 60);
        const contestWinner = String(body.contestWinner || "").trim().slice(0, 80);

        this.sql.exec(
          `INSERT INTO sponsors (hole, name, tagline, url, accent, logo_url, contest, contest_winner)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(hole) DO UPDATE SET
             name = excluded.name,
             tagline = excluded.tagline,
             url = excluded.url,
             accent = excluded.accent,
             logo_url = excluded.logo_url,
             contest = excluded.contest,
             contest_winner = excluded.contest_winner`,
          hole,
          name,
          tagline,
          safeUrl,
          accent,
          logoUrl,
          contest,
          contestWinner
        );
        this.broadcast("update");
        return json({ ok: true, state: this.buildState(deviceToken) });
      }

      // POST /admin/auction
      if (path === "/admin/auction" && request.method === "POST") {
        const body = await request.json();
        const id = body.id ? String(body.id).slice(0, 36) : makeId("auc");
        const title = String(body.title || "").trim().slice(0, 90);
        if (!title) return json({ error: "Auction item title is required." }, 400);
        const code = String(body.code || "01").trim().slice(0, 10);
        const donor = String(body.donor || "").trim().slice(0, 80);
        const value = String(body.value || "").trim().slice(0, 24);
        const note = String(body.note || "").trim().slice(0, 140);
        const existing = this.sql.exec("SELECT id FROM auction_items WHERE id = ?", id).toArray();
        if (existing.length) {
          this.sql.exec(
            "UPDATE auction_items SET code = ?, title = ?, donor = ?, value = ?, note = ? WHERE id = ?",
            code,
            title,
            donor,
            value,
            note,
            id
          );
        } else {
          const maxRow = this.sql.exec("SELECT COALESCE(MAX(sort_order), -1) AS m FROM auction_items").toArray()[0];
          this.sql.exec(
            `INSERT INTO auction_items (id, code, title, donor, value, note, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            id,
            code,
            title,
            donor,
            value,
            note,
            (maxRow?.m ?? -1) + 1
          );
        }
        this.broadcast("update");
        return json({ ok: true, id, state: this.buildState(deviceToken) });
      }

      // DELETE /admin/auction/:id
      if (path.startsWith("/admin/auction/") && request.method === "DELETE") {
        const aid = decodeURIComponent(path.slice("/admin/auction/".length));
        this.sql.exec("DELETE FROM auction_items WHERE id = ?", aid);
        this.broadcast("update");
        return json({ ok: true, state: this.buildState(deviceToken) });
      }
    }

    return json({ error: "Not found" }, 404);
  }
}

// ============================================================================
// Worker Entry Point
// ============================================================================
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    // WebSocket route: /ws/:code
    if (pathname.startsWith("/ws/")) {
      const code = normalizeCode(pathname.slice("/ws/".length));
      if (!code) return json({ error: "Missing event code." }, 400);
      const stub = env.OUTING_ROOM.get(env.OUTING_ROOM.idFromName(`event:${code}`));
      const forwardUrl = new URL("https://room/ws");
      forwardUrl.searchParams.set("code", code);
      const token = url.searchParams.get("token");
      if (token) forwardUrl.searchParams.set("token", token);
      return stub.fetch(new Request(forwardUrl.toString(), request));
    }

    // API routes
    if (pathname.startsWith("/api/")) {
      // GET /api/courses
      if (request.method === "GET" && pathname === "/api/courses") {
        return json({
          courses: Object.values(OU_COURSES),
          tees: OU_TEES,
          formats: FORMATS
        });
      }

      // GET /api/events (auto-seeds GGGC if registry is empty)
      if (request.method === "GET" && pathname === "/api/events") {
        const reg = env.EVENT_REGISTRY.get(env.EVENT_REGISTRY.idFromName("registry"));
        let res = await reg.fetch("https://registry/list");
        let data = await res.json();
        if (!data.events || data.events.length === 0) {
          const demoStub = env.OUTING_ROOM.get(env.OUTING_ROOM.idFromName(`event:${DEFAULT_DEMO_CODE}`));
          await demoStub.fetch(`https://room/state?code=${DEFAULT_DEMO_CODE}`);
          res = await reg.fetch("https://registry/list");
          data = await res.json();
        }
        return json(data);
      }

      // POST /api/events (create new outing event)
      if (request.method === "POST" && pathname === "/api/events") {
        const body = await request.json();
        let code = normalizeCode(body.code);
        if (!code) {
          const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
          let suffix = "";
          const rnd = new Uint8Array(4);
          crypto.getRandomValues(rnd);
          for (const b of rnd) suffix += chars[b % chars.length];
          code = `OU${suffix}`;
        }
        const stub = env.OUTING_ROOM.get(env.OUTING_ROOM.idFromName(`event:${code}`));
        return stub.fetch("https://room/create", {
          method: "POST",
          headers: request.headers,
          body: JSON.stringify({ ...body, code })
        });
      }

      // Event-scoped routes: /api/events/:code/...
      const m = pathname.match(/^\/api\/events\/([^/]+)(\/.*)?$/);
      if (m) {
        const code = normalizeCode(decodeURIComponent(m[1]));
        const rest = m[2] || "/state";
        if (!code) return json({ error: "Invalid event code." }, 400);
        const stub = env.OUTING_ROOM.get(env.OUTING_ROOM.idFromName(`event:${code}`));

        // Map friendly REST routes to Durable Object paths
        let doPath = rest;
        let forwardBody = null;
        let method = request.method;

        const claimMatch = rest.match(/^\/groups\/([^/]+)\/claim$/);
        const releaseMatch = rest.match(/^\/groups\/([^/]+)\/release$/);
        if (claimMatch && method === "POST") {
          const body = await request.json().catch(() => ({}));
          doPath = "/claim";
          forwardBody = JSON.stringify({ ...body, groupId: decodeURIComponent(claimMatch[1]) });
        } else if (releaseMatch && method === "POST") {
          const body = await request.json().catch(() => ({}));
          doPath = "/release";
          forwardBody = JSON.stringify({ ...body, groupId: decodeURIComponent(releaseMatch[1]) });
        }

        const forwardUrl = new URL(`https://room${doPath}`);
        for (const [k, v] of url.searchParams.entries()) {
          forwardUrl.searchParams.set(k, v);
        }
        forwardUrl.searchParams.set("code", code);

        if (forwardBody !== null) {
          const headers = new Headers(request.headers);
          headers.set("content-type", "application/json");
          return stub.fetch(forwardUrl.toString(), { method, headers, body: forwardBody });
        }
        return stub.fetch(new Request(forwardUrl.toString(), request));
      }

      return json({ error: "API route not found." }, 404);
    }

    // Serve static PWA assets
    return env.ASSETS.fetch(request);
  }
};
