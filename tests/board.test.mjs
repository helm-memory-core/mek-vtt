import test from "node:test"; import assert from "node:assert/strict";
import { parseBoard, joinBoards } from "../module/rules/board.mjs"; import { HexMap } from "../module/rules/terrain.mjs"; import { stepCost, jumpPath } from "../module/rules/movement.mjs"; import { mtf } from "./helpers.mjs";
const board = (w, h, set = {}, extra = "") => `# test\nsize ${w} ${h}\n${extra}\n` + Array.from({ length: w * h }, (_, i) => { const id = String(i % w + 1).padStart(2, "0") + String(Math.floor(i / w) + 1).padStart(2, "0"), [l, t] = set[id] ?? [0, ""]; return `hex ${id} ${l} "${t}" ""`; }).join("\r\n") + "\nend\n";
const cell = (t, l = 0) => { const b = parseBoard(board(2, 2, { "0101": [l, t] })); return { c: b.cells["0,0"], notes: b.notes.map(n => n.text) }; };
const unit = () => { const r = mtf("hunchback"); return { sys: r.system, items: [], hex: { col: 0, row: 0 }, facing: 0 }; };
test("Terrain maps to the rulebook's types", () => {
  assert.deepEqual(cell("woods:1;foliage_elev:2", 3).c, { level: 3, woods: 1 }); assert.deepEqual(cell("jungle:2:0;foliage_elev:2").c, { level: 0, woods: 2 });
  assert.deepEqual(cell("water:2", -1).c, { level: -1, depth: 2 }); assert.equal(cell("water:0").c, undefined);
  assert.deepEqual(cell("building:2:8;bldg_elev:4;bldg_cf:40;pavement:1").c, { level: 0, building: 4 });
  assert.deepEqual(cell("road:1:9;woods:1;foliage_elev:2").c, { level: 0, woods: 1, road: 1, exits: 9 });
  assert.deepEqual(cell("impassable:1", 5).c, { level: 5, impassable: 1 });
  assert.deepEqual(cell("water:1;bridge:1:9;bridge_elev:1;bridge_cf:40").c, { level: 1, road: 1, exits: 9 });
  assert.deepEqual(cell("water:1;bridge:1:9;bridge_elev:3;bridge_cf:40").c, { level: 0, depth: 1 });
});
test("Anything approximated is reported", () => { assert.match(cell("woods:3;foliage_elev:3").notes[0], /Ultra-heavy/); assert.match(cell("magma:2").notes[0], /Magma/); assert.match(cell("newthing:1").notes[0], /newthing/); assert.deepEqual(cell("fluff:3;woods:1;foliage_elev:2").notes, []); });
test("Bad files are refused with a reason", () => { assert.throws(() => parseBoard("hello"), /does not look like/); assert.throws(() => parseBoard(board(2, 2, { "0101": [0, "space:1"] })), /space map/); assert.throws(() => parseBoard("size 200 200\nend"), /largest supported/); });
test("Roads only help along their exits", () => {
  const b = parseBoard(board(1, 3, { "0101": [0, "road:1:8;rough:1"], "0102": [0, "road:1:1;rough:1"], "0103": [0, "road:1:1;rough:1"] })), m = new HexMap(b), u = unit(), at = r => ({ col: 0, row: r });
  assert.equal(stepCost(m, u, at(0), at(1)).cost, 1); assert.equal(stepCost(m, u, at(1), at(2)).cost, 2);
});
test("Roads join neighboring pavement unless the board turns that off", () => {
  const set = { "0101": [0, "road:1:1"], "0102": [0, "pavement:1"] }; assert.equal(parseBoard(board(1, 2, set)).cells["0,0"].exits, 9); assert.equal(parseBoard(board(1, 2, set, "option exit_roads_to_pavement false")).cells["0,0"].exits, 1);
});
test("Impassable hexes stop walking and landing", () => { const m = new HexMap(parseBoard(board(1, 3, { "0102": [0, "impassable:1"] }))), u = unit(), o = { col: 0, row: 0 }, x = { col: 0, row: 1 }; assert.equal(stepCost(m, u, o, x), null); assert.equal(jumpPath(m, u, o, x, 5), null); assert.ok(jumpPath(m, u, o, { col: 0, row: 2 }, 5)); });
test("Boards join only when the hexes line up", () => {
  const e = parseBoard(board(2, 2, { "0101": [2, ""] })), o = parseBoard(board(3, 2)), w = joinBoards([e, e], "wide"), t = joinBoards([e, e], "tall");
  assert.deepEqual([w.cols, w.rows, w.cells["2,0"].level], [4, 2, 2]); assert.deepEqual([t.cols, t.rows, t.cells["0,2"].level], [2, 4, 2]);
  assert.throws(() => joinBoards([o, e], "wide"), /even number/); assert.throws(() => joinBoards([o, e], "tall"), /same width/);
});
