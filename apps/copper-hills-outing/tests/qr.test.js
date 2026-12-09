import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const qrCode = fs.readFileSync(new URL("../public/js/qr.js", import.meta.url), "utf8");
const ctx = { TextEncoder };
ctx.globalThis = ctx;
vm.runInNewContext(qrCode, ctx);

test("OUQR generates valid SVG for outing join URLs", () => {
  const url = "https://copper-hills-outing.example.workers.dev/?event=CHGC&group=grp_1";
  const svg = ctx.OUQR.toSvg(url, 180);
  assert.ok(svg.startsWith("<svg "));
  assert.ok(svg.includes('width="180"'));
  assert.ok(svg.includes('<path d="M'));
  assert.ok(svg.endsWith("</svg>"));
});
