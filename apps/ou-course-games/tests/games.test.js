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
