import { DurableObject } from "cloudflare:workers";
import {
  CH_COURSES,
  CH_TEES,
  WW_TEES,
  FORMATS,
  DEFAULT_CHGC_SPONSORS,
  DEFAULT_CHGC_AUCTION,
  DEFAULT_CHGC_GROUPS
} from "./copper-hills-courses.js";
import { computeLeaderboard, buildResultsCsv } from "./scoring.js";

const DEFAULT_DEMO_CODE = "CHGC";
const DEFAULT_DEMO_PIN = "2026";
const VALID_STATUSES = new Set(["setup", "live", "locked", "published"]);
const VALID_FORMATS = new Set(FORMATS.map((f) => f.id));
const TEE_SET = CH_TEES || WW_TEES;

/** Longest→shortest: Copper, Blue, White, Green, Yellow. */
function normalizeTeeId(raw) {
  const id = String(raw || "").trim().toLowerCase();
  if (TEE_SET.some((t) => t.id === id)) return id;
  return null;
}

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

const CLUB_ID = "copper-hills";
const TRACK_MODES = new Set(["course", "outing", "compete"]);

function trackCorsHeaders(request) {
  const origin = request.headers.get("Origin");
  return {
    "Access-Control-Allow-Origin": origin && origin !== "null" ? origin : "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin"
  };
}

/** Record a mode open to Workers Analytics Engine (`myloop_mode_opens`). */
async function handleModeTrack(request, env, defaultMode = "outing") {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: trackCorsHeaders(request) });
  }
  if (request.method !== "GET" && request.method !== "POST") {
    return json({ error: "Method not allowed." }, 405, trackCorsHeaders(request));
  }

  const url = new URL(request.url);
  let mode = defaultMode;
  let source = "app";
  let detail = "";

  if (request.method === "GET") {
    mode = url.searchParams.get("mode") || defaultMode;
    source = url.searchParams.get("source") || "app";
    detail = url.searchParams.get("detail") || url.searchParams.get("event") || "";
  } else {
    const body = await request.json().catch(() => ({}));
    mode = body.mode || defaultMode;
    source = body.source || "app";
    detail = body.detail || body.event || "";
  }

  mode = String(mode || defaultMode).trim().toLowerCase();
  if (!TRACK_MODES.has(mode)) mode = defaultMode;
  source = String(source || "app").trim().slice(0, 64) || "app";
  detail = String(detail || "").trim().slice(0, 64);

  let tracked = false;
  if (env.ANALYTICS && typeof env.ANALYTICS.writeDataPoint === "function") {
    try {
      env.ANALYTICS.writeDataPoint({
        blobs: [
          CLUB_ID,
          mode,
          source,
          (request.cf && request.cf.country) || "??",
          detail
        ],
        doubles: [1],
        indexes: [CLUB_ID]
      });
      tracked = true;
    } catch (_) {
      // AE product disabled / binding present but write failed — no-op
      tracked = false;
    }
  }

  return json(
    { ok: true, tracked, club: CLUB_ID, mode },
    200,
    trackCorsHeaders(request)
  );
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

function safeEqual(a, b) {
  const sa = String(a || "");
  const sb = String(b || "");
  if (!sa || !sb || sa.length !== sb.length) return false;
  let diff = 0;
  for (let i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function getOwnerKeyFromRequest(request) {
  const url = new URL(request.url);
  return String(request.headers.get("x-owner-key") || url.searchParams.get("ownerKey") || "").trim();
}

function checkOwnerAuth(request, env) {
  const configured = String(env?.MYLOOP_OWNER_KEY || "").trim();
  if (!configured) {
    return { ok: false, unconfigured: true };
  }
  const supplied = getOwnerKeyFromRequest(request);
  return { ok: Boolean(supplied && safeEqual(supplied, configured)), unconfigured: false };
}

function detroitDateStr(offsetDays = 0) {
  // Approximate America/Detroit local date (UTC-5 standard offset keeps evening outings open past UTC midnight)
  const ms = Date.now() - 5 * 3600 * 1000 + offsetDays * 86400 * 1000;
  return new Date(ms).toISOString().slice(0, 10);
}

function isDateYmd(v) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(v || "").trim());
}

function isEventExpired(ev) {
  if (!ev || !ev.expires_at || !isDateYmd(ev.expires_at)) return false;
  return detroitDateStr(0) > ev.expires_at;
}

function isBeforeWindow(ev) {
  if (!ev || !ev.valid_from || !isDateYmd(ev.valid_from)) return false;
  return detroitDateStr(0) < ev.valid_from;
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
// EventRegistry Durable Object (Owner-only directory of outing events)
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
        valid_from TEXT NOT NULL DEFAULT '',
        expires_at TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    try {
      this.sql.exec("ALTER TABLE events ADD COLUMN valid_from TEXT NOT NULL DEFAULT ''");
    } catch {}
    try {
      this.sql.exec("ALTER TABLE events ADD COLUMN expires_at TEXT NOT NULL DEFAULT ''");
    } catch {}
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/list") {
      const rows = this.sql
        .exec(
          "SELECT code, name, date, course_id, format, status, valid_from, expires_at, created_at, updated_at FROM events ORDER BY updated_at DESC"
        )
        .toArray();
      const today = detroitDateStr(0);
      return json({
        events: rows.map((r) => ({
          code: r.code,
          name: r.name,
          date: r.date,
          courseId: r.course_id,
          format: r.format,
          status: r.status,
          validFrom: r.valid_from || "",
          expiresAt: r.expires_at || "",
          isExpired: Boolean(r.expires_at && isDateYmd(r.expires_at) && today > r.expires_at),
          createdAt: r.created_at,
          updatedAt: r.updated_at
        }))
      });
    }

    if (request.method === "POST" && url.pathname === "/upsert") {
      const body = await request.json();
      const now = new Date().toISOString();
      this.sql.exec(
        `INSERT INTO events (code, name, date, course_id, format, status, valid_from, expires_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(code) DO UPDATE SET
           name = excluded.name,
           date = excluded.date,
           course_id = excluded.course_id,
           format = excluded.format,
           status = excluded.status,
           valid_from = excluded.valid_from,
           expires_at = excluded.expires_at,
           updated_at = excluded.updated_at`,
        body.code,
        body.name,
        body.date || "",
        body.courseId || "hillmarsh",
        body.format || "scramble",
        body.status || "live",
        body.validFrom || "",
        body.expiresAt || "",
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
        valid_from TEXT NOT NULL DEFAULT '',
        expires_at TEXT NOT NULL DEFAULT '',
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

    // Safe forward migration for existing Durable Objects created before active date window columns
    try {
      this.sql.exec("ALTER TABLE event_meta ADD COLUMN valid_from TEXT NOT NULL DEFAULT ''");
    } catch {}
    try {
      this.sql.exec("ALTER TABLE event_meta ADD COLUMN expires_at TEXT NOT NULL DEFAULT ''");
    } catch {}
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
    const expired = isEventExpired(ev);
    const notYetOpen = isBeforeWindow(ev);
    const eventObj = {
      code: ev.code,
      name: ev.name,
      date: ev.date,
      courseId: ev.course_id,
      teeId: normalizeTeeId(ev.tee_id) || ev.tee_id,
      format: ev.format,
      startType: ev.start_type,
      startTime: ev.start_time,
      status: ev.status,
      validFrom: ev.valid_from || "",
      expiresAt: ev.expires_at || "",
      isExpired: expired,
      isBeforeWindow: notYetOpen,
      scoringOpen: ev.status === "live" && !expired && !notYetOpen,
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
      course: CH_COURSES[ev.course_id] || CH_COURSES.hillmarsh,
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
          validFrom: ev.valid_from || "",
          expiresAt: ev.expires_at || "",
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
    for (const ws of sockets) {
      try {
        const attachment = ws.deserializeAttachment() || {};
        const state = this.buildState(attachment.deviceToken || "");
        if (state) ws.send(JSON.stringify({ type: kind, state }));
      } catch {
        try {
          ws.close(1011, "Broadcast error");
        } catch {}
      }
    }
  }

  async resolveAuth(request, ev) {
    const owner = checkOwnerAuth(request, this.env);
    if (owner.ok) return { role: "owner", ownerUnconfigured: false };

    const url = new URL(request.url);
    const pin = String(request.headers.get("x-admin-pin") || url.searchParams.get("pin") || "").trim();
    if (pin && ev && ev.admin_pin_hash) {
      const hashed = await hashPin(ev.code, pin);
      if (safeEqual(hashed, ev.admin_pin_hash)) {
        return { role: "staff", ownerUnconfigured: owner.unconfigured };
      }
    }
    return { role: null, ownerUnconfigured: owner.unconfigured };
  }

  seedDemoGroupsSponsorsAuction(now = new Date().toISOString()) {
    DEFAULT_CHGC_GROUPS.forEach((g, idx) => {
      const gid = `grp_${idx + 1}`;
      const players = sanitizePlayers(g.players);
      this.sql.exec(
        `INSERT INTO groups (id, name, flight, start_hole, tee_time, cart, players_json, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        gid,
        String(g.name || `Group ${idx + 1}`).trim().slice(0, 60),
        String(g.flight || "Open").trim().slice(0, 40) || "Open",
        Math.max(1, Math.min(18, Number(g.startHole) || 1)),
        "9:00 AM",
        String(g.cart || `Cart ${idx + 1}`).trim().slice(0, 24),
        JSON.stringify(players),
        idx
      );
    });

    // Copper Hills Hill front-9 pars: 5,4,4,5,4,3,4,3,4 (36)
    const sampleTeamScores = {
      grp_2: [3, 4, 2, 4, 3, 4, 3, 4, 5],
      grp_3: [4, 3, 3, 4, 4, 4, 3, 4],
      grp_4: [4, 4, 3, 4, 4, 5, 3],
      grp_5: [3, 4, 3, 4, 4, 5],
      grp_6: [4, 4, 2, 4, 3, 5, 3]
    };
    for (const [gid, arr] of Object.entries(sampleTeamScores)) {
      arr.forEach((st, i) => {
        const hole = i + 1;
        this.sql.exec(
          `INSERT INTO scores (group_id, player_id, hole, strokes, updated_by_role, updated_by_label, updated_at)
           VALUES (?, 'team', ?, ?, 'owner', 'Starter seed', ?)`,
          gid,
          hole,
          st,
          now
        );
      });
    }

    for (const sp of DEFAULT_CHGC_SPONSORS) {
      this.sql.exec(
        `INSERT INTO sponsors (hole, name, tagline, url, accent, logo_url, contest, contest_winner)
         VALUES (?, ?, ?, ?, ?, '', ?, '')
         ON CONFLICT(hole) DO UPDATE SET
           name = excluded.name,
           tagline = excluded.tagline,
           url = excluded.url,
           accent = excluded.accent,
           contest = excluded.contest`,
        sp.hole,
        String(sp.name || `Hole ${sp.hole} Sponsor`).trim().slice(0, 80),
        String(sp.tagline || "").trim().slice(0, 120),
        String(sp.url || "").trim().slice(0, 200),
        /^#[0-9a-fA-F]{6}$/.test(String(sp.accent || "")) ? sp.accent : "#8C3A1E",
        String(sp.contest || "").trim().slice(0, 60)
      );
    }

    DEFAULT_CHGC_AUCTION.forEach((item, idx) => {
      const code = String(item.code || String(idx + 1).padStart(2, "0")).trim().slice(0, 10);
      const value =
        item.value == null || item.value === ""
          ? ""
          : typeof item.value === "number"
            ? `$${item.value}`
            : String(item.value).trim().slice(0, 24);
      this.sql.exec(
        `INSERT INTO auction_items (id, code, title, donor, value, note, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        `auc_${idx + 1}`,
        code,
        String(item.title || "Auction item").trim().slice(0, 90),
        String(item.donor || "").trim().slice(0, 80),
        value,
        String(item.note || "").trim().slice(0, 140),
        idx
      );
    });
  }

  async seedDefaultDemo(code) {
    const now = new Date().toISOString();
    const today = detroitDateStr(0);
    const expiresAt = detroitDateStr(180);
    const pinHash = await hashPin(code, DEFAULT_DEMO_PIN);
    this.sql.exec(
      `INSERT INTO event_meta (id, code, name, date, course_id, tee_id, format, start_type, start_time, status, admin_pin_hash, club_note, valid_from, expires_at, created_at, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      code,
      "Copper Hills Member-Guest Classic",
      today,
      "hillmarsh",
      "blue",
      "scramble",
      "shotgun",
      "9:00 AM",
      "live",
      pinHash,
      "Dinner & awards in the The Copper Club Restaurant / Patio at 2:30 PM · Silent auction tables close 2:15 PM.",
      today,
      expiresAt,
      now,
      now
    );

    this.seedDemoGroupsSponsorsAuction(now);
    await this.syncRegistry();
  }

  /**
   * Repair a partially-seeded CHGC Durable Object (event_meta exists, groups empty).
   * First deploys wrote event_meta then aborted on incomplete DEFAULT_CHGC_* rows.
   */
  async ensureDemoSeedComplete() {
    const ev = this.getEventRow();
    if (!ev || normalizeCode(ev.code) !== DEFAULT_DEMO_CODE) return false;
    const groupCount = Number(this.sql.exec("SELECT COUNT(*) AS c FROM groups").toArray()[0]?.c || 0);
    if (groupCount > 0) return false;
    this.sql.exec("DELETE FROM scores");
    this.sql.exec("DELETE FROM sponsors");
    this.sql.exec("DELETE FROM auction_items");
    this.seedDemoGroupsSponsorsAuction(new Date().toISOString());
    await this.syncRegistry();
    return true;
  }

  async createNewEvent(code, payload) {
    if (this.getEventRow()) {
      return { error: `Event code ${code} already exists.`, status: 409 };
    }
    const now = new Date().toISOString();
    const today = detroitDateStr(0);
    const courseId = CH_COURSES[payload.courseId] ? payload.courseId : "hillmarsh";
    const teeId = normalizeTeeId(payload.teeId) || "copper";
    const format = VALID_FORMATS.has(payload.format) ? payload.format : "scramble";
    const startType = payload.startType === "tee_times" ? "tee_times" : "shotgun";
    const startTime = String(payload.startTime || "9:00 AM").trim().slice(0, 32);
    const status = VALID_STATUSES.has(payload.status) ? payload.status : "live";
    const name = String(payload.name || `Copper Hills Outing ${code}`).trim().slice(0, 80);
    const date = isDateYmd(payload.date) ? String(payload.date).trim() : today;
    const validFrom = isDateYmd(payload.validFrom) ? String(payload.validFrom).trim() : date;
    // Default active window expires 2 days after the outing date so paid single-outing codes can't be recycled
    const defaultExp = new Date(new Date(`${date}T12:00:00Z`).getTime() + 2 * 86400 * 1000).toISOString().slice(0, 10);
    const expiresAt = isDateYmd(payload.expiresAt) ? String(payload.expiresAt).trim() : defaultExp;
    const pin = String(payload.pin || "").trim();
    if (pin && pin.length < 4) {
      return { error: "Day-Of Staff PIN must be at least 4 characters (or leave blank to disable staff PIN).", status: 400 };
    }
    const pinHash = pin ? await hashPin(code, pin) : "";
    const clubNote = String(payload.clubNote || "The Copper Club Restaurant · 2125 Lakeville Rd, Oxford, MI")
      .trim()
      .slice(0, 240);

    this.sql.exec(
      `INSERT INTO event_meta (id, code, name, date, course_id, tee_id, format, start_type, start_time, status, admin_pin_hash, club_note, valid_from, expires_at, created_at, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      validFrom,
      expiresAt,
      now,
      now
    );

    for (const sp of DEFAULT_CHGC_SPONSORS) {
      this.sql.exec(
        `INSERT INTO sponsors (hole, name, tagline, url, accent, logo_url, contest, contest_winner)
         VALUES (?, ?, ?, ?, ?, '', ?, '')`,
        sp.hole,
        String(sp.name || `Hole ${sp.hole} Sponsor`).trim().slice(0, 80),
        String(sp.tagline || "").trim().slice(0, 120),
        String(sp.url || "").trim().slice(0, 200),
        /^#[0-9a-fA-F]{6}$/.test(String(sp.accent || "")) ? sp.accent : "#8C3A1E",
        String(sp.contest || "").trim().slice(0, 60)
      );
    }

    const initialGroups =
      Array.isArray(payload.groups) && payload.groups.length
        ? payload.groups
        : [
            {
              name: "Group 1",
              flight: "Flight A",
              startHole: 1,
              cart: "Cart 1",
              players: [
                { name: "Player 1", hcp: 10 },
                { name: "Player 2", hcp: 14 },
                { name: "Player 3", hcp: 16 },
                { name: "Player 4", hcp: 18 }
              ]
            },
            {
              name: "Group 2",
              flight: "Flight A",
              startHole: 2,
              cart: "Cart 2",
              players: [
                { name: "Player 1", hcp: 8 },
                { name: "Player 2", hcp: 12 },
                { name: "Player 3", hcp: 15 },
                { name: "Player 4", hcp: 20 }
              ]
            }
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
    } catch {}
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
      if (code === DEFAULT_DEMO_CODE) {
        await this.ensureDemoSeedComplete();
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

    // Owner-only event creation (verified in Worker router, re-verified here for defense in depth)
    if (request.method === "POST" && path === "/create") {
      const owner = checkOwnerAuth(request, this.env);
      if (owner.unconfigured) {
        return json({ error: "MYLOOP_OWNER_KEY secret is not configured on this Worker." }, 503);
      }
      if (!owner.ok) return json({ error: "MyLoop Owner Key required to create outings." }, 403);

      const body = await request.json();
      const code = normalizeCode(body.code);
      if (!code || code.length < 3) {
        return json({ error: "Event code must be 3–8 letters/numbers." }, 400);
      }
      const res = await this.createNewEvent(code, body);
      if (res.error) return json({ error: res.error }, res.status || 400);
      return json({ ok: true, state: this.buildState(deviceToken) }, 201);
    }

    // Owner-only event deletion
    if (request.method === "DELETE" && path === "/purge") {
      const owner = checkOwnerAuth(request, this.env);
      if (!owner.ok) return json({ error: "MyLoop Owner Key required." }, 403);
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.close(1000, "Event removed");
        } catch {}
      }
      this.sql.exec("DELETE FROM scores");
      this.sql.exec("DELETE FROM score_audit");
      this.sql.exec("DELETE FROM groups");
      this.sql.exec("DELETE FROM sponsors");
      this.sql.exec("DELETE FROM auction_items");
      this.sql.exec("DELETE FROM event_meta");
      return json({ ok: true });
    }

    // Auto-seed default CHGC demo event on first access (and repair partial seeds)
    const reqCode = normalizeCode(url.searchParams.get("code") || "");
    if (!this.getEventRow() && reqCode === DEFAULT_DEMO_CODE) {
      await this.seedDefaultDemo(DEFAULT_DEMO_CODE);
    }
    if (reqCode === DEFAULT_DEMO_CODE) {
      await this.ensureDemoSeedComplete();
    }

    const ev = this.getEventRow();
    if (!ev) {
      return json({ error: "Event not found. Check your outing code." }, 404);
    }

    // GET /state
    if (request.method === "GET" && path === "/state") {
      return json(this.buildState(deviceToken));
    }

    // GET /export.csv
    if (request.method === "GET" && path === "/export.csv") {
      const auth = await this.resolveAuth(request, ev);
      if (!auth.role && ev.status !== "published") {
        return json({ error: "Staff PIN or Owner Key required until results are published." }, 403);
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
      const auth = await this.resolveAuth(request, ev);
      if (isEventExpired(ev) && auth.role !== "owner") {
        return json({ error: "This outing window has ended and is now read-only.", code: "EVENT_EXPIRED" }, 403);
      }

      const body = await request.json();
      const groupId = String(body.groupId || "");
      const label = String(body.label || "").trim().slice(0, 40);
      const force = Boolean(body.force);
      const isPrivileged = auth.role === "owner" || auth.role === "staff";

      const gRows = this.sql.exec("SELECT * FROM groups WHERE id = ?", groupId).toArray();
      if (!gRows.length) return json({ error: "Group not found." }, 404);
      const g = gRows[0];

      if (g.keeper_token && g.keeper_token !== deviceToken && !isPrivileged && !force) {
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
      const auth = await this.resolveAuth(request, ev);
      const isPrivileged = auth.role === "owner" || (auth.role === "staff" && !isEventExpired(ev));
      const gRows = this.sql.exec("SELECT * FROM groups WHERE id = ?", groupId).toArray();
      if (!gRows.length) return json({ error: "Group not found." }, 404);
      const g = gRows[0];
      if (!isPrivileged && g.keeper_token && g.keeper_token !== deviceToken) {
        return json({ error: "Only the current scorekeeper, Day-Of Staff, or MyLoop Owner can release the card." }, 403);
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
      const auth = await this.resolveAuth(request, ev);
      const isOwner = auth.role === "owner";
      const isStaff = auth.role === "staff";
      const expired = isEventExpired(ev);
      const beforeWin = isBeforeWindow(ev);
      const entries = Array.isArray(body.entries) ? body.entries : [body];
      if (!entries.length || entries.length > 100) {
        return json({ error: "Invalid score batch." }, 400);
      }

      if (expired && !isOwner) {
        return json({ error: "This outing window has ended and scores are archived.", code: "EVENT_EXPIRED" }, 403);
      }
      if (beforeWin && !isOwner && !isStaff) {
        return json({ error: `Scoring opens on ${ev.valid_from}.`, code: "EVENT_NOT_OPEN" }, 403);
      }
      if (!isOwner && !isStaff && ev.status !== "live") {
        const msg =
          ev.status === "setup"
            ? "Scoring has not opened yet (event is in Setup)."
            : "Scoring is locked by the organizer.";
        return json({ error: msg, code: "EVENT_NOT_LIVE" }, 403);
      }

      const isAdminOverride = isOwner || isStaff;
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

        if (mutationId) {
          const dup = this.sql.exec("SELECT id FROM score_audit WHERE mutation_id = ?", mutationId).toArray();
          if (dup.length) {
            skipped.push(mutationId);
            continue;
          }
        }

        const gRows = this.sql
          .exec("SELECT id, name, keeper_token, keeper_label FROM groups WHERE id = ?", groupId)
          .toArray();
        if (!gRows.length) return json({ error: `Group ${groupId} not found.` }, 404);
        const g = gRows[0];

        if (!isAdminOverride) {
          if (!deviceToken || g.keeper_token !== deviceToken) {
            return json(
              { error: "You are not the active scorekeeper for this group.", code: "NOT_KEEPER" },
              403
            );
          }
        }

        const existingRows = this.sql
          .exec("SELECT strokes FROM scores WHERE group_id = ? AND player_id = ? AND hole = ?", groupId, playerId, hole)
          .toArray();
        const oldStrokes = existingRows.length ? existingRows[0].strokes : null;

        const actorRole = isOwner ? "owner" : isStaff ? "staff" : "keeper";
        const actorLabel = isOwner
          ? String(entry.actorLabel || "MyLoop Owner").slice(0, 40)
          : isStaff
          ? String(entry.actorLabel || "Day-Of Staff").slice(0, 40)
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
            isAdminOverride ? actorRole : deviceToken,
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
          reason || (isAdminOverride ? "Official score adjustment" : "Live score entry"),
          now
        );
        applied.push({ groupId, playerId, hole, strokes, mutationId });
      }

      if (applied.length) {
        this.broadcast("update");
      }
      return json({ ok: true, applied, skipped, state: this.buildState(deviceToken) });
    }

    // ---- ADMIN ROUTES (Role-gated: MyLoop Owner vs Day-Of Staff) ----
    if (path === "/admin/verify" && request.method === "POST") {
      const auth = await this.resolveAuth(request, ev);
      if (auth.role) {
        return json({ ok: true, role: auth.role });
      }
      return json({ error: "Invalid credentials." }, 403);
    }

    if (path === "/audit" && request.method === "GET") {
      const auth = await this.resolveAuth(request, ev);
      if (!auth.role) {
        return json({ error: "Staff PIN or Owner Key required." }, 403);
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
      const auth = await this.resolveAuth(request, ev);
      if (!auth.role) {
        return json({ error: "Invalid or missing Staff PIN / Owner Key." }, 403);
      }
      const isOwner = auth.role === "owner";
      const expired = isEventExpired(ev);
      const now = new Date().toISOString();

      // PATCH /admin/event
      // Owner: full control (name, course, tee, format, dates, expiration, staff PIN, status, clubNote)
      // Staff: ONLY status & clubNote while event is within its active date window
      if (path === "/admin/event" && request.method === "PATCH") {
        const body = await request.json();
        if (!isOwner) {
          if (expired) {
            return json({ error: "Event window has expired. Contact MyLoop to extend." }, 403);
          }
          const ownerOnlyFields = ["name", "date", "courseId", "teeId", "format", "startType", "startTime", "validFrom", "expiresAt", "newPin"];
          const attempted = ownerOnlyFields.filter((k) => body[k] !== undefined);
          if (attempted.length) {
            return json({ error: `Only the MyLoop Owner can change: ${attempted.join(", ")}.` }, 403);
          }
        }

        const name = isOwner && body.name != null ? String(body.name).trim().slice(0, 80) : ev.name;
        const date = isOwner && body.date != null ? String(body.date).trim().slice(0, 20) : ev.date;
        const courseId = isOwner && body.courseId && CH_COURSES[body.courseId] ? body.courseId : ev.course_id;
        const teeId =
          isOwner && body.teeId != null
            ? normalizeTeeId(body.teeId) || normalizeTeeId(ev.tee_id) || "copper"
            : normalizeTeeId(ev.tee_id) || ev.tee_id;
        const format = isOwner && body.format && VALID_FORMATS.has(body.format) ? body.format : ev.format;
        const startType =
          isOwner && body.startType === "tee_times"
            ? "tee_times"
            : isOwner && body.startType === "shotgun"
            ? "shotgun"
            : ev.start_type;
        const startTime = isOwner && body.startTime != null ? String(body.startTime).trim().slice(0, 32) : ev.start_time;
        const status = body.status && VALID_STATUSES.has(body.status) ? body.status : ev.status;
        const clubNote = body.clubNote != null ? String(body.clubNote).trim().slice(0, 240) : ev.club_note;
        const validFrom = isOwner && body.validFrom !== undefined ? (isDateYmd(body.validFrom) ? body.validFrom : "") : ev.valid_from || "";
        const expiresAt = isOwner && body.expiresAt !== undefined ? (isDateYmd(body.expiresAt) ? body.expiresAt : "") : ev.expires_at || "";

        let pinHash = ev.admin_pin_hash;
        if (isOwner && body.newPin !== undefined) {
          const np = String(body.newPin || "").trim();
          if (np === "") {
            pinHash = ""; // Disable Day-Of Staff PIN completely
          } else if (np.length >= 4) {
            pinHash = await hashPin(ev.code, np);
          } else {
            return json({ error: "Day-Of Staff PIN must be at least 4 characters (or blank to disable)." }, 400);
          }
        }

        this.sql.exec(
          `UPDATE event_meta SET
            name = ?, date = ?, course_id = ?, tee_id = ?, format = ?,
            start_type = ?, start_time = ?, status = ?, admin_pin_hash = ?,
            club_note = ?, valid_from = ?, expires_at = ?, updated_at = ?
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
          validFrom,
          expiresAt,
          now
        );
        await this.syncRegistry();
        this.broadcast("update");
        return json({ ok: true, state: this.buildState(deviceToken) });
      }

      // PUT /admin/contests/:hole — Day-Of Staff OR Owner can update contest leader only (sponsor branding untouched)
      if (path.startsWith("/admin/contests/") && request.method === "PUT") {
        if (!isOwner && expired) {
          return json({ error: "Event window has expired." }, 403);
        }
        const hole = Number(path.slice("/admin/contests/".length));
        if (!Number.isInteger(hole) || hole < 1 || hole > 18) {
          return json({ error: "Hole must be 1–18." }, 400);
        }
        const body = await request.json();
        const contestWinner = String(body.contestWinner || "").trim().slice(0, 80);
        this.sql.exec("UPDATE sponsors SET contest_winner = ? WHERE hole = ?", contestWinner, hole);
        this.broadcast("update");
        return json({ ok: true, state: this.buildState(deviceToken) });
      }

      // ---- OWNER-ONLY ENDPOINTS (Sponsors, Groups/Roster, Auction) ----
      if (!isOwner) {
        return json({ error: "This action is restricted to the MyLoop Owner." }, 403);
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

      // PUT /admin/sponsors/:hole — OWNER ONLY (protects sponsor inventory & branding)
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

      // POST /admin/auction — OWNER ONLY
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

      // DELETE /admin/auction/:id — OWNER ONLY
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
      // Mode-open analytics (Workers Analytics Engine). CORS open for demo-hub beacons.
      if (pathname === "/api/track" || pathname === "/api/track/") {
        return handleModeTrack(request, env, "outing");
      }

      if (request.method === "GET" && pathname === "/api/courses") {
        return json({
          courses: Object.values(CH_COURSES),
          tees: TEE_SET,
          formats: FORMATS
        });
      }

      // ---- MYLOOP OWNER CONSOLE ROUTES (strictly gated by MYLOOP_OWNER_KEY secret) ----
      if (pathname.startsWith("/api/owner/")) {
        const owner = checkOwnerAuth(request, env);
        if (owner.unconfigured) {
          return json(
            { error: "Owner key not configured yet. Run: npx wrangler secret put MYLOOP_OWNER_KEY" },
            503
          );
        }
        if (!owner.ok) {
          return json({ error: "Invalid MyLoop Owner Key." }, 403);
        }

        if (request.method === "POST" && pathname === "/api/owner/verify") {
          return json({ ok: true, role: "owner" });
        }

        if (request.method === "GET" && pathname === "/api/owner/events") {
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

        if (request.method === "POST" && pathname === "/api/owner/events") {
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

        const delMatch = pathname.match(/^\/api\/owner\/events\/([^/]+)$/);
        if (delMatch && request.method === "DELETE") {
          const code = normalizeCode(decodeURIComponent(delMatch[1]));
          if (!code) return json({ error: "Invalid code." }, 400);
          const stub = env.OUTING_ROOM.get(env.OUTING_ROOM.idFromName(`event:${code}`));
          await stub.fetch("https://room/purge", { method: "DELETE", headers: request.headers });
          const reg = env.EVENT_REGISTRY.get(env.EVENT_REGISTRY.idFromName("registry"));
          await reg.fetch(`https://registry/remove/${encodeURIComponent(code)}`, { method: "DELETE" });
          return json({ ok: true, deleted: code });
        }

        return json({ error: "Owner route not found." }, 404);
      }

      // Public event listing & creation intentionally removed — players join by event code or QR only
      if (pathname === "/api/events") {
        return json({ error: "Join directly with an outing code or use the MyLoop Owner Console." }, 403);
      }

      // Event-scoped routes: /api/events/:code/...
      const m = pathname.match(/^\/api\/events\/([^/]+)(\/.*)?$/);
      if (m) {
        const code = normalizeCode(decodeURIComponent(m[1]));
        const rest = m[2] || "/state";
        if (!code) return json({ error: "Invalid event code." }, 400);
        const stub = env.OUTING_ROOM.get(env.OUTING_ROOM.idFromName(`event:${code}`));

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
