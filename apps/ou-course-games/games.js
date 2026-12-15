/* Foursome games for OU Course Games — Best Ball, Skins, Wolf, Nassau. localStorage only. */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.OUGames = api;
})(
  typeof globalThis !== "undefined" ? globalThis : typeof self !== "undefined" ? self : undefined,
  function () {
    var STORAGE_KEY = "ou-course-games-state-v1";
    var FORMATS = ["bestball", "skins", "wolf", "nassau"];
    var FORMAT_LABELS = {
      bestball: "Best Ball",
      skins: "Skins",
      wolf: "Wolf",
      nassau: "Nassau",
    };

    var state = defaultState();
    var hooks = {
      getPar: function () {
        return null;
      },
      getHoleHcp: function () {
        return null;
      },
      setPrimaryScore: null,
      getPlayingCourse: function () {
        return "katke";
      },
    };
    var focus = { course: null, hole: null };
    var syncingPrimary = false;
    var els = {};

    function defaultBestBall() {
      return {
        teamA: ["p0", "p1"],
        teamB: ["p2", "p3"],
        useHandicap: false,
        handicaps: { p0: 0, p1: 0, p2: 0, p3: 0 },
      };
    }

    function defaultState() {
      return {
        format: "bestball",
        playerCount: 4,
        players: [
          { id: "p0", name: "You" },
          { id: "p1", name: "P2" },
          { id: "p2", name: "P3" },
          { id: "p3", name: "P4" },
        ],
        skinsCarry: true,
        bestBall: defaultBestBall(),
        scores: { katke: {}, sharf: {} },
        wolf: { katke: {}, sharf: {} },
      };
    }

    function clampStrokes(value) {
      if (typeof OUScore !== "undefined" && OUScore.clampStrokes) {
        return OUScore.clampStrokes(value);
      }
      var n = typeof value === "number" ? value : parseInt(String(value).trim(), 10);
      if (!isFinite(n) || Math.round(n) !== n || n < 1 || n > 20) return null;
      return n;
    }

    function load() {
      try {
        var raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
        if (!raw || typeof raw !== "object") return defaultState();
        var base = defaultState();
        var fmt = raw.format === "stroke" ? "bestball" : raw.format;
        base.format = FORMATS.indexOf(fmt) >= 0 ? fmt : "bestball";
        base.playerCount = Math.min(4, Math.max(2, parseInt(raw.playerCount, 10) || 4));
        base.skinsCarry = raw.skinsCarry !== false;
        if (Array.isArray(raw.players)) {
          for (var i = 0; i < 4; i += 1) {
            var name = raw.players[i] && raw.players[i].name;
            if (typeof name === "string" && name.trim()) {
              base.players[i].name = name.trim().slice(0, 16);
            }
          }
        }
        base.bestBall = sanitizeBestBall(raw.bestBall);
        if (base.format === "bestball") base.playerCount = 4;
        base.scores = sanitizeScores(raw.scores);
        base.wolf = sanitizeWolf(raw.wolf);
        return base;
      } catch (e) {
        return defaultState();
      }
    }

    function sanitizeBestBall(raw) {
      var out = defaultBestBall();
      if (!raw || typeof raw !== "object") return ensureBestBallTeams(out);
      out.useHandicap = raw.useHandicap === true;
      var hcps = raw.handicaps && typeof raw.handicaps === "object" ? raw.handicaps : {};
      for (var p = 0; p < 4; p += 1) {
        var id = "p" + p;
        var n = parseInt(hcps[id], 10);
        out.handicaps[id] = isFinite(n) ? Math.min(54, Math.max(0, n)) : 0;
      }
      function cleanPair(arr) {
        if (!Array.isArray(arr)) return [];
        return arr.filter(function (pid) {
          return /^p[0-3]$/.test(pid);
        }).slice(0, 2);
      }
      if (Array.isArray(raw.teamA) || Array.isArray(raw.teamB)) {
        out.teamA = cleanPair(raw.teamA);
        out.teamB = cleanPair(raw.teamB);
      } else if (Array.isArray(raw.team) && raw.team.length >= 2) {
        // Migrate old 1-pair-vs-par shape → Team A = old pair, Team B = the other two.
        out.teamA = cleanPair(raw.team);
        out.teamB = ["p0", "p1", "p2", "p3"].filter(function (pid) {
          return out.teamA.indexOf(pid) < 0;
        }).slice(0, 2);
      }
      return ensureBestBallTeams(out);
    }

    /** Four distinct slots: Team A (2) vs Team B (2). */
    function ensureBestBallTeams(bb) {
      var ids = ["p0", "p1", "p2", "p3"];
      var assigned = [];
      function take(preferred) {
        if (preferred && ids.indexOf(preferred) >= 0 && assigned.indexOf(preferred) < 0) {
          assigned.push(preferred);
          return preferred;
        }
        for (var i = 0; i < ids.length; i += 1) {
          if (assigned.indexOf(ids[i]) < 0) {
            assigned.push(ids[i]);
            return ids[i];
          }
        }
        return ids[0];
      }
      var a = Array.isArray(bb.teamA) ? bb.teamA : [];
      var b = Array.isArray(bb.teamB) ? bb.teamB : [];
      bb.teamA = [take(a[0]), take(a[1])];
      bb.teamB = [take(b[0]), take(b[1])];
      delete bb.team;
      return bb;
    }

    function bestBallRoster() {
      ensureBestBallTeams(state.bestBall);
      return state.bestBall.teamA.concat(state.bestBall.teamB);
    }

    function setBestBallSlot(teamKey, slotIdx, newId) {
      ensureBestBallTeams(state.bestBall);
      if (teamKey !== "teamA" && teamKey !== "teamB") return;
      if (slotIdx !== 0 && slotIdx !== 1) return;
      if (!/^p[0-3]$/.test(newId)) return;
      var slots = [
        { key: "teamA", idx: 0 },
        { key: "teamA", idx: 1 },
        { key: "teamB", idx: 0 },
        { key: "teamB", idx: 1 },
      ];
      var curId = state.bestBall[teamKey][slotIdx];
      if (curId === newId) return;
      var other = slots.find(function (s) {
        return state.bestBall[s.key][s.idx] === newId;
      });
      state.bestBall[teamKey][slotIdx] = newId;
      if (other) state.bestBall[other.key][other.idx] = curId;
      ensureBestBallTeams(state.bestBall);
    }

    function sanitizeScores(raw) {
      var out = { katke: {}, sharf: {} };
      ["katke", "sharf"].forEach(function (course) {
        var bag = raw && raw[course];
        if (!bag || typeof bag !== "object") return;
        for (var n = 1; n <= 18; n += 1) {
          var hole = bag[n] != null ? bag[n] : bag[String(n)];
          if (!hole || typeof hole !== "object") continue;
          var row = {};
          for (var p = 0; p < 4; p += 1) {
            var id = "p" + p;
            var strokes = clampStrokes(hole[id]);
            if (strokes != null) row[id] = strokes;
          }
          if (Object.keys(row).length) out[course][n] = row;
        }
      });
      return out;
    }

    function sanitizeWolf(raw) {
      var out = { katke: {}, sharf: {} };
      ["katke", "sharf"].forEach(function (course) {
        var bag = raw && raw[course];
        if (!bag || typeof bag !== "object") return;
        for (var n = 1; n <= 18; n += 1) {
          var hole = bag[n] != null ? bag[n] : bag[String(n)];
          if (!hole || typeof hole !== "object") continue;
          var wolfId = typeof hole.wolfId === "string" ? hole.wolfId : null;
          var partnerId = typeof hole.partnerId === "string" ? hole.partnerId : null;
          var lone = hole.lone === true;
          if (!wolfId) continue;
          out[course][n] = { wolfId: wolfId, partnerId: lone ? null : partnerId, lone: lone };
        }
      });
      return out;
    }

    function save() {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch (e) {
        /* private mode */
      }
    }

    function activePlayers() {
      return state.players.slice(0, state.playerCount);
    }

    /** Players whose scores count for the current format. */
    function scoringPlayers() {
      if (state.format === "bestball") {
        return bestBallRoster().map(function (id) {
          return (
            state.players.find(function (p) {
              return p.id === id;
            }) || { id: id, name: id }
          );
        });
      }
      return activePlayers();
    }

    function holeScores(course, hole) {
      var bag = state.scores[course] && state.scores[course][hole];
      return bag || {};
    }

    /**
     * Strokes received on a hole from course handicap + stroke index (1–18).
     * CH 12 → 1 stroke on indexes 1–12; CH 20 → 1 everywhere + extra on 1–2.
     */
    function strokesOnHole(courseHcp, holeHcpIndex) {
      var ch = parseInt(courseHcp, 10);
      var idx = parseInt(holeHcpIndex, 10);
      if (!isFinite(ch) || ch <= 0 || !isFinite(idx) || idx < 1 || idx > 18) return 0;
      var full = Math.floor(ch / 18);
      var rem = ch % 18;
      return full + (idx <= rem ? 1 : 0);
    }

    function playerCourseHcp(playerId) {
      var n = state.bestBall && state.bestBall.handicaps
        ? parseInt(state.bestBall.handicaps[playerId], 10)
        : 0;
      return isFinite(n) ? Math.min(54, Math.max(0, n)) : 0;
    }

    function formatToPar(n) {
      if (n == null || !isFinite(n)) return "—";
      if (n === 0) return "E";
      return n > 0 ? "+" + n : String(n);
    }

    function teamBalls(ids, row, holeHcp, useNet) {
      return ids.map(function (id) {
        var gross = row[id];
        var recv = useNet ? strokesOnHole(playerCourseHcp(id), holeHcp) : 0;
        return { id: id, name: playerName(id), gross: gross, recv: recv, net: gross - recv };
      });
    }

    function teamBest(balls, useNet) {
      var vals = balls.map(function (b) {
        return useNet ? b.net : b.gross;
      });
      return Math.min.apply(null, vals);
    }

    function matchStatusLabel(aWins, bWins) {
      var diff = aWins - bWins;
      if (diff === 0) return "All square";
      if (diff > 0) return "Team A " + diff + " up";
      return "Team B " + -diff + " up";
    }

    /** True 2v2 best ball: Team A min vs Team B min each hole; stroke totals + match play. */
    function computeBestBall(course) {
      ensureBestBallTeams(state.bestBall);
      var teamA = state.bestBall.teamA;
      var teamB = state.bestBall.teamB;
      var useNet = state.bestBall.useHandicap === true;
      var history = [];
      var aWins = 0;
      var bWins = 0;
      var halves = 0;
      var counted = 0;
      var totalA = 0;
      var totalB = 0;
      for (var n = 1; n <= 18; n += 1) {
        var row = holeScores(course, n);
        var roster = teamA.concat(teamB);
        var ready = roster.every(function (id) {
          return row[id] != null;
        });
        if (!ready) {
          history.push({ hole: n, status: "open" });
          continue;
        }
        var holeHcp = hooks.getHoleHcp(course, n);
        var par = hooks.getPar(course, n);
        var ballsA = teamBalls(teamA, row, holeHcp, useNet);
        var ballsB = teamBalls(teamB, row, holeHcp, useNet);
        var bestA = teamBest(ballsA, useNet);
        var bestB = teamBest(ballsB, useNet);
        var winner = "halve";
        if (bestA < bestB) {
          winner = "A";
          aWins += 1;
        } else if (bestB < bestA) {
          winner = "B";
          bWins += 1;
        } else {
          halves += 1;
        }
        counted += 1;
        totalA += bestA;
        totalB += bestB;
        history.push({
          hole: n,
          status: "ok",
          winner: winner,
          bestA: bestA,
          bestB: bestB,
          ballsA: ballsA,
          ballsB: ballsB,
          par: par,
          useNet: useNet,
        });
      }
      return {
        teamA: teamA,
        teamB: teamB,
        useNet: useNet,
        history: history,
        counted: counted,
        totalA: totalA,
        totalB: totalB,
        aWins: aWins,
        bWins: bWins,
        halves: halves,
        status: matchStatusLabel(aWins, bWins),
        record: aWins + "–" + bWins + "–" + halves,
      };
    }

    function setHoleScore(course, hole, playerId, strokes) {
      if (!state.scores[course]) state.scores[course] = {};
      if (!state.scores[course][hole]) state.scores[course][hole] = {};
      if (strokes == null) delete state.scores[course][hole][playerId];
      else state.scores[course][hole][playerId] = strokes;
      if (!Object.keys(state.scores[course][hole]).length) {
        delete state.scores[course][hole];
      }
      save();
      if (playerId === "p0" && typeof hooks.setPrimaryScore === "function" && !syncingPrimary) {
        syncingPrimary = true;
        try {
          hooks.setPrimaryScore(course, hole, strokes);
        } finally {
          syncingPrimary = false;
        }
      }
    }

    function wolfMeta(course, hole) {
      var players = activePlayers();
      var saved = state.wolf[course] && state.wolf[course][hole];
      var wolfIndex = (hole - 1) % players.length;
      var wolfId = players[wolfIndex].id;
      var meta = {
        wolfId: wolfId,
        partnerId: null,
        lone: false,
      };
      if (saved && saved.wolfId) {
        meta.wolfId = saved.wolfId;
        meta.partnerId = saved.lone ? null : saved.partnerId;
        meta.lone = saved.lone === true;
      }
      return meta;
    }

    function setWolfMeta(course, hole, patch) {
      if (!state.wolf[course]) state.wolf[course] = {};
      var cur = wolfMeta(course, hole);
      var next = {
        wolfId: patch.wolfId != null ? patch.wolfId : cur.wolfId,
        partnerId: patch.partnerId !== undefined ? patch.partnerId : cur.partnerId,
        lone: patch.lone !== undefined ? patch.lone : cur.lone,
      };
      if (next.lone) next.partnerId = null;
      state.wolf[course][hole] = next;
      save();
    }

    function allScored(course, hole) {
      var row = holeScores(course, hole);
      var players = scoringPlayers();
      for (var i = 0; i < players.length; i += 1) {
        if (row[players[i].id] == null) return false;
      }
      return true;
    }

    /** Stepper display: saved strokes, else hole par — never another hole's score. */
    function displayStrokes(saved, par) {
      if (saved != null) return saved;
      if (typeof par === "number" && par >= 3 && par <= 6) return par;
      return null;
    }

    function missingSavedCount(course, hole) {
      var row = holeScores(course, hole);
      var players = scoringPlayers();
      var missing = 0;
      for (var i = 0; i < players.length; i += 1) {
        if (row[players[i].id] == null) missing += 1;
      }
      return missing;
    }

    /* ---- Skins ---- */
    function computeSkins(course) {
      var players = activePlayers();
      var skins = {};
      players.forEach(function (p) {
        skins[p.id] = 0;
      });
      var carry = 0;
      var history = [];
      for (var n = 1; n <= 18; n += 1) {
        var pot = 1 + carry;
        if (!allScored(course, n)) {
          history.push({ hole: n, status: "open", pot: pot, winnerIds: [] });
          continue;
        }
        var row = holeScores(course, n);
        var best = Infinity;
        players.forEach(function (p) {
          if (row[p.id] < best) best = row[p.id];
        });
        var winners = players.filter(function (p) {
          return row[p.id] === best;
        });
        if (winners.length === 1) {
          skins[winners[0].id] += pot;
          history.push({
            hole: n,
            status: "won",
            pot: pot,
            winnerIds: [winners[0].id],
            winnerName: winners[0].name,
          });
          carry = 0;
        } else {
          history.push({
            hole: n,
            status: "tie",
            pot: pot,
            winnerIds: winners.map(function (w) {
              return w.id;
            }),
          });
          carry = state.skinsCarry ? pot : 0;
        }
      }
      return { skins: skins, carry: carry, history: history };
    }

    /* ---- Wolf ---- */
    function computeWolf(course) {
      var players = activePlayers();
      var points = {};
      players.forEach(function (p) {
        points[p.id] = 0;
      });
      var history = [];
      for (var n = 1; n <= 18; n += 1) {
        var meta = wolfMeta(course, n);
        if (!allScored(course, n)) {
          history.push({ hole: n, status: "open", meta: meta });
          continue;
        }
        var row = holeScores(course, n);
        var wolfTeam = [meta.wolfId];
        if (!meta.lone && meta.partnerId) wolfTeam.push(meta.partnerId);
        var field = players
          .map(function (p) {
            return p.id;
          })
          .filter(function (id) {
            return wolfTeam.indexOf(id) < 0;
          });
        function bestBall(ids) {
          var best = Infinity;
          ids.forEach(function (id) {
            if (row[id] < best) best = row[id];
          });
          return best;
        }
        var wolfScore = bestBall(wolfTeam);
        var fieldScore = field.length ? bestBall(field) : Infinity;
        var stake = meta.lone ? 2 : 1;
        var status = "halve";
        if (wolfScore < fieldScore) {
          status = "wolf";
          wolfTeam.forEach(function (id) {
            points[id] += stake;
          });
        } else if (fieldScore < wolfScore) {
          status = "field";
          field.forEach(function (id) {
            points[id] += stake;
          });
        }
        history.push({
          hole: n,
          status: status,
          stake: stake,
          meta: meta,
          wolfScore: wolfScore,
          fieldScore: fieldScore,
        });
      }
      return { points: points, history: history };
    }

    /* ---- Nassau (front / back / overall stroke units) ---- */
    function nineStrokes(course, playerId, start, end) {
      var total = 0;
      var counted = 0;
      for (var n = start; n <= end; n += 1) {
        var row = holeScores(course, n);
        if (row[playerId] == null) continue;
        total += row[playerId];
        counted += 1;
      }
      return { strokes: total, counted: counted, holes: end - start + 1, complete: counted === end - start + 1 };
    }

    function unitWinners(summaries) {
      var best = Infinity;
      var ids = [];
      Object.keys(summaries).forEach(function (id) {
        var s = summaries[id];
        if (!s.complete) return;
        if (s.strokes < best) {
          best = s.strokes;
          ids = [id];
        } else if (s.strokes === best) {
          ids.push(id);
        }
      });
      if (ids.length !== 1) return [];
      return ids;
    }

    function computeNassau(course) {
      var players = activePlayers();
      var units = {};
      players.forEach(function (p) {
        units[p.id] = { front: 0, back: 0, overall: 0, total: 0 };
      });
      var front = {};
      var back = {};
      var overall = {};
      players.forEach(function (p) {
        front[p.id] = nineStrokes(course, p.id, 1, 9);
        back[p.id] = nineStrokes(course, p.id, 10, 18);
        overall[p.id] = nineStrokes(course, p.id, 1, 18);
      });
      unitWinners(front).forEach(function (id) {
        units[id].front += 1;
        units[id].total += 1;
      });
      unitWinners(back).forEach(function (id) {
        units[id].back += 1;
        units[id].total += 1;
      });
      unitWinners(overall).forEach(function (id) {
        units[id].overall += 1;
        units[id].total += 1;
      });

      /* Optional per-hole match play W/L/halve vs field low (for display). */
      var match = {};
      players.forEach(function (p) {
        match[p.id] = { w: 0, l: 0, h: 0 };
      });
      for (var n = 1; n <= 18; n += 1) {
        if (!allScored(course, n)) continue;
        var row = holeScores(course, n);
        var best = Infinity;
        players.forEach(function (p) {
          if (row[p.id] < best) best = row[p.id];
        });
        var winners = players.filter(function (p) {
          return row[p.id] === best;
        });
        if (winners.length === players.length) {
          players.forEach(function (p) {
            match[p.id].h += 1;
          });
        } else if (winners.length === 1) {
          players.forEach(function (p) {
            if (p.id === winners[0].id) match[p.id].w += 1;
            else match[p.id].l += 1;
          });
        } else {
          players.forEach(function (p) {
            if (winners.some(function (w) { return w.id === p.id; })) match[p.id].h += 1;
            else match[p.id].l += 1;
          });
        }
      }
      return { units: units, front: front, back: back, overall: overall, match: match };
    }

    function playerName(id) {
      for (var i = 0; i < state.players.length; i += 1) {
        if (state.players[i].id === id) return state.players[i].name;
      }
      return id;
    }

    /* ---- UI ---- */
    function $(id) {
      if (typeof document === "undefined") return null;
      return document.getElementById(id);
    }

    function mount(options) {
      if (options) {
        if (typeof options.getPar === "function") hooks.getPar = options.getPar;
        if (typeof options.getHoleHcp === "function") hooks.getHoleHcp = options.getHoleHcp;
        if (typeof options.setPrimaryScore === "function") hooks.setPrimaryScore = options.setPrimaryScore;
        if (typeof options.getPlayingCourse === "function") hooks.getPlayingCourse = options.getPlayingCourse;
      }
      state = load();
      if (typeof document === "undefined") return;
      els.root = $("game-panel");
      els.format = $("game-format");
      els.count = $("game-player-count");
      els.names = $("game-player-names");
      els.options = $("game-options");
      els.hole = $("game-hole");
      els.standings = $("game-standings");
      els.reset = $("game-reset");
      if (!els.root) return;

      if (els.format) {
        els.format.value = state.format;
        els.format.addEventListener("change", function () {
          state.format = FORMATS.indexOf(els.format.value) >= 0 ? els.format.value : "bestball";
          if (state.format === "bestball") {
            state.playerCount = 4;
            if (els.count) els.count.value = "4";
          }
          ensureBestBallTeams(state.bestBall);
          save();
          render();
        });
      }
      if (els.count) {
        els.count.value = String(state.playerCount);
        els.count.addEventListener("change", function () {
          var next = Math.min(4, Math.max(2, parseInt(els.count.value, 10) || 4));
          if (state.format === "bestball" && next !== 4) {
            next = 4;
            els.count.value = "4";
          }
          state.playerCount = next;
          ensureBestBallTeams(state.bestBall);
          save();
          render();
        });
      }
      if (els.reset) {
        els.reset.addEventListener("click", function () {
          if (!window.confirm("Clear all game scores and Wolf picks for this browser?")) return;
          var keepNames = state.players.map(function (p) {
            return p.name;
          });
          var format = state.format;
          var count = state.format === "bestball" ? 4 : state.playerCount;
          var carry = state.skinsCarry;
          var bb = state.bestBall;
          state = defaultState();
          state.format = format;
          state.playerCount = count;
          state.skinsCarry = carry;
          state.bestBall = bb || defaultBestBall();
          ensureBestBallTeams(state.bestBall);
          keepNames.forEach(function (name, i) {
            state.players[i].name = name;
          });
          save();
          render();
        });
      }
      render();
    }

    function onHoleFocus(course, hole) {
      focus.course = course || null;
      focus.hole = hole || null;
      renderHole();
      renderStandings();
    }

    function onPrimaryScore(course, hole, strokes) {
      if (syncingPrimary) return;
      if (!course || hole == null) return;
      setHoleScore(course, hole, "p0", strokes);
      renderHole();
      renderStandings();
    }

    function render() {
      renderNames();
      renderOptions();
      renderHole();
      renderStandings();
      if (els.root) {
        els.root.dataset.format = state.format;
      }
    }

    function renderNames() {
      if (!els.names) return;
      els.names.replaceChildren();
      activePlayers().forEach(function (p, idx) {
        var label = document.createElement("label");
        label.className = "game-name";
        var span = document.createElement("span");
        span.textContent = "P" + (idx + 1);
        var input = document.createElement("input");
        input.type = "text";
        input.maxLength = 16;
        input.value = p.name;
        input.setAttribute("aria-label", "Player " + (idx + 1) + " nickname");
        input.addEventListener("change", function () {
          var v = input.value.trim().slice(0, 16) || "P" + (idx + 1);
          state.players[idx].name = v;
          input.value = v;
          save();
          renderHole();
          renderStandings();
        });
        label.append(span, input);
        els.names.appendChild(label);
      });
    }

    function renderOptions() {
      if (!els.options) return;
      els.options.replaceChildren();
      if (state.format === "bestball") {
        els.options.appendChild(renderBestBallOptions());
      } else if (state.format === "skins") {
        var label = document.createElement("label");
        label.className = "game-check";
        var cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = state.skinsCarry;
        cb.addEventListener("change", function () {
          state.skinsCarry = cb.checked;
          save();
          renderStandings();
        });
        var text = document.createElement("span");
        text.textContent = "Carryover ties";
        label.append(cb, text);
        els.options.appendChild(label);
      } else if (state.format === "wolf") {
        var note = document.createElement("p");
        note.className = "game-note";
        note.textContent = "Wolf rotates by hole. Pick a partner or go lone wolf before scoring.";
        els.options.appendChild(note);
      } else if (state.format === "nassau") {
        var nassauNote = document.createElement("p");
        nassauNote.className = "game-note";
        nassauNote.textContent = "1 unit each for low front 9, back 9, and overall. Ties push.";
        els.options.appendChild(nassauNote);
      }
    }

    function renderBestBallOptions() {
      ensureBestBallTeams(state.bestBall);
      state.playerCount = 4;
      if (els.count) els.count.value = "4";
      var wrap = document.createElement("div");
      wrap.className = "game-bestball-options";
      var players = state.players.slice(0, 4);

      function teamSelects(teamKey, heading) {
        var block = document.createElement("div");
        block.className = "game-bestball-side";
        var h = document.createElement("div");
        h.className = "game-bestball-side-title";
        h.textContent = heading;
        block.appendChild(h);
        var row = document.createElement("div");
        row.className = "game-bestball-team";
        [0, 1].forEach(function (slotIdx) {
          var label = document.createElement("label");
          label.className = "game-wolf-field";
          var span = document.createElement("span");
          span.textContent = "Player " + (slotIdx + 1);
          var select = document.createElement("select");
          players.forEach(function (p) {
            var opt = document.createElement("option");
            opt.value = p.id;
            opt.textContent = p.name;
            if (state.bestBall[teamKey][slotIdx] === p.id) opt.selected = true;
            select.appendChild(opt);
          });
          select.addEventListener("change", function () {
            setBestBallSlot(teamKey, slotIdx, select.value);
            save();
            render();
          });
          label.append(span, select);
          row.appendChild(label);
        });
        block.appendChild(row);
        return block;
      }

      wrap.appendChild(teamSelects("teamA", "Team A"));
      wrap.appendChild(teamSelects("teamB", "Team B"));

      var netLabel = document.createElement("label");
      netLabel.className = "game-check";
      var netCb = document.createElement("input");
      netCb.type = "checkbox";
      netCb.checked = state.bestBall.useHandicap === true;
      netCb.addEventListener("change", function () {
        state.bestBall.useHandicap = netCb.checked;
        save();
        render();
      });
      var netText = document.createElement("span");
      netText.textContent = "With handicap (net)";
      netLabel.append(netCb, netText);
      wrap.appendChild(netLabel);

      var note = document.createElement("p");
      note.className = "game-note";
      note.textContent =
        "2 vs 2 best ball. Each hole: Team A’s best ball vs Team B’s (gross or net). Lower wins the hole; equal halves. Standings show running BB stroke totals plus match status (e.g. 1 up). Needs all four players.";
      wrap.appendChild(note);

      if (state.bestBall.useHandicap) {
        var hcpNote = document.createElement("p");
        hcpNote.className = "game-note";
        hcpNote.textContent =
          "Net uses Men’s/Women’s hole handicap (stroke index) from the Handicap picker above. Enter each player’s course handicap; strokes fall on the hardest holes first.";
        wrap.appendChild(hcpNote);

        var hcpRow = document.createElement("div");
        hcpRow.className = "game-bestball-hcps";
        bestBallRoster().forEach(function (id) {
          var label = document.createElement("label");
          label.className = "game-name";
          var span = document.createElement("span");
          span.textContent = playerName(id) + " CH";
          var input = document.createElement("input");
          input.type = "number";
          input.inputMode = "numeric";
          input.min = "0";
          input.max = "54";
          input.value = String(playerCourseHcp(id));
          input.setAttribute("aria-label", playerName(id) + " course handicap");
          input.addEventListener("change", function () {
            var n = parseInt(input.value, 10);
            state.bestBall.handicaps[id] = isFinite(n) ? Math.min(54, Math.max(0, n)) : 0;
            input.value = String(state.bestBall.handicaps[id]);
            save();
            renderHole();
            renderStandings();
          });
          label.append(span, input);
          hcpRow.appendChild(label);
        });
        wrap.appendChild(hcpRow);
      }
      return wrap;
    }

    function renderHole() {
      if (!els.hole) return;
      els.hole.replaceChildren();
      if (!focus.course || focus.hole == null) {
        els.hole.hidden = false;
        var wait = document.createElement("p");
        wait.className = "game-note";
        wait.textContent = "Select a hole to enter each player's strokes.";
        els.hole.appendChild(wait);
        return;
      }
      els.hole.hidden = false;
      var course = focus.course;
      var hole = focus.hole;
      var par = hooks.getPar(course, hole);
      var head = document.createElement("div");
      head.className = "game-hole-head";
      var holeHcp = hooks.getHoleHcp(course, hole);
      head.textContent =
        "Hole " +
        hole +
        (par ? " · Par " + par : "") +
        (holeHcp != null ? " · Hcp " + holeHcp : "") +
        " · " +
        FORMAT_LABELS[state.format];
      els.hole.appendChild(head);

      if (state.format === "wolf") {
        els.hole.appendChild(renderWolfControls(course, hole));
      }

      var list = document.createElement("div");
      list.className = "game-score-list";
      var row = holeScores(course, hole);
      var result = document.createElement("p");
      result.className = "game-hole-result";

      function refreshHoleStatus() {
        result.textContent = holeStatusLine(course, hole, par);
        renderStandings();
      }

      scoringPlayers().forEach(function (p) {
        var line = document.createElement("div");
        line.className = "game-score-row";
        var name = document.createElement("span");
        name.className = "game-score-name";
        name.textContent = p.name;
        var minus = document.createElement("button");
        minus.type = "button";
        minus.className = "step-btn";
        minus.textContent = "−";
        minus.setAttribute("aria-label", "Fewer strokes for " + p.name);
        var input = document.createElement("input");
        input.inputMode = "numeric";
        input.className = "game-score-input";
        // Unsaved → this hole's par (never another hole's strokes).
        var shown = displayStrokes(row[p.id], par);
        input.value = shown == null ? "" : String(shown);
        if (row[p.id] == null && shown != null) input.dataset.draft = "par";
        input.setAttribute("aria-label", p.name + " strokes");
        var plus = document.createElement("button");
        plus.type = "button";
        plus.className = "step-btn";
        plus.textContent = "+";
        plus.setAttribute("aria-label", "More strokes for " + p.name);

        function commit(raw) {
          if (raw === "") {
            setHoleScore(course, hole, p.id, null);
            var cleared = displayStrokes(null, par);
            input.value = cleared == null ? "" : String(cleared);
            if (cleared != null) input.dataset.draft = "par";
            else delete input.dataset.draft;
            refreshHoleStatus();
            return;
          }
          var strokes = clampStrokes(raw);
          if (strokes == null) {
            var fallback = displayStrokes(holeScores(course, hole)[p.id], par);
            input.value = fallback == null ? "" : String(fallback);
            return;
          }
          setHoleScore(course, hole, p.id, strokes);
          input.value = String(strokes);
          delete input.dataset.draft;
          refreshHoleStatus();
        }

        input.addEventListener("change", function () {
          commit(input.value.trim());
        });
        // Focus locks a par draft so "all filled" can become a real save without bumping.
        input.addEventListener("focus", function () {
          if (input.dataset.draft !== "par") return;
          if (holeScores(course, hole)[p.id] != null) {
            delete input.dataset.draft;
            return;
          }
          var lock = clampStrokes(input.value);
          if (lock == null) return;
          setHoleScore(course, hole, p.id, lock);
          delete input.dataset.draft;
          refreshHoleStatus();
        });
        minus.addEventListener("click", function () {
          var cur = clampStrokes(input.value);
          if (cur == null) cur = par || 4;
          commit(String(Math.max(1, cur - 1)));
        });
        plus.addEventListener("click", function () {
          var cur = clampStrokes(input.value);
          if (cur == null) cur = par || 4;
          commit(String(Math.min(20, cur + 1)));
        });

        line.append(name, minus, input, plus);
        list.appendChild(line);
      });
      els.hole.appendChild(list);

      result.textContent = holeStatusLine(course, hole, par);
      els.hole.appendChild(result);
    }

    function renderWolfControls(course, hole) {
      var wrap = document.createElement("div");
      wrap.className = "game-wolf-controls";
      var meta = wolfMeta(course, hole);
      var players = activePlayers();

      var wolfLabel = document.createElement("label");
      wolfLabel.className = "game-wolf-field";
      var wolfSpan = document.createElement("span");
      wolfSpan.textContent = "Wolf";
      var wolfSelect = document.createElement("select");
      players.forEach(function (p) {
        var opt = document.createElement("option");
        opt.value = p.id;
        opt.textContent = p.name;
        if (p.id === meta.wolfId) opt.selected = true;
        wolfSelect.appendChild(opt);
      });
      wolfSelect.addEventListener("change", function () {
        setWolfMeta(course, hole, { wolfId: wolfSelect.value, partnerId: null });
        renderHole();
        renderStandings();
      });
      wolfLabel.append(wolfSpan, wolfSelect);

      var loneLabel = document.createElement("label");
      loneLabel.className = "game-check";
      var lone = document.createElement("input");
      lone.type = "checkbox";
      lone.checked = meta.lone;
      lone.addEventListener("change", function () {
        setWolfMeta(course, hole, { lone: lone.checked });
        renderHole();
        renderStandings();
      });
      var loneText = document.createElement("span");
      loneText.textContent = "Lone wolf (2 pts)";
      loneLabel.append(lone, loneText);

      wrap.append(wolfLabel, loneLabel);

      if (!meta.lone) {
        var partnerLabel = document.createElement("label");
        partnerLabel.className = "game-wolf-field";
        var partnerSpan = document.createElement("span");
        partnerSpan.textContent = "Partner";
        var partnerSelect = document.createElement("select");
        var none = document.createElement("option");
        none.value = "";
        none.textContent = "Pick partner";
        partnerSelect.appendChild(none);
        players.forEach(function (p) {
          if (p.id === meta.wolfId) return;
          var opt = document.createElement("option");
          opt.value = p.id;
          opt.textContent = p.name;
          if (p.id === meta.partnerId) opt.selected = true;
          partnerSelect.appendChild(opt);
        });
        partnerSelect.addEventListener("change", function () {
          setWolfMeta(course, hole, {
            partnerId: partnerSelect.value || null,
            lone: false,
          });
          renderHole();
          renderStandings();
        });
        partnerLabel.append(partnerSpan, partnerSelect);
        wrap.appendChild(partnerLabel);
      }
      return wrap;
    }

    function holeOutcomeLine(course, hole) {
      if (state.format === "bestball") {
        var bb = computeBestBall(course);
        var entry = bb.history.find(function (h) {
          return h.hole === hole;
        });
        if (!entry || entry.status !== "ok") return "";
        var kind = entry.useNet ? "net" : "gross";
        var scoreline = entry.bestA + " vs " + entry.bestB + " (" + kind + ")";
        if (entry.winner === "A") return "Team A wins hole · " + scoreline + ".";
        if (entry.winner === "B") return "Team B wins hole · " + scoreline + ".";
        return "Halved · " + scoreline + ".";
      }
      if (state.format === "skins") {
        var skins = computeSkins(course);
        var skinsEntry = skins.history.find(function (h) {
          return h.hole === hole;
        });
        if (!skinsEntry) return "";
        if (skinsEntry.status === "won") {
          return skinsEntry.winnerName + " wins " + skinsEntry.pot + (skinsEntry.pot === 1 ? " skin" : " skins") + ".";
        }
        return "Tie — " + skinsEntry.pot + (skinsEntry.pot === 1 ? " skin" : " skins") + (state.skinsCarry ? " carry." : " push.");
      }
      if (state.format === "wolf") {
        var wolf = computeWolf(course);
        var w = wolf.history.find(function (h) {
          return h.hole === hole;
        });
        if (!w) return "";
        if (w.status === "wolf") return "Wolf team +" + w.stake + " (best " + w.wolfScore + " vs " + w.fieldScore + ").";
        if (w.status === "field") return "Field +" + w.stake + " (best " + w.fieldScore + " vs " + w.wolfScore + ").";
        return "Halved (" + w.wolfScore + " vs " + w.fieldScore + ").";
      }
      if (state.format === "nassau") {
        var row = holeScores(course, hole);
        var players = activePlayers();
        var best = Infinity;
        players.forEach(function (p) {
          if (row[p.id] < best) best = row[p.id];
        });
        var winners = players.filter(function (p) {
          return row[p.id] === best;
        });
        if (winners.length === 1) return winners[0].name + " wins the hole (match play).";
        if (winners.length === players.length) return "All square — hole halved.";
        return "Hole halved among " + winners.map(function (w) { return w.name; }).join(", ") + ".";
      }
      return "";
    }

    /**
     * Status under the steppers. "Waiting…" only when a stepper has no value.
     * Unsaved holes show par in steppers; scores persist on +/− / edit (auto-save).
     */
    function holeStatusLine(course, hole, par) {
      var players = scoringPlayers();
      var row = holeScores(course, hole);
      var emptyStepper = false;
      for (var i = 0; i < players.length; i += 1) {
        if (displayStrokes(row[players[i].id], par) == null) emptyStepper = true;
      }
      if (emptyStepper) return "Waiting for all player scores.";
      if (!allScored(course, hole)) {
        var missing = missingSavedCount(course, hole);
        return (
          "Tap +/− on each player to save hole " +
          hole +
          " (" +
          missing +
          " left)."
        );
      }
      return holeOutcomeLine(course, hole);
    }

    /** @deprecated use holeStatusLine — kept for callers/tests */
    function holeResultLine(course, hole) {
      var par = hooks.getPar(course, hole);
      return holeStatusLine(course, hole, par);
    }

    function renderStandings() {
      if (!els.standings) return;
      els.standings.replaceChildren();
      els.standings.hidden = false;
      var course = focus.course || hooks.getPlayingCourse() || "katke";
      var title = document.createElement("div");
      title.className = "game-standings-title";
      title.textContent = FORMAT_LABELS[state.format] + " standings";
      els.standings.appendChild(title);

      if (state.format === "bestball") {
        var bb = computeBestBall(course);
        var aNames = bb.teamA.map(playerName).join(" + ");
        var bNames = bb.teamB.map(playerName).join(" + ");
        var mode = bb.useNet ? "net" : "gross";
        els.standings.appendChild(
          standingRow(
            "Team A BB (" + mode + ") · " + aNames,
            bb.counted ? String(bb.totalA) : "—"
          )
        );
        els.standings.appendChild(
          standingRow(
            "Team B BB (" + mode + ") · " + bNames,
            bb.counted ? String(bb.totalB) : "—"
          )
        );
        els.standings.appendChild(
          standingRow(
            "Match",
            bb.counted ? bb.status + " · through " + bb.counted : "—"
          )
        );
        els.standings.appendChild(
          standingRow("Holes (A–B–H)", bb.counted ? bb.record : "—")
        );
        var bbNote = document.createElement("p");
        bbNote.className = "game-note";
        bbNote.textContent = bb.useNet
          ? "BB totals = sum of each hole’s best-ball net. Match = hole wins/halves (course handicap × hole stroke index)."
          : "BB totals = sum of each hole’s best-ball gross. Match = hole wins/halves.";
        els.standings.appendChild(bbNote);
      } else if (state.format === "skins") {
        var skins = computeSkins(course);
        var table = document.createElement("div");
        table.className = "game-standings-grid";
        activePlayers()
          .slice()
          .sort(function (a, b) {
            return skins.skins[b.id] - skins.skins[a.id];
          })
          .forEach(function (p) {
            table.appendChild(standingRow(p.name, String(skins.skins[p.id]) + " skins"));
          });
        els.standings.appendChild(table);
        var pot = document.createElement("p");
        pot.className = "game-note";
        pot.textContent =
          skins.carry > 0
            ? "Carry pot: " + skins.carry + (skins.carry === 1 ? " skin" : " skins") + " on the next scored hole."
            : "No carry — next hole is worth 1 skin.";
        els.standings.appendChild(pot);
      } else if (state.format === "wolf") {
        var wolf = computeWolf(course);
        var wolfGrid = document.createElement("div");
        wolfGrid.className = "game-standings-grid";
        activePlayers()
          .slice()
          .sort(function (a, b) {
            return wolf.points[b.id] - wolf.points[a.id];
          })
          .forEach(function (p) {
            wolfGrid.appendChild(standingRow(p.name, String(wolf.points[p.id]) + " pts"));
          });
        els.standings.appendChild(wolfGrid);
      } else if (state.format === "nassau") {
        var nassau = computeNassau(course);
        var nGrid = document.createElement("div");
        nGrid.className = "game-standings-grid";
        activePlayers()
          .slice()
          .sort(function (a, b) {
            return nassau.units[b.id].total - nassau.units[a.id].total;
          })
          .forEach(function (p) {
            var u = nassau.units[p.id];
            var m = nassau.match[p.id];
            nGrid.appendChild(
              standingRow(
                p.name,
                u.total + " u · F" + u.front + "/B" + u.back + "/18 " + u.overall + " · " + m.w + "-" + m.l + "-" + m.h
              )
            );
          });
        els.standings.appendChild(nGrid);
        var legend = document.createElement("p");
        legend.className = "game-note";
        legend.textContent = "Units = front / back / 18. Match line is hole W-L-H.";
        els.standings.appendChild(legend);
      }
    }

    function standingRow(name, value) {
      var row = document.createElement("div");
      row.className = "game-standing-row";
      var n = document.createElement("span");
      n.textContent = name;
      var v = document.createElement("strong");
      v.textContent = value;
      row.append(n, v);
      return row;
    }

    return {
      mount: mount,
      onHoleFocus: onHoleFocus,
      onPrimaryScore: onPrimaryScore,
      computeSkins: computeSkins,
      computeWolf: computeWolf,
      computeNassau: computeNassau,
      computeBestBall: computeBestBall,
      strokesOnHole: strokesOnHole,
      displayStrokes: displayStrokes,
      holeStatusLine: holeStatusLine,
      holeOutcomeLine: holeOutcomeLine,
      _test: {
        load: load,
        defaultState: defaultState,
        STORAGE_KEY: STORAGE_KEY,
        allScored: allScored,
        holeScores: holeScores,
        missingSavedCount: missingSavedCount,
        ensureBestBallTeams: ensureBestBallTeams,
        setBestBallSlot: setBestBallSlot,
        scoringPlayers: scoringPlayers,
        bestBallRoster: bestBallRoster,
        matchStatusLabel: matchStatusLabel,
      },
    };
  }
);
