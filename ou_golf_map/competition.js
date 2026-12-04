/* Competition mode client — join today's board, sync hole scores, live standings. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.OUCompetition = api;
})(
  typeof globalThis !== "undefined" ? globalThis : typeof self !== "undefined" ? self : undefined,
  function () {
  var TOKEN_KEY = "ou-compete-device-v1";
  var SESSION_KEY = "ou-compete-session-v1";
  var COURSE_LABELS = { katke: "Katke-Cousins", sharf: "R&S Sharf" };
  var DIVISION_LABELS = { open: "Open", women: "Women", senior: "Senior" };

  function todayEastern() {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Detroit",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  }

  function makeToken() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
      return "dev_" + crypto.randomUUID().replace(/-/g, "").slice(0, 20);
    }
    return "dev_" + String(Date.now()) + Math.random().toString(16).slice(2, 10);
  }

  function deviceToken() {
    try {
      var t = localStorage.getItem(TOKEN_KEY);
      if (t && /^[a-zA-Z0-9_-]{8,64}$/.test(t)) return t;
      t = makeToken();
      localStorage.setItem(TOKEN_KEY, t);
      return t;
    } catch (e) {
      return makeToken();
    }
  }

  function loadSession() {
    try {
      var raw = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
      if (!raw || raw.day !== todayEastern()) return null;
      return raw;
    } catch (e) {
      return null;
    }
  }

  function saveSession(session) {
    try {
      if (!session) localStorage.removeItem(SESSION_KEY);
      else localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch (e) {
      /* ignore quota */
    }
  }

  function apiUrl(path, params) {
    var u = new URL(path, location.origin);
    if (params) {
      Object.keys(params).forEach(function (k) {
        if (params[k] != null && params[k] !== "") u.searchParams.set(k, params[k]);
      });
    }
    return u.toString();
  }

  async function api(path, opts) {
    opts = opts || {};
    var headers = Object.assign({ accept: "application/json" }, opts.headers || {});
    if (opts.body && !headers["content-type"]) headers["content-type"] = "application/json";
    var token = deviceToken();
    headers["x-device-token"] = token;
    var res = await fetch(apiUrl(path, opts.params), {
      method: opts.method || "GET",
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      cache: "no-store",
    });
    var data = null;
    try {
      data = await res.json();
    } catch (e) {
      data = null;
    }
    if (!res.ok) {
      var err = new Error((data && data.error) || "Request failed");
      err.status = res.status;
      err.code = data && data.code;
      err.data = data;
      throw err;
    }
    return data;
  }

  function scoresPayload(scoresObj) {
    var out = [];
    if (!scoresObj) return out;
    for (var n = 1; n <= 18; n += 1) {
      var v = scoresObj[n];
      if (v == null) v = scoresObj[String(n)];
      if (v == null) continue;
      out.push({ hole: n, strokes: v });
    }
    return out;
  }

  function formatThru(thru) {
    if (!thru) return "—";
    return "Thru " + thru;
  }

  function formatGross(gross) {
    if (gross == null) return "—";
    return String(gross);
  }

  function renderStandingsHtml(board, opts) {
    opts = opts || {};
    var standings = (board && board.standings) || [];
    var me = opts.deviceToken || "";
    var rows = standings
      .map(function (s) {
        var mine = me && s.deviceToken === me ? " is-me" : "";
        return (
          '<tr class="compete-row' +
          mine +
          '">' +
          '<td class="compete-rank">' +
          s.rank +
          "</td>" +
          '<td class="compete-name">' +
          escapeHtml(s.nickname) +
          '<span class="compete-meta">' +
          escapeHtml(s.divisionLabel || DIVISION_LABELS[s.division] || s.division) +
          " · " +
          escapeHtml(s.layoutLabel || COURSE_LABELS[s.layout] || s.layout) +
          "</span></td>" +
          '<td class="compete-thru">' +
          formatThru(s.thru) +
          "</td>" +
          '<td class="compete-gross">' +
          formatGross(s.gross) +
          "</td>" +
          "</tr>"
        );
      })
      .join("");
    if (!rows) {
      rows =
        '<tr><td colspan="4" class="compete-empty">No scores on the board yet. Join and post a hole.</td></tr>';
    }
    return (
      '<div class="compete-board-head">' +
      "<div><strong>" +
      escapeHtml((board && board.label) || "Gross · Unofficial") +
      "</strong>" +
      '<span class="compete-day"> · ' +
      escapeHtml((board && board.day) || todayEastern()) +
      "</span></div>" +
      '<div class="compete-count">' +
      ((board && board.playerCount) || 0) +
      " playing</div>" +
      "</div>" +
      '<table class="compete-table" aria-label="Today\'s gross leaderboard">' +
      "<thead><tr><th>#</th><th>Player</th><th>Thru</th><th>Gross</th></tr></thead>" +
      "<tbody>" +
      rows +
      "</tbody></table>"
    );
  }

  function escapeHtml(s) {
    return String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function connectBoard(onBoard, opts) {
    opts = opts || {};
    var day = opts.day || todayEastern();
    var division = opts.division || "";
    var protocol = location.protocol === "https:" ? "wss:" : "ws:";
    var u = new URL(protocol + "//" + location.host + "/ws/compete");
    u.searchParams.set("day", day);
    if (division) u.searchParams.set("division", division);
    var ws;
    var closed = false;
    var retry = 0;
    var timer = null;

    function open() {
      if (closed) return;
      try {
        ws = new WebSocket(u.toString());
      } catch (e) {
        schedule();
        return;
      }
      ws.addEventListener("open", function () {
        retry = 0;
      });
      ws.addEventListener("message", function (ev) {
        try {
          var msg = JSON.parse(ev.data);
          if (msg.type === "board" && typeof onBoard === "function") onBoard(msg.board);
        } catch (e) {
          /* ignore */
        }
      });
      ws.addEventListener("close", function () {
        if (!closed) schedule();
      });
      ws.addEventListener("error", function () {
        try {
          ws.close();
        } catch (e) {
          /* ignore */
        }
      });
    }

    function schedule() {
      if (closed) return;
      var wait = Math.min(15000, 800 * Math.pow(1.6, retry));
      retry += 1;
      timer = setTimeout(open, wait);
    }

    open();
    return {
      close: function () {
        closed = true;
        if (timer) clearTimeout(timer);
        try {
          if (ws) ws.close();
        } catch (e) {
          /* ignore */
        }
      },
    };
  }

  function isEnabled() {
    if (typeof globalThis !== "undefined" && typeof globalThis.OU_COMPETITION_ENABLED === "boolean") {
      return globalThis.OU_COMPETITION_ENABLED === true;
    }
    return true;
  }

  return {
    isEnabled: isEnabled,
    todayEastern: todayEastern,
    deviceToken: deviceToken,
    loadSession: loadSession,
    saveSession: saveSession,
    scoresPayload: scoresPayload,
    courseLabel: function (id) {
      return COURSE_LABELS[id] || id;
    },
    divisionLabel: function (id) {
      return DIVISION_LABELS[id] || id;
    },
    renderStandingsHtml: renderStandingsHtml,
    connectBoard: connectBoard,
    fetchBoard: function (params) {
      return api("/api/compete/board", { params: params || {} });
    },
    fetchMe: function () {
      return api("/api/compete/me", { params: { day: todayEastern() } });
    },
    fetchRollup: function (period) {
      return api("/api/compete/rollup", { params: { period: period || "week" } });
    },
    join: function (opts) {
      opts = opts || {};
      return api("/api/compete/join", {
        method: "POST",
        params: { day: todayEastern() },
        body: {
          nickname: opts.nickname,
          division: opts.division || "open",
          layout: opts.layout,
          deviceToken: deviceToken(),
          scores: opts.scores || [],
        },
      }).then(function (data) {
        saveSession({
          day: data.day || todayEastern(),
          nickname: data.player.nickname,
          division: data.player.division,
          layout: data.player.layout,
          deviceToken: data.deviceToken || deviceToken(),
        });
        return data;
      });
    },
    leave: function () {
      return api("/api/compete/leave", {
        method: "POST",
        params: { day: todayEastern() },
        body: { deviceToken: deviceToken() },
      }).then(function (data) {
        saveSession(null);
        return data;
      });
    },
    postScore: function (hole, strokes, mutationId) {
      var session = loadSession();
      if (!session) return Promise.resolve(null);
      return api("/api/compete/score", {
        method: "POST",
        params: { day: session.day || todayEastern() },
        body: {
          deviceToken: deviceToken(),
          hole: hole,
          strokes: strokes,
          mutationId: mutationId || "m_" + Date.now() + "_" + hole + "_" + String(strokes),
        },
      });
    },
    isBoardMode: function () {
      try {
        var q = new URLSearchParams(location.search);
        if (q.get("board") === "1" || q.get("tv") === "1") return true;
        var path = location.pathname.replace(/\/+$/, "");
        return path === "/board";
      } catch (e) {
        return false;
      }
    },
    wantsJoinSheet: function () {
      try {
        return new URLSearchParams(location.search).get("compete") === "1";
      } catch (e) {
        return false;
      }
    },
  };
  }
);
