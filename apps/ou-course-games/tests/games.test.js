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

test("best ball: gross lower of two; team auto when 2 players", () => {
  const payload = OUGames._test.defaultState();
  payload.format = "bestball";
  payload.playerCount = 2;
  payload.players = [
    { id: "p0", name: "Steve" },
    { id: "p1", name: "Joe" },
    { id: "p2", name: "Jack" },
    { id: "p3", name: "Fred" },
  ];
  payload.bestBall = {
    team: ["p0", "p1"],
    useHandicap: false,
    handicaps: { p0: 0, p1: 0, p2: 0, p3: 0 },
  };
  payload.scores.katke = {
    1: { p0: 5, p1: 4 },
    2: { p0: 4, p1: 5 },
  };
  seed(payload);
  OUGames.mount({
    getPar: () => 4,
    getHoleHcp: () => 10,
  });
  const bb = OUGames.computeBestBall("katke");
  assert.deepEqual(bb.team, ["p0", "p1"]);
  assert.equal(bb.history[0].best, 4);
  assert.equal(bb.history[1].best, 4);
  assert.equal(bb.total, 8);
  assert.equal(bb.toPar, 0);
});

test("best ball: net uses course handicap × hole stroke index", () => {
  const payload = OUGames._test.defaultState();
  payload.format = "bestball";
  payload.playerCount = 4;
  payload.bestBall = {
    team: ["p0", "p2"],
    useHandicap: true,
    handicaps: { p0: 18, p1: 0, p2: 0, p3: 0 },
  };
  payload.scores.katke = {
    1: { p0: 5, p2: 5 },
  };
  seed(payload);
  OUGames.mount({
    getPar: () => 5,
    getHoleHcp: () => 1,
  });
  const bb = OUGames.computeBestBall("katke");
  // p0 CH18 gets 1 stroke on every hole → net 4; p2 net 5 → best 4
  assert.equal(bb.history[0].best, 4);
  assert.equal(bb.history[0].useNet, true);
  assert.equal(bb.history[0].balls[0].recv, 1);
  assert.equal(bb.history[0].balls[1].recv, 0);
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
