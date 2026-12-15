import test from "node:test";
import assert from "node:assert/strict";
import "../games.js";

const OUGames = globalThis.OUGames;

function seed(payload) {
  globalThis.localStorage = {
    store: {},
    getItem(k) {
      return Object.prototype.hasOwnProperty.call(this.store, k) ? this.store[k] : null;
    },
    setItem(k, v) {
      this.store[k] = String(v);
    },
    removeItem(k) {
      delete this.store[k];
    },
  };
  localStorage.setItem(OUGames._test.STORAGE_KEY, JSON.stringify(payload));
  OUGames.mount({});
}

test("OUGames exports compute helpers", () => {
  assert.equal(typeof OUGames, "object");
  assert.equal(typeof OUGames.computeSkins, "function");
  assert.equal(typeof OUGames.computeWolf, "function");
  assert.equal(typeof OUGames.computeNassau, "function");
  assert.equal(typeof OUGames.computeBestBall, "function");
  assert.equal(typeof OUGames.strokesOnHole, "function");
});

test("strokesOnHole allocates by stroke index", () => {
  assert.equal(OUGames.strokesOnHole(12, 1), 1);
  assert.equal(OUGames.strokesOnHole(12, 12), 1);
  assert.equal(OUGames.strokesOnHole(12, 13), 0);
  assert.equal(OUGames.strokesOnHole(20, 1), 2);
  assert.equal(OUGames.strokesOnHole(20, 3), 1);
  assert.equal(OUGames.strokesOnHole(0, 1), 0);
});

test("best ball 2v2: lower team ball wins hole; equal halves", () => {
  const payload = OUGames._test.defaultState();
  payload.format = "bestball";
  payload.playerCount = 4;
  payload.players = [
    { id: "p0", name: "Steve" },
    { id: "p1", name: "Joe" },
    { id: "p2", name: "Jack" },
    { id: "p3", name: "Fred" },
  ];
  payload.bestBall = {
    teamA: ["p0", "p1"],
    teamB: ["p2", "p3"],
    useHandicap: false,
    handicaps: { p0: 0, p1: 0, p2: 0, p3: 0 },
  };
  payload.scores.katke = {
    // A best 4, B best 5 → A
    1: { p0: 5, p1: 4, p2: 5, p3: 6 },
    // A best 5, B best 4 → B
    2: { p0: 5, p1: 6, p2: 4, p3: 5 },
    // both best 4 → halve
    3: { p0: 4, p1: 5, p2: 4, p3: 6 },
  };
  seed(payload);
  OUGames.mount({
    getPar: () => 4,
    getHoleHcp: () => 10,
  });
  const bb = OUGames.computeBestBall("katke");
  assert.deepEqual(bb.teamA, ["p0", "p1"]);
  assert.deepEqual(bb.teamB, ["p2", "p3"]);
  assert.equal(bb.history[0].winner, "A");
  assert.equal(bb.history[0].bestA, 4);
  assert.equal(bb.history[0].bestB, 5);
  assert.equal(bb.history[1].winner, "B");
  assert.equal(bb.history[2].winner, "halve");
  assert.equal(bb.aWins, 1);
  assert.equal(bb.bWins, 1);
  assert.equal(bb.halves, 1);
  assert.equal(bb.status, "All square");
  assert.equal(bb.record, "1–1–1");
  // Running BB stroke totals: 4+5+4 = 13 vs 5+4+4 = 13
  assert.equal(bb.totalA, 13);
  assert.equal(bb.totalB, 13);
});

test("best ball 2v2: net uses course handicap × hole stroke index", () => {
  const payload = OUGames._test.defaultState();
  payload.format = "bestball";
  payload.playerCount = 4;
  payload.bestBall = {
    teamA: ["p0", "p1"],
    teamB: ["p2", "p3"],
    useHandicap: true,
    handicaps: { p0: 18, p1: 0, p2: 0, p3: 0 },
  };
  payload.scores.katke = {
    // All gross 5; p0 gets 1 stroke → A best net 4, B best 5 → A wins
    1: { p0: 5, p1: 5, p2: 5, p3: 5 },
  };
  seed(payload);
  OUGames.mount({
    getPar: () => 5,
    getHoleHcp: () => 1,
  });
  const bb = OUGames.computeBestBall("katke");
  assert.equal(bb.history[0].useNet, true);
  assert.equal(bb.history[0].bestA, 4);
  assert.equal(bb.history[0].bestB, 5);
  assert.equal(bb.history[0].winner, "A");
  assert.equal(bb.history[0].ballsA[0].recv, 1);
  assert.equal(bb.status, "Team A 1 up");
  assert.equal(bb.totalA, 4);
  assert.equal(bb.totalB, 5);
});

test("best ball: running BB stroke totals accumulate across holes", () => {
  const payload = OUGames._test.defaultState();
  payload.format = "bestball";
  payload.playerCount = 4;
  payload.bestBall = {
    teamA: ["p0", "p1"],
    teamB: ["p2", "p3"],
    useHandicap: false,
    handicaps: { p0: 0, p1: 0, p2: 0, p3: 0 },
  };
  payload.scores.katke = {
    1: { p0: 4, p1: 5, p2: 5, p3: 6 }, // A4 B5
    2: { p0: 3, p1: 4, p2: 4, p3: 4 }, // A3 B4
  };
  seed(payload);
  OUGames.mount({ getPar: () => 4, getHoleHcp: () => 1 });
  const bb = OUGames.computeBestBall("katke");
  assert.equal(bb.totalA, 7);
  assert.equal(bb.totalB, 9);
  assert.equal(bb.status, "Team A 2 up");
});

test("best ball: setBestBallSlot swaps to keep four unique", () => {
  const payload = OUGames._test.defaultState();
  payload.format = "bestball";
  payload.bestBall = {
    teamA: ["p0", "p1"],
    teamB: ["p2", "p3"],
    useHandicap: false,
    handicaps: { p0: 0, p1: 0, p2: 0, p3: 0 },
  };
  seed(payload);
  OUGames._test.setBestBallSlot("teamA", 0, "p2");
  const bb = OUGames._test.defaultState().bestBall;
  // state updated via setBestBallSlot on live module state
  const roster = OUGames._test.bestBallRoster();
  assert.equal(new Set(roster).size, 4);
  assert.ok(roster.indexOf("p2") >= 0);
});

test("skins: unique low wins; tie carries", () => {
  const payload = OUGames._test.defaultState();
  payload.format = "skins";
  payload.skinsCarry = true;
  payload.scores.katke = {
    1: { p0: 4, p1: 5, p2: 5, p3: 6 },
    2: { p0: 4, p1: 4, p2: 5, p3: 5 },
    3: { p0: 5, p1: 4, p2: 5, p3: 5 },
  };
  seed(payload);
  const skins = OUGames.computeSkins("katke");
  assert.equal(skins.skins.p0, 1);
  assert.equal(skins.history[1].status, "tie");
  assert.equal(skins.history[1].pot, 1);
  assert.equal(skins.skins.p1, 2);
  assert.equal(skins.carry, 0);
});

test("wolf: lone wolf double points", () => {
  const payload = OUGames._test.defaultState();
  payload.format = "wolf";
  payload.scores.katke = {
    1: { p0: 3, p1: 5, p2: 5, p3: 5 },
  };
  payload.wolf.katke = { 1: { wolfId: "p0", partnerId: null, lone: true } };
  seed(payload);
  const wolf = OUGames.computeWolf("katke");
  assert.equal(wolf.points.p0, 2);
  assert.equal(wolf.history[0].status, "wolf");
});

test("nassau: front unit to low unique nine", () => {
  const payload = OUGames._test.defaultState();
  payload.format = "nassau";
  payload.playerCount = 2;
  const front = {};
  for (let n = 1; n <= 9; n += 1) {
    front[n] = { p0: 4, p1: 5 };
  }
  payload.scores.katke = front;
  seed(payload);
  const nassau = OUGames.computeNassau("katke");
  assert.equal(nassau.units.p0.front, 1);
  assert.equal(nassau.units.p1.front, 0);
  assert.equal(nassau.units.p0.back, 0);
});

test("displayStrokes: unsaved hole defaults to par, not another hole", () => {
  assert.equal(OUGames.displayStrokes(null, 5), 5);
  assert.equal(OUGames.displayStrokes(undefined, 4), 4);
  assert.equal(OUGames.displayStrokes(6, 5), 6);
  assert.equal(OUGames.displayStrokes(null, null), null);
});

test("holeStatusLine: waiting only when a stepper would be empty", () => {
  const payload = OUGames._test.defaultState();
  payload.format = "nassau";
  payload.scores.katke = {
    18: { p0: 5, p1: 5, p2: 5, p3: 4 },
  };
  seed(payload);
  OUGames.mount({
    getPar: (course, hole) => (hole === 1 ? 5 : hole === 18 ? 4 : 4),
  });

  // Hole 1 has no saved scores — steppers show par, so not "Waiting…".
  const open = OUGames.holeStatusLine("katke", 1, 5);
  assert.match(open, /Tap \+\/− on each player to save hole 1/);
  assert.doesNotMatch(open, /Waiting/);

  // No par and no saved → waiting.
  const waiting = OUGames.holeStatusLine("katke", 2, null);
  assert.equal(waiting, "Waiting for all player scores.");

  // All saved on 18 → outcome, not waiting.
  const done = OUGames.holeStatusLine("katke", 18, 4);
  assert.doesNotMatch(done, /Waiting/);
  assert.match(done, /Fred|wins the hole|halved|All square|p3/i);
});

test("holeStatusLine: all four saved refreshes to outcome (not waiting)", () => {
  const payload = OUGames._test.defaultState();
  payload.format = "nassau";
  payload.players = [
    { id: "p0", name: "Steve" },
    { id: "p1", name: "Joe" },
    { id: "p2", name: "Jack" },
    { id: "p3", name: "Fred" },
  ];
  payload.scores.katke = {
    1: { p0: 5, p1: 5, p2: 5, p3: 4 },
  };
  seed(payload);
  const line = OUGames.holeStatusLine("katke", 1, 5);
  assert.equal(line, "Fred wins the hole (match play).");
});
