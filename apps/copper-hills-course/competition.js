/* Competition mode client — join today's board, sync hole scores, live standings. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.OUCompetition = api;
})(
  typeof globalThis !== "undefined" ? globalThis : typeof self !== "undefined" ? self : undefined,
  function () {
  var TOKEN_KEY = "ch-compete-device-v1";
  var SESSION_KEY = "ch-compete-session-v1";
  var COURSE_LABELS = {
    jungle: "Jungle",
    hill: "Hill",
    marsh: "Marsh",
    hillmarsh: "Hill → Marsh",
    marshhill: "Marsh → Hill",
    hilljungle: "Hill → Jungle",
    junglehill: "Jungle → Hill",
    marshjungle: "Marsh → Jungle",
    junglemarsh: "Jungle → Marsh",
  };
  var DIVISION_LABELS = { open: "Open", women: "Women", senior: "Senior" };
  var DEFAULT_TEES = [
    { id: "black", label: "Black" },
    { id: "gold", label: "Gold" },
    { id: "bear", label: "Bear" },
    { id: "white", label: "White" },
    { id: "cub", label: "Cub" },
    { id: "silver", label: "Silver" },
  ];

  function tees() {
    if (typeof globalThis !== "undefined" && Array.isArray(globalThis.CH_COMPETITION_TEES)) {
      return globalThis.CH_COMPETITION_TEES;
    }
    return DEFAULT_TEES;
  }

  function teeLabel(id) {
    var row = tees().find(function (t) {
      return t.id === id;
    });
    if (row) return row.label;
    if (!id) return "Tee";
    return String(id).charAt(0).toUpperCase() + String(id).slice(1);
  }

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
    return String(thru);
  }

  function formatGross(gross) {
    if (gross == null) return "—";
    return String(gross);
  }

  function renderStandingsHtml(board, opts) {
    opts = opts || {};
    var standings = (board && board.standings) || [];
    var me = opts.deviceToken || "";
    var mixedTees = !!(board && board.mixedTees);
    var mixedCourses = !!(board && board.mixedCourses);
    var flight =
      (board && board.flightLabel) ||
      (mixedTees || mixedCourses
        ? "Mixed board (not apples-to-apples)"
        : teeLabel(board && board.teeFilter) + " tees");
    var rows = standings
      .map(function (s) {
        var mine = me && s.deviceToken === me ? " is-me" : "";
        var courseClass = "";
        if (s.layout) {
          if (s.layout.indexOf("jungle") !== -1) courseClass = " is-jungle";
          else if (s.layout.indexOf("marsh") !== -1) courseClass = " is-marsh";
          else if (s.layout.indexOf("hill") !== -1) courseClass = " is-hill";
        }
        var teeName = s.teeLabel || teeLabel(s.tee);
        var courseName = s.layoutLabel || COURSE_LABELS[s.layout] || s.layout;
        var title =
          escapeHtml(s.nickname) +
          " · " +
          escapeHtml(teeName) +
          (mixedCourses ? " · " + escapeHtml(courseName) : "");
        var metaBits = [
          s.divisionLabel || DIVISION_LABELS[s.division] || s.division,
        ];
        if (!mixedCourses) metaBits.push(courseName);
        return (
          '<tr class="compete-row' +
          courseClass +
          mine +
          '">' +
          '<td class="compete-rank">' +
          s.rank +
          "</td>" +
          '<td class="compete-name">' +
          title +
          '<span class="compete-meta">' +
          escapeHtml(metaBits.filter(Boolean).join(" · ")) +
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
        '<tr><td colspan="4" class="compete-empty">No players in this flight yet. Join, post a hole, or switch tee/layout chips to find your group.</td></tr>';
    }
    var mixedParts = [];
    if (mixedCourses) mixedParts.push("courses");
    if (mixedTees) mixedParts.push("tees");
    var mixedNote = mixedParts.length
      ? '<p class="compete-mixed-note">Mixed ' +
        mixedParts.join(" + ") +
        " — not an apples-to-apples competition. Prefer a single course and tee flight.</p>"
      : "";
    var playerHead = mixedCourses ? "Player · Tee · Course" : "Player · Tee";
    return (
      '<div class="compete-board-head">' +
      "<div><strong>" +
      escapeHtml(flight) +
      "</strong>" +
      '<span class="compete-day"> · ' +
      escapeHtml((board && board.label) || "Gross · Unofficial") +
      " · " +
      escapeHtml((board && board.day) || todayEastern()) +
      "</span></div>" +
      '<div class="compete-count">' +
      standings.length +
      " in flight</div>" +
      "</div>" +
      mixedNote +
      '<table class="compete-table" aria-label="Today\'s gross leaderboard by course and tee">' +
      "<colgroup>" +
      '<col class="compete-col-rank" />' +
      '<col class="compete-col-name" />' +
      '<col class="compete-col-thru" />' +
      '<col class="compete-col-gross" />' +
      "</colgroup>" +
      "<thead><tr>" +
      '<th scope="col" class="compete-rank">#</th>' +
      '<th scope="col" class="compete-name">' +
      playerHead +
      "</th>" +
      '<th scope="col" class="compete-thru">Thru</th>' +
      '<th scope="col" class="compete-gross">Gross</th>' +
      "</tr></thead>" +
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
    var tee = opts.tee || "";
    var layout = opts.layout || "";
    var division = opts.division || "";
    var protocol = location.protocol === "https:" ? "wss:" : "ws:";
    var u = new URL(protocol + "//" + location.host + "/ws/compete");
    u.searchParams.set("day", day);
    if (tee) u.searchParams.set("tee", tee);
    if (layout) u.searchParams.set("layout", layout);
    if (division) u.searchParams.set("division", division);
    var ws;
    var closed = false;
    var retry = 0;
    var timer = null;
    var pingTimer = null;

    function clearPing() {
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
    }

    function open() {
      if (closed) return;
      clearPing();
      try {
        ws = new WebSocket(u.toString());
      } catch (e) {
        schedule();
        return;
      }
      ws.addEventListener("open", function () {
        retry = 0;
        try {
          ws.send(
            JSON.stringify({
              type: "subscribe",
              tee: tee,
              layout: layout,
              division: division,
            })
          );
        } catch (e) {
          /* ignore */
        }
        pingTimer = setInterval(function () {
          try {
            if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: "ping" }));
          } catch (e) {
            /* ignore */
          }
        }, 25000);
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
        clearPing();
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
        clearPing();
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
    if (typeof globalThis !== "undefined" && typeof globalThis.CH_COMPETITION_ENABLED === "boolean") {
      return globalThis.CH_COMPETITION_ENABLED === true;
    }
    return true;
  }

  function rememberPlayer(data) {
    var p = (data && data.player) || {};
    saveSession({
      day: (data && data.day) || todayEastern(),
      nickname: p.nickname,
      division: p.division,
      layout: p.layout,
      tee: p.tee,
      deviceToken: (data && data.deviceToken) || p.deviceToken || deviceToken(),
    });
  }

  return {
    isEnabled: isEnabled,
    todayEastern: todayEastern,
    deviceToken: deviceToken,
    loadSession: loadSession,
    saveSession: saveSession,
    scoresPayload: scoresPayload,
    tees: tees,
    teeLabel: teeLabel,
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
          tee: opts.tee,
          deviceToken: deviceToken(),
          scores: opts.scores || [],
        },
      }).then(function (data) {
        rememberPlayer(data);
        return data;
      });
    },
    updateProfile: function (opts) {
      opts = opts || {};
      var session = loadSession();
      if (!session) return Promise.resolve(null);
      return api("/api/compete/profile", {
        method: "POST",
        params: { day: session.day || todayEastern() },
        body: {
          deviceToken: deviceToken(),
          tee: opts.tee,
          division: opts.division,
          layout: opts.layout,
        },
      }).then(function (data) {
        rememberPlayer(Object.assign({}, data, { day: session.day || todayEastern() }));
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
    /** Bulk upsert current local hole scores (Join / Board reopen — same seed as Edit→Save). */
    syncScores: function (scores) {
      var session = loadSession();
      if (!session) return Promise.resolve(null);
      var list = Array.isArray(scores) ? scores : scoresPayload(scores);
      if (!list.length) return Promise.resolve(null);
      return api("/api/compete/scores", {
        method: "POST",
        params: { day: session.day || todayEastern() },
        body: {
          deviceToken: deviceToken(),
          scores: list,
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
