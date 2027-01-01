import test from "node:test"; import assert from "node:assert/strict"; import { HexMap } from "../module/rules/terrain.mjs"; import { mech } from "./helpers.mjs"; import { movement } from "../module/rules/mech.mjs"; import fs from "node:fs";
import { groundSearch, arrival, turnsTo, compass, pips, toward } from "../module/apps/maneuver.mjs";
const f = fs.readdirSync(new URL("./fixtures/", import.meta.url)).find(x => x.endsWith(".mtf")), m = mech(f.slice(0, -4)), at = { hex: { col: 10, row: 12 }, facing: 0, cost: 0, hexes: 0, dir: 0 }, map = new HexMap({ cols: 30, rows: 30, cells: {} }), N = n => ({ col: 10, row: 12 - n }), { walk, run } = movement(m), o = { walk, run, blocked: () => null };
test("past walking MP a move becomes a run, and nothing is in reach past running MP", () => {
  const S = groundSearch(map, m, at, o); assert.equal(arrival(S, N(walk)).mode, "walk"); assert.equal(arrival(S, N(walk + 1)).mode, "run"); assert.equal(arrival(S, N(run)).cost, run); assert.equal(arrival(S, N(run + 1)), null);
});
test("going backward keeps facing, costs the same, and never becomes a run", () => {
  const S = groundSearch(map, m, at, { ...o, reverse: true }), n = arrival(S, N(-walk)); assert.equal(n.facing, 0); assert.equal(n.cost, walk); assert.equal(n.mode, "walk"); assert.equal(arrival(S, N(-walk - 1)), null); assert.equal(arrival(S, N(1))?.facing, walk >= 4 ? 3 : undefined);
  assert.equal(arrival(groundSearch(map, m, at, { ...o, backed: true }), N(walk + 1)), null);
});
test("turning costs 1 MP a hexside by the shorter way", () => {
  assert.deepEqual(turnsTo(0, 5), { n: 1, dir: -1 }); assert.deepEqual(turnsTo(5, 1), { n: 2, dir: 1 }); assert.deepEqual(compass(0, 2).map(x => x.disabled), [false, false, false, true, false, false]); assert.equal(compass(0, 0, { free: true }).some(x => x.disabled), false); assert.deepEqual(pips(2, 3, 3).map(p => [p.used, p.run]), [[true, false], [true, false], [true, true]]); assert.equal(toward(N(0), N(3)), 0);
});
test("bundled SVG unit pictures have a fixed size and a matching token image", () => {
  const A = new URL("../assets/", import.meta.url); for (const f of fs.readdirSync(A).filter(x => /^(mech-|vehicle-|fighter-|protomech|infantry|battle-armor).*svg$/.test(x))) { assert.match(fs.readFileSync(new URL(f, A), "utf8").slice(0, 120), /width="400" height="400"/, f); assert.ok(fs.existsSync(new URL(`tokens/${f.replace("svg", "webp")}`, A)), f); }
});
