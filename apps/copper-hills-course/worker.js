/**
 * Copper Hills course Worker — static player map assets + Competition mode.
 *
 * CompetitionDay Durable Object is keyed by `copper-hills:<YYYY-MM-DD>` (America/Detroit).
 * Outing remains a separate app/QR; this is an opt-in on the same course URL.
 *
 * Kill switch: `competition-config.js` → COMPETITION_ENABLED (default true).
 */
import { DurableObject } from "cloudflare:workers";
import { COMPETITION_ENABLED, COMPETITION_TEES } from "./competition-config.js";

const CLUB_ID = "copper-hills";
const TEE_IDS = COMPETITION_TEES.map((t) => t.id);
const TEE_LABELS = Object.fromEntries(COMPETITION_TEES.map((t) => [t.id, t.label]));
const DEFAULT_TEE = TEE_IDS.includes("copper") ? "copper" : TEE_IDS[0] || "blue";

function competitionOn(env) {
  // Optional deploy-time override: wrangler.toml [vars] COMPETITION_ENABLED = "false"
  // When unset, the source file competition-config.js is the single club toggle.
  if (env && env.COMPETITION_ENABLED != null && String(env.COMPETITION_ENABLED) !== "") {
    const v = String(env.COMPETITION_ENABLED).trim().toLowerCase();
    return v === "true" || v === "1" || v === "yes" || v === "on";
  }
  return COMPETITION_ENABLED === true;
}

function competitionDisabledResponse() {
  return json(
    {
      error: "Competition is disabled for this course.",
      code: "COMPETITION_DISABLED",
      enabled: false,
    },
    404
  );
}
const LAYOUTS = new Set([
  "hill",
  "marsh",
  "jungle",
  "hillmarsh",
  "marshhill",
  "hilljungle",
  "junglehill",
  "marshjungle",
  "junglemarsh",
]);
const DIVISIONS = new Set(["open", "women", "senior"]);
const LAYOUT_LABELS = {
  hill: "Hill",
  marsh: "Marsh",
  jungle: "Jungle",
  hillmarsh: "Hill → Marsh",
  marshhill: "Marsh → Hill",
  hilljungle: "Hill → Jungle",
  junglehill: "Jungle → Hill",
  marshjungle: "Marsh → Jungle",
  junglemarsh: "Jungle → Marsh",
};
const DIVISION_LABELS = { open: "Open", women: "Women", senior: "Senior" };

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...extraHeaders,
    },
  });
}

const TRACK_MODES = new Set(["course", "outing", "compete"]);

function trackCorsHeaders(request) {
  const origin = request.headers.get("Origin");
  return {
    "Access-Control-Allow-Origin": origin && origin !== "null" ? origin : "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

/** Record a mode open to Workers Analytics Engine (`myloop_mode_opens`). */
async function handleModeTrack(request, env, defaultMode = "course") {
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
    detail = url.searchParams.get("detail") || "";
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
          detail,
        ],
        doubles: [1],
        indexes: [CLUB_ID],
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

function easternDateStr(offsetDays = 0) {
  const ms = Date.now() + offsetDays * 86400 * 1000;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Detroit",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

function isDateYmd(v) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(v || "").trim());
}

function clampHole(n) {
  const h = Number(n);
  if (!Number.isInteger(h) || h < 1 || h > 18) return null;
  return h;
}

function clampStrokes(n) {
  if (n == null || n === "") return null;
  const s = Number(n);
  if (!Number.isInteger(s) || s < 1 || s > 20) return null;
  return s;
}

function cleanNickname(raw) {
  return String(raw || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 24);
}

function cleanToken(raw) {
  return String(raw || "")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 64);
}

function cleanMutationId(raw) {
  return String(raw || "")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 64);
}

function normalizeDivision(raw) {
  const d = String(raw || "open")
    .toLowerCase()
    .trim();
  return DIVISIONS.has(d) ? d : "open";
}

function normalizeLayout(raw) {
  const L = String(raw || "")
    .toLowerCase()
    .trim();
  return LAYOUTS.has(L) ? L : null;
}

function normalizeTee(raw) {
  const t = String(raw || "")
    .toLowerCase()
    .trim();
  return TEE_IDS.includes(t) ? t : null;
}

function dayStub(env, day) {
  return env.COMPETITION_DAY.get(env.COMPETITION_DAY.idFromName(`${CLUB_ID}:${day}`));
}

function boardMeta(day) {
  return {
    clubId: CLUB_ID,
    day,
    scoring: "gross",
    label: "Gross · Unofficial",
    divisions: ["open", "women", "senior"],
    layouts: Array.from(LAYOUTS),
    tees: COMPETITION_TEES,
    defaultTee: DEFAULT_TEE,
  };
}

// ============================================================================
// CompetitionDay — one SQLite DO per club local calendar day
// ============================================================================
export class CompetitionDay extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS players (
        device_token TEXT PRIMARY KEY,
        nickname TEXT NOT NULL,
        division TEXT NOT NULL DEFAULT 'open',
        layout TEXT NOT NULL,
        tee TEXT NOT NULL DEFAULT 'black',
        joined_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS scores (
        device_token TEXT NOT NULL,
        hole INTEGER NOT NULL,
        strokes INTEGER,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (device_token, hole)
      );

      CREATE TABLE IF NOT EXISTS score_mutations (
        mutation_id TEXT PRIMARY KEY,
        device_token TEXT NOT NULL,
        hole INTEGER NOT NULL,
        strokes INTEGER,
        created_at TEXT NOT NULL
      );
    `);
    try {
      this.sql.exec(`ALTER TABLE players ADD COLUMN tee TEXT NOT NULL DEFAULT 'black'`);
    } catch {
      /* column already exists on newer DOs */
    }
  }

  broadcast(payload) {
    const msg = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(msg);
      } catch {
        /* ignore dead sockets */
      }
    }
  }

  buildStandings(teeFilter, divisionFilter, layoutFilter) {
    const players = this.sql
      .exec(
        "SELECT device_token, nickname, division, layout, tee, joined_at, updated_at FROM players ORDER BY joined_at ASC"
      )
      .toArray();
    const scoreRows = this.sql
      .exec("SELECT device_token, hole, strokes FROM scores WHERE strokes IS NOT NULL")
      .toArray();
    const byToken = new Map();
    for (const row of scoreRows) {
      let bag = byToken.get(row.device_token);
      if (!bag) {
        bag = { holes: {}, total: 0, thru: 0 };
        byToken.set(row.device_token, bag);
      }
      bag.holes[row.hole] = row.strokes;
      bag.total += row.strokes;
      bag.thru += 1;
    }

    const wantTee = teeFilter && TEE_IDS.includes(teeFilter) ? teeFilter : null;
    const wantDiv = divisionFilter && DIVISIONS.has(divisionFilter) ? divisionFilter : null;
    const wantLayout = layoutFilter && LAYOUTS.has(layoutFilter) ? layoutFilter : null;
    const rows = players
      .filter((p) => {
        const tee = normalizeTee(p.tee) || DEFAULT_TEE;
        if (wantTee && tee !== wantTee) return false;
        if (wantLayout && p.layout !== wantLayout) return false;
        if (wantDiv && p.division !== wantDiv) return false;
        return true;
      })
      .map((p) => {
        const bag = byToken.get(p.device_token) || { holes: {}, total: 0, thru: 0 };
        const tee = normalizeTee(p.tee) || DEFAULT_TEE;
        return {
          deviceToken: p.device_token,
          nickname: p.nickname,
          division: p.division,
          divisionLabel: DIVISION_LABELS[p.division] || p.division,
          layout: p.layout,
          layoutLabel: LAYOUT_LABELS[p.layout] || p.layout,
          tee,
          teeLabel: TEE_LABELS[tee] || tee,
          thru: bag.thru,
          gross: bag.thru > 0 ? bag.total : null,
          holes: bag.holes,
          complete: bag.thru === 18,
          updatedAt: p.updated_at,
        };
      });

    rows.sort((a, b) => {
      if (b.thru !== a.thru) return b.thru - a.thru;
      const ag = a.gross == null ? 1e9 : a.gross;
      const bg = b.gross == null ? 1e9 : b.gross;
      if (ag !== bg) return ag - bg;
      return String(a.nickname).localeCompare(String(b.nickname));
    });

    rows.forEach((r, i) => {
      r.rank = i + 1;
    });
    return rows;
  }

  boardPayload(day, teeFilter, divisionFilter, layoutFilter) {
    const tee = teeFilter && TEE_IDS.includes(teeFilter) ? teeFilter : "";
    const layout = layoutFilter && LAYOUTS.has(layoutFilter) ? layoutFilter : "";
    const mixedTees = !tee;
    const mixedCourses = !layout;
    const teePart = mixedTees
      ? "All tees · mixed"
      : `${TEE_LABELS[tee] || tee} tees`;
    const coursePart = mixedCourses
      ? "All courses · mixed"
      : LAYOUT_LABELS[layout] || layout;
    let flightLabel = `${coursePart} · ${teePart}`;
    if (mixedTees || mixedCourses) {
      flightLabel += " (not apples-to-apples)";
    }
    return {
      ...boardMeta(day),
      teeFilter: tee || "all",
      layoutFilter: layout || "all",
      divisionFilter: divisionFilter || "all",
      mixedTees,
      mixedCourses,
      flightLabel,
      playerCount: this.sql.exec("SELECT COUNT(*) AS n FROM players").toArray()[0]?.n || 0,
      standings: this.buildStandings(tee, divisionFilter, layout),
      updatedAt: new Date().toISOString(),
    };
  }

  getPlayer(token) {
    const rows = this.sql
      .exec(
        "SELECT device_token, nickname, division, layout, tee, joined_at, updated_at FROM players WHERE device_token = ?",
        token
      )
      .toArray();
    return rows[0] || null;
  }

  /**
   * Upsert (and optionally clear) hole scores for a device.
   * Used by /join seed and /scores bulk sync so Edit→Save and Join share one path.
   */
  seedPlayerScores(token, seed, opts = {}) {
    const allowClear = opts.allowClear === true;
    const now = new Date().toISOString();
    let wrote = 0;
    const list = Array.isArray(seed) ? seed.slice(0, 18) : [];
    for (const entry of list) {
      const hole = clampHole(entry?.hole);
      if (hole == null) continue;
      const clear = entry?.strokes == null || entry?.strokes === "";
      const strokes = clear ? null : clampStrokes(entry?.strokes);
      if (clear) {
        if (!allowClear) continue;
        this.sql.exec("DELETE FROM scores WHERE device_token = ? AND hole = ?", token, hole);
        wrote += 1;
        continue;
      }
      if (strokes == null) continue;
      this.sql.exec(
        `INSERT INTO scores (device_token, hole, strokes, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(device_token, hole) DO UPDATE SET strokes = excluded.strokes, updated_at = excluded.updated_at`,
        token,
        hole,
        strokes,
        now
      );
      wrote += 1;
    }
    if (wrote) {
      this.sql.exec("UPDATE players SET updated_at = ? WHERE device_token = ?", now, token);
    }
    return wrote;
  }

  playerPublic(row) {
    const tee = normalizeTee(row.tee) || DEFAULT_TEE;
    return {
      deviceToken: row.device_token,
      nickname: row.nickname,
      division: row.division,
      layout: row.layout,
      tee,
      teeLabel: TEE_LABELS[tee] || tee,
      joinedAt: row.joined_at,
    };
  }

  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    const day = isDateYmd(url.searchParams.get("day"))
      ? url.searchParams.get("day")
      : easternDateStr(0);

    if (path === "/ws" && request.headers.get("upgrade")?.toLowerCase() === "websocket") {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      const tee = normalizeTee(url.searchParams.get("tee")) || "";
      const layout = normalizeLayout(url.searchParams.get("layout")) || "";
      const division = url.searchParams.get("division") || "";
      server.serializeAttachment({ tee, layout, division });
      server.send(
        JSON.stringify({
          type: "board",
          board: this.boardPayload(
            day,
            tee,
            DIVISIONS.has(division) ? division : "",
            layout
          ),
        })
      );
      return new Response(null, { status: 101, webSocket: client });
    }

    if (request.method === "GET" && path === "/board") {
      const tee = normalizeTee(url.searchParams.get("tee")) || "";
      const layout = normalizeLayout(url.searchParams.get("layout")) || "";
      const division = url.searchParams.get("division") || "";
      return json(
        this.boardPayload(day, tee, DIVISIONS.has(division) ? division : "", layout)
      );
    }

    if (request.method === "GET" && path === "/me") {
      const token = cleanToken(request.headers.get("x-device-token") || url.searchParams.get("token"));
      if (!token) return json({ joined: false });
      const player = this.getPlayer(token);
      if (!player) return json({ joined: false, day });
      const tee = normalizeTee(player.tee) || DEFAULT_TEE;
      const layout = normalizeLayout(player.layout) || "";
      return json({
        joined: true,
        day,
        player: this.playerPublic(player),
        board: this.boardPayload(day, tee, "", layout),
      });
    }

    if (request.method === "POST" && path === "/join") {
      const body = await request.json().catch(() => ({}));
      const nickname = cleanNickname(body.nickname);
      const division = normalizeDivision(body.division);
      const layout = normalizeLayout(body.layout || body.courseId);
      const tee = normalizeTee(body.tee) || DEFAULT_TEE;
      let token = cleanToken(body.deviceToken || request.headers.get("x-device-token"));
      if (!nickname || nickname.length < 2) {
        return json({ error: "Nickname must be at least 2 characters." }, 400);
      }
      if (!layout) {
        return json({ error: "Pick a Copper Hills layout (Hill, Marsh, Jungle, or an 18-hole pair)." }, 400);
      }
      if (!token) {
        token = `dev_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
      }
      const now = new Date().toISOString();
      const existing = this.getPlayer(token);
      if (existing) {
        this.sql.exec(
          "UPDATE players SET nickname = ?, division = ?, layout = ?, tee = ?, updated_at = ? WHERE device_token = ?",
          nickname,
          division,
          layout,
          tee,
          now,
          token
        );
      } else {
        this.sql.exec(
          `INSERT INTO players (device_token, nickname, division, layout, tee, joined_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          token,
          nickname,
          division,
          layout,
          tee,
          now,
          now
        );
      }

      // Seed / refresh hole scores from the phone (same path as POST /scores and Edit→Save).
      const seed = Array.isArray(body.scores) ? body.scores : [];
      this.seedPlayerScores(token, seed, { allowClear: true });

      const board = this.boardPayload(day, tee, "", layout);
      this.broadcast({ type: "board", board: this.boardPayload(day, "", "", "") });
      return json({
        ok: true,
        day,
        deviceToken: token,
        player: { deviceToken: token, nickname, division, layout, tee, teeLabel: TEE_LABELS[tee] || tee },
        board,
      });
    }

    // Bulk hole sync without re-joining — used right after Join and whenever Board reopens.
    if (request.method === "POST" && path === "/scores") {
      const body = await request.json().catch(() => ({}));
      const token = cleanToken(body.deviceToken || request.headers.get("x-device-token"));
      if (!token) return json({ error: "Missing device token." }, 400);
      const player = this.getPlayer(token);
      if (!player) return json({ error: "Join today's competition first.", code: "NOT_JOINED" }, 403);

      const seed = Array.isArray(body.scores) ? body.scores : [];
      const synced = this.seedPlayerScores(token, seed, { allowClear: false });
      const playerTee = normalizeTee(player.tee) || DEFAULT_TEE;
      const playerLayout = normalizeLayout(player.layout) || "";
      // Re-read in case profile was updated in the same tick elsewhere
      const latest = this.getPlayer(token) || player;
      const tee = normalizeTee(latest.tee) || playerTee;
      const layout = normalizeLayout(latest.layout) || playerLayout;
      const board = this.boardPayload(day, tee, "", layout);
      this.broadcast({ type: "board", board: this.boardPayload(day, "", "", "") });
      return json({ ok: true, synced, board });
    }

    if (request.method === "POST" && (path === "/profile" || path === "/tee")) {
      const body = await request.json().catch(() => ({}));
      const token = cleanToken(body.deviceToken || request.headers.get("x-device-token"));
      if (!token) return json({ error: "Missing device token." }, 400);
      const player = this.getPlayer(token);
      if (!player) return json({ error: "Join today's competition first.", code: "NOT_JOINED" }, 403);

      const tee = normalizeTee(body.tee) || normalizeTee(player.tee) || DEFAULT_TEE;
      const division =
        body.division != null && String(body.division).trim() !== ""
          ? normalizeDivision(body.division)
          : player.division;
      const layout =
        body.layout != null && String(body.layout).trim() !== ""
          ? normalizeLayout(body.layout) || player.layout
          : player.layout;
      const now = new Date().toISOString();
      this.sql.exec(
        "UPDATE players SET tee = ?, division = ?, layout = ?, updated_at = ? WHERE device_token = ?",
        tee,
        division,
        layout,
        now,
        token
      );
      const updated = this.getPlayer(token);
      const board = this.boardPayload(day, tee, "", layout);
      this.broadcast({ type: "board", board: this.boardPayload(day, "", "", "") });
      return json({ ok: true, player: this.playerPublic(updated), board });
    }

    if (request.method === "POST" && path === "/score") {
      const body = await request.json().catch(() => ({}));
      const token = cleanToken(body.deviceToken || request.headers.get("x-device-token"));
      if (!token) return json({ error: "Missing device token." }, 400);
      const player = this.getPlayer(token);
      if (!player) return json({ error: "Join today's competition first.", code: "NOT_JOINED" }, 403);

      const mutationId = cleanMutationId(body.mutationId);
      const playerTee = normalizeTee(player.tee) || DEFAULT_TEE;
      const playerLayout = normalizeLayout(player.layout) || "";
      if (mutationId) {
        const prior = this.sql
          .exec("SELECT mutation_id FROM score_mutations WHERE mutation_id = ?", mutationId)
          .toArray();
        if (prior.length) {
          return json({
            ok: true,
            idempotent: true,
            board: this.boardPayload(day, playerTee, "", playerLayout),
          });
        }
      }

      const hole = clampHole(body.hole);
      if (hole == null) return json({ error: "Hole must be 1–18." }, 400);
      const clear = body.strokes == null || body.strokes === "";
      const strokes = clear ? null : clampStrokes(body.strokes);
      if (!clear && strokes == null) return json({ error: "Strokes must be 1–20." }, 400);

      const now = new Date().toISOString();
      if (clear) {
        this.sql.exec("DELETE FROM scores WHERE device_token = ? AND hole = ?", token, hole);
      } else {
        this.sql.exec(
          `INSERT INTO scores (device_token, hole, strokes, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(device_token, hole) DO UPDATE SET strokes = excluded.strokes, updated_at = excluded.updated_at`,
          token,
          hole,
          strokes,
          now
        );
      }
      this.sql.exec("UPDATE players SET updated_at = ? WHERE device_token = ?", now, token);
      if (mutationId) {
        this.sql.exec(
          `INSERT OR IGNORE INTO score_mutations (mutation_id, device_token, hole, strokes, created_at)
           VALUES (?, ?, ?, ?, ?)`,
          mutationId,
          token,
          hole,
          strokes,
          now
        );
      }

      const board = this.boardPayload(day, playerTee, "", playerLayout);
      this.broadcast({ type: "board", board: this.boardPayload(day, "", "", "") });
      return json({ ok: true, board });
    }

    if (request.method === "POST" && path === "/leave") {
      const body = await request.json().catch(() => ({}));
      const token = cleanToken(body.deviceToken || request.headers.get("x-device-token"));
      if (!token) return json({ error: "Missing device token." }, 400);
      this.sql.exec("DELETE FROM scores WHERE device_token = ?", token);
      this.sql.exec("DELETE FROM score_mutations WHERE device_token = ?", token);
      this.sql.exec("DELETE FROM players WHERE device_token = ?", token);
      const board = this.boardPayload(day, "", "", "");
      this.broadcast({ type: "board", board });
      return json({ ok: true, board });
    }

    return json({ error: "Not found" }, 404);
  }

  async webSocketMessage(ws, message) {
    try {
      const msg = typeof message === "string" ? JSON.parse(message) : JSON.parse(String(message));
      if (msg?.type === "ping") {
        ws.send(JSON.stringify({ type: "pong", t: Date.now() }));
        return;
      }
      if (msg?.type === "subscribe") {
        const tee = normalizeTee(msg.tee) || "";
        const layout = normalizeLayout(msg.layout) || "";
        const division = String(msg.division || "");
        ws.serializeAttachment({ tee, layout, division });
        const day = easternDateStr(0);
        ws.send(
          JSON.stringify({
            type: "board",
            board: this.boardPayload(
              day,
              tee,
              DIVISIONS.has(division) ? division : "",
              layout
            ),
          })
        );
      }
    } catch {
      /* ignore */
    }
  }

  async webSocketClose(ws) {
    try {
      ws.close();
    } catch {
      /* ignore */
    }
  }
}

// ============================================================================
// Worker router
// ============================================================================
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    const competeOn = competitionOn(env);

    if (pathname.startsWith("/ws/compete") || pathname === "/ws/compete") {
      if (!competeOn) return competitionDisabledResponse();
      const day = isDateYmd(url.searchParams.get("day"))
        ? url.searchParams.get("day")
        : easternDateStr(0);
      const stub = dayStub(env, day);
      const forward = new URL("https://day/ws");
      forward.searchParams.set("day", day);
      const tee = url.searchParams.get("tee");
      if (tee) forward.searchParams.set("tee", tee);
      const layout = url.searchParams.get("layout");
      if (layout) forward.searchParams.set("layout", layout);
      const division = url.searchParams.get("division");
      if (division) forward.searchParams.set("division", division);
      return stub.fetch(new Request(forward.toString(), request));
    }

    // Mode-open analytics (Workers Analytics Engine). CORS open for demo-hub beacons.
    if (pathname === "/api/track" || pathname === "/api/track/") {
      return handleModeTrack(request, env, "course");
    }

    if (pathname.startsWith("/api/compete")) {
      if (request.method === "GET" && pathname === "/api/compete/status") {
        return json({ enabled: competeOn, clubId: CLUB_ID });
      }
      if (!competeOn) return competitionDisabledResponse();

      const day = isDateYmd(url.searchParams.get("day"))
        ? url.searchParams.get("day")
        : easternDateStr(0);

      if (request.method === "GET" && pathname === "/api/compete/today") {
        return json({ ...boardMeta(day), today: day, enabled: true });
      }

      if (request.method === "GET" && pathname === "/api/compete/rollup") {
        const period = String(url.searchParams.get("period") || "week").toLowerCase();
        const days = period === "month" ? 30 : 7;
        const bestByNick = new Map();
        const daily = [];
        for (let i = 0; i < days; i += 1) {
          const d = easternDateStr(-i);
          const stub = dayStub(env, d);
          const res = await stub.fetch(`https://day/board?day=${encodeURIComponent(d)}`);
          if (!res.ok) continue;
          const board = await res.json();
          daily.push({
            day: d,
            playerCount: board.playerCount || 0,
            leaders: (board.standings || []).slice(0, 5).map((s) => ({
              nickname: s.nickname,
              gross: s.gross,
              thru: s.thru,
              division: s.division,
              layout: s.layout,
            })),
          });
          for (const s of board.standings || []) {
            if (!s.complete || s.gross == null) continue;
            const key = `${s.nickname}|${s.division}|${s.layout}`;
            const prev = bestByNick.get(key);
            if (!prev || s.gross < prev.gross) {
              bestByNick.set(key, {
                nickname: s.nickname,
                division: s.division,
                layout: s.layout,
                gross: s.gross,
                day: d,
              });
            }
          }
        }
        const best = [...bestByNick.values()].sort((a, b) => a.gross - b.gross).slice(0, 25);
        return json({
          stub: true,
          period: period === "month" ? "month" : "week",
          label: "Gross · Unofficial",
          note: "Simple best-round rollup across recent day boards. Not an official handicap series.",
          best,
          daily,
        });
      }

      const stub = dayStub(env, day);
      let doPath = "/board";
      if (pathname === "/api/compete/board" || pathname === "/api/compete/standings") doPath = "/board";
      else if (pathname === "/api/compete/me") doPath = "/me";
      else if (pathname === "/api/compete/join" && request.method === "POST") doPath = "/join";
      else if (
        (pathname === "/api/compete/profile" || pathname === "/api/compete/tee") &&
        request.method === "POST"
      ) {
        doPath = "/profile";
      } else if (pathname === "/api/compete/score" && request.method === "POST") doPath = "/score";
      else if (pathname === "/api/compete/scores" && request.method === "POST") doPath = "/scores";
      else if (pathname === "/api/compete/leave" && request.method === "POST") doPath = "/leave";
      else if (pathname !== "/api/compete/board" && pathname !== "/api/compete/me") {
        return json({ error: "Competition route not found." }, 404);
      }

      const forward = new URL(`https://day${doPath}`);
      forward.searchParams.set("day", day);
      for (const [k, v] of url.searchParams.entries()) {
        if (k !== "day") forward.searchParams.set(k, v);
      }
      return stub.fetch(new Request(forward.toString(), request));
    }

    // Clubhouse TV / board deep path — only when Competition is enabled.
    if (pathname === "/board" || pathname === "/board/") {
      if (!competeOn) {
        return new Response("Competition is disabled for this course.", {
          status: 404,
          headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
        });
      }
      return env.ASSETS.fetch(new Request(new URL("/", url), request));
    }

    return env.ASSETS.fetch(request);
  },
};
