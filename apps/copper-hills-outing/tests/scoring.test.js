import test from "node:test";
import assert from "node:assert/strict";
import { computeLeaderboard, strokesReceived, stablefordPoints, buildResultsCsv } from "../src/scoring.js";

test("strokesReceived allocates WHS strokes by hole handicap index", () => {
  assert.equal(strokesReceived(0, 1), 0);
  assert.equal(strokesReceived(10, 10), 1);
  assert.equal(strokesReceived(10, 11), 0);
  assert.equal(strokesReceived(20, 2), 2);
  assert.equal(strokesReceived(20, 3), 1);
  assert.equal(strokesReceived(-2, 18), -1);
  assert.equal(strokesReceived(-2, 17), -1);
  assert.equal(strokesReceived(-2, 16), 0);
});

test("stablefordPoints awards modified Stableford points", () => {
  assert.equal(stablefordPoints(2, 5), 5);
  assert.equal(stablefordPoints(3, 5), 4);
  assert.equal(stablefordPoints(3, 4), 3);
  assert.equal(stablefordPoints(4, 4), 2);
  assert.equal(stablefordPoints(5, 4), 1);
  assert.equal(stablefordPoints(6, 4), 0);
});

test("scramble ranks teams and resolves ties via USGA back-9 playoff", () => {
  const event = { courseId: "hillmarsh", format: "scramble" };
  const groups = [
    { id: "g1", name: "Team Front", flight: "Gold", startHole: 1, players: [{ id: "p1", name: "A", hcp: 0 }] },
    { id: "g2", name: "Team Back", flight: "Gold", startHole: 1, players: [{ id: "p2", name: "B", hcp: 0 }] }
  ];
  // Copper Hills H1 par 5, H18 par 4. Both finish -1 overall, but g2 makes birdie on H18 (back 9 = -1) while g1 made birdie on H1 (back 9 = E)
  const scores = [
    { groupId: "g1", playerId: "team", hole: 1, strokes: 3 },
    { groupId: "g1", playerId: "team", hole: 18, strokes: 5 },
    { groupId: "g2", playerId: "team", hole: 1, strokes: 4 },
    { groupId: "g2", playerId: "team", hole: 18, strokes: 4 }
  ];
  const board = computeLeaderboard({ event, groups, scores });
  assert.equal(board[0].name, "Team Back");
  assert.equal(board[1].name, "Team Front");
  assert.equal(board[0].rankDisplay, "T1");
  assert.equal(board[1].rankDisplay, "T1");
  assert.equal(board[0].toPar, -1);
});

test("bestball_net picks lowest net ball per hole using Copper Hills hole handicaps", () => {
  const event = { courseId: "hillmarsh", format: "bestball_net" };
  const groups = [
    {
      id: "g1",
      name: "Pair 1",
      flight: "A",
      startHole: 1,
      players: [
        { id: "p1", name: "Scratch", hcp: 0 },
        { id: "p2", name: "Eighteen", hcp: 18 }
      ]
    }
  ];
  // Copper Hills Hole 1 is Par 5. Scratch shoots 5 (net 5). Eighteen shoots 5 (net 4, receives 1 stroke).
  const scores = [
    { groupId: "g1", playerId: "p1", hole: 1, strokes: 5 },
    { groupId: "g1", playerId: "p2", hole: 1, strokes: 5 }
  ];
  const board = computeLeaderboard({ event, groups, scores });
  assert.equal(board[0].net, 4);
  assert.equal(board[0].toPar, -1);
  assert.equal(board[0].holeScores[1].bestPlayer, "Eighteen");
});

test("stableford ranks individuals by highest points", () => {
  const event = { courseId: "hillmarsh", format: "stableford" };
  const groups = [
    {
      id: "g1",
      name: "Group 1",
      flight: "Open",
      startHole: 1,
      players: [
        { id: "p1", name: "Birdie Ben", hcp: 0 },
        { id: "p2", name: "Bogey Bob", hcp: 0 }
      ]
    }
  ];
  // Copper Hills H1 par 5
  const scores = [
    { groupId: "g1", playerId: "p1", hole: 1, strokes: 4 }, // Birdie = 3 pts
    { groupId: "g1", playerId: "p2", hole: 1, strokes: 6 }  // Bogey = 1 pt
  ];
  const board = computeLeaderboard({ event, groups, scores });
  assert.equal(board[0].name, "Birdie Ben");
  assert.equal(board[0].points, 3);
  assert.equal(board[1].points, 1);

  const csv = buildResultsCsv({ event, leaderboard: board });
  assert.match(csv, /Rank,Name,Flight/);
  assert.match(csv, /1,Birdie Ben,Open,1,1,3 pts,4,4,4/);
});
