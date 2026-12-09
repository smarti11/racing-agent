import { getCourse } from "./copper-hills-courses.js";

export function strokesReceived(handicap, holeHcpIndex) {
  const hcp = Math.round(Number(handicap) || 0);
  if (hcp === 0) return 0;
  if (hcp > 0) {
    const base = Math.floor(hcp / 18);
    const rem = hcp % 18;
    return base + (holeHcpIndex <= rem ? 1 : 0);
  }
  const abs = Math.abs(hcp);
  const base = Math.floor(abs / 18);
  const rem = abs % 18;
  const hardestReverse = 19 - holeHcpIndex; // 18 is easiest -> receives +1 first
  const val = base + (hardestReverse <= rem ? 1 : 0);
  return val === 0 ? 0 : -val;
}

export function stablefordPoints(netStrokes, par) {
  if (netStrokes == null) return 0;
  const diff = netStrokes - par;
  if (diff <= -3) return 5;
  if (diff === -2) return 4;
  if (diff === -1) return 3;
  if (diff === 0) return 2;
  if (diff === 1) return 1;
  return 0;
}

export function formatToPar(val) {
  if (val == null) return "—";
  if (val === 0) return "E";
  return val > 0 ? `+${val}` : String(val);
}

function sumRange(holeMap, holes, field, start, end) {
  let sum = 0;
  let count = 0;
  for (let h = start; h <= end; h++) {
    const entry = holeMap[h];
    if (entry && entry[field] != null) {
      sum += entry[field];
      count++;
    }
  }
  return count > 0 ? sum : null;
}

function tiebreakMetrics(holeMap, holes, isPoints) {
  const field = isPoints ? "points" : "relToPar";
  return {
    back9: sumRange(holeMap, holes, field, 10, 18),
    last6: sumRange(holeMap, holes, field, 13, 18),
    last3: sumRange(holeMap, holes, field, 16, 18),
    hole18: holeMap[18] ? holeMap[18][field] : null
  };
}

function compareMetric(a, b, higherIsBetter) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return higherIsBetter ? b - a : a - b;
}

export function computeLeaderboard({ event, groups, scores }) {
  const course = getCourse(event.courseId);
  const holesByNum = Object.fromEntries(course.holes.map((h) => [h.hole, h]));
  const format = event.format || "scramble";

  // Index scores: key = `${groupId}:${playerId}:${hole}` -> strokes
  const scoreMap = new Map();
  for (const s of scores) {
    if (s.strokes == null) continue;
    scoreMap.set(`${s.groupId}:${s.playerId || "team"}:${s.hole}`, Number(s.strokes));
  }

  const rows = [];

  if (format === "scramble") {
    for (const g of groups) {
      const holeMap = {};
      let thru = 0;
      let gross = 0;
      let parPlayed = 0;
      for (let h = 1; h <= 18; h++) {
        const st = scoreMap.get(`${g.id}:team:${h}`);
        const holeInfo = holesByNum[h];
        if (st != null && holeInfo) {
          thru++;
          gross += st;
          parPlayed += holeInfo.par;
          holeMap[h] = {
            gross: st,
            net: st,
            par: holeInfo.par,
            relToPar: st - holeInfo.par,
            points: stablefordPoints(st, holeInfo.par)
          };
        }
      }
      const toPar = thru > 0 ? gross - parPlayed : null;
      const tb = tiebreakMetrics(holeMap, course.holes, false);
      rows.push({
        id: g.id,
        groupId: g.id,
        name: g.name,
        subtitle: (g.players || []).map((p) => p.name).join(" · "),
        flight: g.flight || "Open",
        cart: g.cart || "",
        startHole: g.startHole || 1,
        thru,
        gross: thru > 0 ? gross : null,
        net: thru > 0 ? gross : null,
        toPar,
        toParDisplay: formatToPar(toPar),
        points: null,
        holeScores: holeMap,
        tiebreak: tb
      });
    }
  } else if (format === "bestball" || format === "bestball_net") {
    const useNet = format === "bestball_net";
    for (const g of groups) {
      const players = g.players || [];
      const holeMap = {};
      let thru = 0;
      let totalGross = 0;
      let totalNet = 0;
      let parPlayed = 0;
      for (let h = 1; h <= 18; h++) {
        const holeInfo = holesByNum[h];
        if (!holeInfo) continue;
        let bestVal = null;
        let bestGross = null;
        let bestNet = null;
        let bestPlayer = null;
        for (const p of players) {
          const st = scoreMap.get(`${g.id}:${p.id}:${h}`);
          if (st == null) continue;
          const recv = useNet ? strokesReceived(p.hcp, holeInfo.hcpMen) : 0;
          const net = st - recv;
          const val = useNet ? net : st;
          if (bestVal == null || val < bestVal) {
            bestVal = val;
            bestGross = st;
            bestNet = net;
            bestPlayer = p.name;
          }
        }
        if (bestVal != null) {
          thru++;
          totalGross += bestGross;
          totalNet += bestNet;
          parPlayed += holeInfo.par;
          holeMap[h] = {
            gross: bestGross,
            net: bestNet,
            par: holeInfo.par,
            relToPar: (useNet ? bestNet : bestGross) - holeInfo.par,
            bestPlayer
          };
        }
      }
      const primaryTotal = useNet ? totalNet : totalGross;
      const toPar = thru > 0 ? primaryTotal - parPlayed : null;
      const tb = tiebreakMetrics(holeMap, course.holes, false);
      rows.push({
        id: g.id,
        groupId: g.id,
        name: g.name,
        subtitle: players.map((p) => p.name).join(" · "),
        flight: g.flight || "Open",
        cart: g.cart || "",
        startHole: g.startHole || 1,
        thru,
        gross: thru > 0 ? totalGross : null,
        net: thru > 0 ? totalNet : null,
        toPar,
        toParDisplay: formatToPar(toPar),
        points: null,
        holeScores: holeMap,
        tiebreak: tb
      });
    }
  } else {
    // Individual stroke play or Stableford
    const isStableford = format === "stableford";
    for (const g of groups) {
      for (const p of g.players || []) {
        const holeMap = {};
        let thru = 0;
        let totalGross = 0;
        let totalNet = 0;
        let totalPoints = 0;
        let parPlayed = 0;
        for (let h = 1; h <= 18; h++) {
          const holeInfo = holesByNum[h];
          const st = scoreMap.get(`${g.id}:${p.id}:${h}`);
          if (st != null && holeInfo) {
            const recv = strokesReceived(p.hcp, holeInfo.hcpMen);
            const net = st - recv;
            const pts = stablefordPoints(net, holeInfo.par);
            thru++;
            totalGross += st;
            totalNet += net;
            totalPoints += pts;
            parPlayed += holeInfo.par;
            holeMap[h] = {
              gross: st,
              net,
              par: holeInfo.par,
              relToPar: net - holeInfo.par,
              points: pts
            };
          }
        }
        const toPar = thru > 0 ? totalNet - parPlayed : null;
        const tb = tiebreakMetrics(holeMap, course.holes, isStableford);
        rows.push({
          id: `${g.id}:${p.id}`,
          groupId: g.id,
          playerId: p.id,
          name: p.name,
          subtitle: `${g.name}${p.hcp ? ` · HCP ${p.hcp}` : ""}`,
          flight: g.flight || "Open",
          cart: g.cart || "",
          startHole: g.startHole || 1,
          thru,
          gross: thru > 0 ? totalGross : null,
          net: thru > 0 ? totalNet : null,
          toPar,
          toParDisplay: isStableford ? (thru > 0 ? `${totalPoints} pts` : "—") : formatToPar(toPar),
          points: isStableford ? (thru > 0 ? totalPoints : null) : null,
          holeScores: holeMap,
          tiebreak: tb
        });
      }
    }
  }

  const isPoints = format === "stableford";
  rows.sort((a, b) => {
    if (a.thru === 0 && b.thru === 0) return a.name.localeCompare(b.name);
    if (a.thru === 0) return 1;
    if (b.thru === 0) return -1;
    const primary = isPoints
      ? compareMetric(a.points, b.points, true)
      : compareMetric(a.toPar, b.toPar, false);
    if (primary !== 0) return primary;
    // USGA scorecard playoff: Back 9, Last 6, Last 3, Hole 18
    for (const k of ["back9", "last6", "last3", "hole18"]) {
      const c = compareMetric(a.tiebreak[k], b.tiebreak[k], isPoints);
      if (c !== 0) return c;
    }
    return b.thru - a.thru || a.name.localeCompare(b.name);
  });

  // Assign golf rank labels (1, T2, T2, 4...)
  let prevPrimary = null;
  let prevRank = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.thru === 0) {
      r.rank = null;
      r.rankDisplay = "—";
      continue;
    }
    const primaryVal = isPoints ? r.points : r.toPar;
    if (prevPrimary !== null && primaryVal === prevPrimary) {
      r.rank = prevRank;
    } else {
      r.rank = i + 1;
      prevRank = r.rank;
      prevPrimary = primaryVal;
    }
  }
  const rankCounts = {};
  for (const r of rows) {
    if (r.rank != null) rankCounts[r.rank] = (rankCounts[r.rank] || 0) + 1;
  }
  for (const r of rows) {
    if (r.rank != null) {
      r.rankDisplay = rankCounts[r.rank] > 1 ? `T${r.rank}` : String(r.rank);
    }
  }

  return rows;
}

function csvEscape(v) {
  const s = v == null ? "" : String(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildResultsCsv({ event, leaderboard }) {
  const holeCols = Array.from({ length: 18 }, (_, i) => `H${i + 1}`);
  const header = [
    "Rank",
    "Name",
    "Flight",
    "StartHole",
    "Thru",
    "Score",
    "Gross",
    "Net",
    ...holeCols
  ];
  const lines = [header.map(csvEscape).join(",")];
  for (const r of leaderboard) {
    const holeVals = [];
    for (let h = 1; h <= 18; h++) {
      const hs = r.holeScores[h];
      holeVals.push(hs ? hs.gross : "");
    }
    lines.push(
      [
        r.rankDisplay,
        r.name,
        r.flight,
        r.startHole,
        r.thru,
        r.toParDisplay,
        r.gross ?? "",
        r.net ?? "",
        ...holeVals
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  return lines.join("\r\n") + "\r\n";
}
