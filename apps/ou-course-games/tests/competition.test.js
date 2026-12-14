import test from "node:test";
import assert from "node:assert/strict";
import { COMPETITION_ENABLED } from "../competition-config.js";
import "../competition.js";

const OUCompetition = globalThis.OUCompetition;

test("OU Course Games default: Competition kill switch is off", () => {
  assert.equal(COMPETITION_ENABLED, false);
  assert.equal(globalThis.OU_COMPETITION_ENABLED, false);
});

test("competition client exports API on globalThis", () => {
  assert.equal(typeof OUCompetition, "object");
  assert.equal(typeof OUCompetition.todayEastern, "function");
  assert.equal(typeof OUCompetition.leave, "function");
  assert.equal(OUCompetition.isEnabled(), false);
});

test("todayEastern returns YYYY-MM-DD", () => {
  const day = OUCompetition.todayEastern();
  assert.match(day, /^\d{4}-\d{2}-\d{2}$/);
});

test("scoresPayload skips empty holes", () => {
  const payload = OUCompetition.scoresPayload({ 1: 4, 3: 5, 18: 3 });
  assert.deepEqual(payload, [
    { hole: 1, strokes: 4 },
    { hole: 3, strokes: 5 },
    { hole: 18, strokes: 3 },
  ]);
});

test("renderStandingsHtml is tee-flight first with Gross Unofficial", () => {
  const html = OUCompetition.renderStandingsHtml(
    {
      day: "2026-12-04",
      label: "Gross · Unofficial",
      flightLabel: "White tees",
      teeFilter: "white",
      mixedTees: false,
      playerCount: 2,
      standings: [
        {
          rank: 1,
          deviceToken: "a",
          nickname: "Ace",
          tee: "white",
          teeLabel: "White",
          division: "open",
          divisionLabel: "Open",
          layout: "katke",
          layoutLabel: "Katke-Cousins",
          thru: 9,
          gross: 36,
        },
        {
          rank: 2,
          deviceToken: "b",
          nickname: "Bea",
          tee: "white",
          teeLabel: "White",
          division: "women",
          divisionLabel: "Women",
          layout: "sharf",
          layoutLabel: "R&S Sharf",
          thru: 3,
          gross: 14,
        },
      ],
    },
    { deviceToken: "a" }
  );
  assert.match(html, /White tees/);
  assert.match(html, /Gross · Unofficial/);
  assert.match(html, /is-me/);
  assert.match(html, /Ace · White/);
  assert.match(html, /is-katke/);
  assert.match(html, /is-sharf/);
  assert.match(html, /class="compete-thru">9</);
  assert.match(html, /class="compete-gross">36</);
  assert.match(html, /colgroup/);
  assert.match(html, /scope="col" class="compete-thru"/);
});

test("mixed tees view is labeled not apples-to-apples", () => {
  const html = OUCompetition.renderStandingsHtml({
    day: "2026-12-04",
    label: "Gross · Unofficial",
    mixedTees: true,
    mixedCourses: false,
    flightLabel: "Katke-Cousins · All tees · mixed (not apples-to-apples)",
    standings: [],
  });
  assert.match(html, /not apples-to-apples/);
});

test("mixed courses put course on the player row", () => {
  const html = OUCompetition.renderStandingsHtml({
    day: "2026-12-04",
    label: "Gross · Unofficial",
    mixedTees: false,
    mixedCourses: true,
    flightLabel: "All courses · mixed · White tees (not apples-to-apples)",
    standings: [
      {
        rank: 1,
        deviceToken: "a",
        nickname: "Ace",
        tee: "white",
        teeLabel: "White",
        layout: "sharf",
        layoutLabel: "R&S Sharf",
        division: "open",
        divisionLabel: "Open",
        thru: 1,
        gross: 4,
      },
    ],
  });
  assert.match(html, /Ace · White · R&amp;S Sharf/);
  assert.match(html, /Player · Tee · Course/);
  assert.match(html, /Mixed courses/);
});

test("standings sort helper: more holes then lower gross", () => {
  const rows = [
    { thru: 3, gross: 12, nickname: "a" },
    { thru: 9, gross: 40, nickname: "b" },
    { thru: 9, gross: 36, nickname: "c" },
  ];
  rows.sort((a, b) => {
    if (b.thru !== a.thru) return b.thru - a.thru;
    const ag = a.gross == null ? 1e9 : a.gross;
    const bg = b.gross == null ? 1e9 : b.gross;
    if (ag !== bg) return ag - bg;
    return String(a.nickname).localeCompare(String(b.nickname));
  });
  assert.deepEqual(
    rows.map((r) => r.nickname),
    ["c", "b", "a"]
  );
});
