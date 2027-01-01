/** Checks against the worked examples and tables in Total Warfare. Page numbers are book pages. */
import test from "node:test"; import assert from "node:assert/strict"; import { unit, platoon, mech, mtf, toMech, toUnit, blk, PLATOONS } from "./helpers.mjs";
import * as INF from "../module/rules/infantry.mjs"; import * as AIR from "../module/rules/aero.mjs"; import * as VEH from "../module/rules/vehicle.mjs"; import * as PRO from "../module/rules/protomech.mjs"; import * as U from "../module/rules/units.mjs"; import * as M from "../module/rules/unitmove.mjs"; import * as V from "../module/rules/movement.mjs";
import { computeAttack, resolveAttack } from "../module/rules/attack.mjs"; import { HexMap } from "../module/rules/terrain.mjs"; import { ScriptedDice, Dice } from "../module/rules/dice.mjs"; import { clusterHits } from "../module/rules/tables.mjs"; import { beginPhase, endPhase } from "../module/rules/damage.mjs"; import { distance, directionTo } from "../module/rules/hex.mjs";
const eq = assert.equal, deep = assert.deepEqual, h = (col, row) => ({ col, row }), map = (c = {}) => new HexMap({ cols: 40, rows: 40, cells: c });
const gun = (o = {}) => ({ uid: "x", name: "Test", type: "mechWeapon", sys: { location: "NO", types: ["DE"], heat: 0, damage: 5, min: 0, short: 3, medium: 6, long: 9, cluster: 0, group: 5, perHit: 1, rapid: 0, toHit: 0, clusterMod: 0, modes: [], ammoKey: "", ...o } });

test("Suzanne's platoon and Atlas against Jim's flamer platoon (p. 217)", () => {
  const fire = (t, cells) => { const T = platoon(t, { top: { map: map(cells) } }), A = platoon("Mechanized Hover Platoon (Machine Gun)"); eq(A.sys.men, 20); eq(T.sys.men, 28); return { T, A }; }, woods = { "5,5": { woods: 1 } };
  eq(INF.PLATOON.mg.dmg[20 - 1] !== undefined, true);
  const { T } = fire("Foot Platoon (Flamer)", woods), lose = (p, n) => { const a = T.sys.men; INF.shootPlatoon(T, { name: "", ...p }, n, new ScriptedDice([]), []); return a - T.sys.men; };
  INF.killMen(T, 15, []); eq(T.sys.men, 13); eq(lose({ types: ["DB"] }, 15), 2); eq(lose({ types: ["DE"] }, 8), 1); eq(lose({ types: ["M", "C"] }, 20), 4); eq(T.sys.men, 6);
  const X = platoon("Mechanized Tracked Platoon (Rifle, Ballistic)", { top: { map: map(woods) } }); eq(X.sys.men, 28); INF.loseTroops(X, 15, new ScriptedDice([]), []); eq(X.sys.men, 21, "each mechanized trooper takes 2");
  const n = p => { const a = X.sys.men; INF.shootPlatoon(X, { name: "", ...p[0] }, p[1], new ScriptedDice([]), []); return a - X.sys.men; }; eq(n([{ types: ["DB"] }, 15]), 4); eq(n([{ types: ["DE"] }, 8]), 2); eq(n([{ types: ["M", "C"] }, 20]), 8);
  const O = platoon("Foot Platoon (Flamer)", { top: { map: map() } }); INF.shootPlatoon(O, { name: "", types: ["DB"] }, 15, new ScriptedDice([]), []); eq(O.sys.men, 24, "doubled in the open");
});
test("LRM platoon with 15 men (p. 215)", () => { eq(clusterHits(15, 7), 9); const p = INF.PLATOON.lrm; eq(p.dmg[9 - 1], 4); });
test("Swarm against mechanized battle armor (p. 221)", () => {
  const A = platoon("Foot Platoon (Rifle, Ballistic)", { sys: { men: 18, antiMech: 5 }, top: { id: "A", side: "a" } }), T = mech("uziel", { turn: { tmm: 2, mode: "walk" } }); Object.assign(T, { kind: "mech", id: "T", side: "b", hex: h(5, 5) }); const E = unit("elemental", { top: { id: "E", side: "b" }, status: { carriedBy: "T", carriedMode: "outside" } }); E.sys.troopers.forEach((t, i) => { if (i > 2) t.hp = 0; }); T.riders = [E];
  eq(computeAttack({ map: map({ "5,5": { woods: 1 } }), attacker: A, target: T, weapon: A.items.find(i => i.uid === "swarm") }).tn, 16);
});
const shiva = (type, hexes, o = {}) => unit("shiva", { top: { id: "S", facing: 0, hex: h(10, 0) }, flight: { altitude: 3, velocity: 2, path: Array.from({ length: 32 }, (_, i) => ({ col: 10, row: 31 - i, dir: 0 })), attack: type ? { type, hexes: hexes.map(r => ({ col: 10, row: r, dir: 0 })) } : null, ...o } });
test("Strafing and striking to-hit numbers (pp. 244-245)", () => {
  const A = shiva("strafe", [14, 13, 12, 11, 10]), lpl = gun({ types: ["P"], toHit: -2, damage: 9 }), m = map({ "10,13": { woods: 1 }, "10,12": { woods: 1 } }), at = (T, row, tmm, w = lpl) => { T.hex = h(10, row); T.sys.turn.tmm = tmm; A.items = [w]; return AIR.computeAirToGround({ map: m, attacker: A, target: T, weapon: w }).tn; };
  const v = unit("vedette"), warrior = unit("warrior"), mek = Object.assign(mech("uziel"), { kind: "mech" }); warrior.sys.elevation = 3;
  deep([at(v, 14, 1), at(platoon("Foot Platoon (Flamer)"), 14, 0), at(unit("elemental"), 13, 2), at(mek, 13, 2), at(unit("proto"), 12, 3), at(warrior, 11, 2)], [7, 6, 10, 9, 10, 9]);
  A.sys.flight.attack = { type: "strike", hexes: [{ col: 10, row: 13, dir: 0 }] }; deep([at(mek, 13, 2), at(mek, 13, 2, gun({ toHit: -1 })), at(mek, 13, 2, gun())], [7, 8, 9]);
  A.sys.flight.attack.type = "dive"; eq(AIR.bombTarget(A).tn, 6);
  A.sys.bombs.cluster = 10; deep([AIR.thrust(A).safe, AIR.thrust(A).max], [3, 5]); eq(AIR.bombLimit(A), 17);
  deep([AIR.airGroups({ name: "LB 20-X AC", types: ["C"] }, 12), AIR.airGroups({ name: "SRM 6", types: ["M", "C"] }, 8)], [[5, 5, 2], [5, 3]]);
});
test("Ground fire at the Shiva (p. 248)", () => {
  const S = shiva(null), go = (hex, w) => { const L = mech("uziel", { turn: { mode: "walk" } }); Object.assign(L, { kind: "mech", hex, facing: 0 }); return computeAttack({ map: map(), attacker: L, target: S, weapon: w }); }, er = gun({ location: "CT", short: 4, medium: 8, long: 12 }), ac = gun({ location: "CT", short: 6, medium: 12, long: 18 });
  const a = go(h(10, 13), er); eq(a.range, 6); eq(a.tn, 4 + 1 + 2 + 1); eq(go(h(10, 13), ac).tn, 6); eq(go(h(11, 13), ac).range, 7); eq(go(h(12, 13), ac).range, 8); assert(go(h(10, 13), gun({ location: "CT", short: 2, medium: 4, long: 5 })).reason);
  S.sys.flight.altitude = 9; assert(go(h(10, 13), ac).reason, "out of reach above altitude 8");
});
test("A fighter's armor stops damage; half of what is left reaches structure (pp. 237-239)", () => {
  const S = shiva(null), log = [], si = S.sys.si, a = S.sys.loc.NO.armor; beginPhase(S); AIR.hit(S, 4, "front", new ScriptedDice([3, 4]), log, {}); eq(S.sys.loc.NO.armor + S.sys.loc.RW.armor + S.sys.loc.LW.armor + S.sys.loc.AF.armor, 60 + 42 + 42 + 35 - 4); eq(S.sys.si, si); void a;
});
test("Vehicle hit tables and motive damage (pp. 193-196)", () => {
  const v = unit("vedette"), row = (z, m = v) => Array.from({ length: 11 }, (_, i) => VEH.hitLocation(m, z, i + 2)).map(x => x.loc + (x.crit ? "c" : x.motive ? "m" : ""));
  deep(row("front"), ["FRc", "FRm", "FRm", "RSm", "FR", "FR", "FR", "LSm", "TU", "TU", "TUc"]); deep(row("left")[0], "LSc"); deep(row("rear")[0], "RRc");
  const q = (motive, zone, d) => { const x = unit("vedette", { sys: { motive } }), log = []; beginPhase(x); VEH.motiveRoll(x, zone, new ScriptedDice(d), log); return log[0].text; };
  assert.match(q("tracked", "front", [2, 3]), /no effect/); assert.match(q("tracked", "front", [3, 3]), /minor/); assert.match(q("wheeled", "front", [3, 3]), /moderate/); assert.match(q("hover", "left", [3, 3]), /heavy/); assert.match(q("tracked", "front", [6, 6]), /IMMOBILIZED/);
});
test("Vehicle movement: terrain bans and road-free costs (p. 52)", () => {
  const go = (motive, cell, from = {}) => { const v = unit("vedette", { sys: { motive } }), m = map({ "5,4": cell, "5,5": from }); return M.unitStep(m, v, h(5, 5), h(5, 4), {})?.cost ?? null; };
  deep(["tracked", "wheeled", "hover"].map(k => go(k, { woods: 1 })), [2, null, null]); deep(["tracked", "wheeled", "hover"].map(k => go(k, { woods: 2 })), [null, null, null]); deep(["tracked", "wheeled", "hover"].map(k => go(k, { rough: 1 })), [2, null, 2]); eq(go("hover", { depth: 2 }), 1); eq(go("tracked", { depth: 2 }), null); eq(go("tracked", { level: 1 }), 3); eq(go("tracked", { level: 2 }), null);
});
test("Infantry pay nothing to turn and always get one hex (p. 48)", () => {
  const p = platoon("Foot Platoon (Rifle, Ballistic)", { top: { hex: h(5, 5) } }), m = map(Object.fromEntries([[5, 4], [5, 6], [4, 4], [4, 5], [6, 4], [6, 5], [4, 6], [6, 6]].map(([a, b]) => [`${a},${b}`, { woods: 2 }]))); const R = V.reachable(m, p, { hex: p.hex, facing: 0 }, U.movement(p).walk, { step: M.unitStep, turn: M.turnCost(p), minimumAny: true, first: true });
  eq(new Set([...R.values()].map(n => `${n.hex.col},${n.hex.row}`)).size, 7);
});
test("Fighter flight: thrust, free turns and altitude (pp. 76-84)", () => {
  const S = shiva(null, [], { altitude: 5, velocity: 3 }), p = (o, scale = "ground") => AIR.plotFlight(S, { dv: 0, dAlt: 0, turns: [], maneuver: "", face: 0, random: [], ...o }, { scale, has: x => x.row >= 0 && x.row < 40 }); S.hex = h(10, 39);
  const s = p({}); eq(s.path.length, 39); eq(s.offmap, true); eq(s.thrust, 0); eq(p({ dAlt: 1 }).thrust, 2); eq(p({ dv: 2 }).thrust, 2); eq(p({ dAlt: -1 }).thrust, 0); assert(p({ dv: 20 }).problems.length); S.hex = h(10, 20); eq(p({ turns: [{ at: 1, dir: 1 }] }, "space").facing, 1);
});
test("Damage to a ProtoMech carries on to the torso (p. 185)", () => { const P = unit("proto"), log = []; PRO.applyDamage(P, "LG", 200, new Dice(() => 0.4), log); assert(P.sys.status.destroyed); });
test("Generic platoons and imported units", () => { eq(PLATOONS.length, 72); eq(PLATOONS.find(p => p.name === "Jump Platoon (Rifle, Ballistic, Clan)").system.men % 5, 0); for (const f of ["vedette", "warrior", "apc-hover", "shiva", "elemental", "proto"]) deep(blk(f).warnings, [], f); });

test("Mixed battles of random units never break the rules engine", () => {
  let s = 7; const rng = () => (s = s * 48271 % 2147483647) / 2147483647, D = new Dice(rng), pick = l => l[Math.floor(rng() * l.length)], mk = () => { const k = pick(["mech", "vedette", "warrior", "apc-hover", "elemental", "proto", "shiva", "plat"]); return k === "mech" ? Object.assign(toMech(mtf(pick(["warhammer", "rakshasa", "hunchback", "madcat2"]))), { kind: "mech", riders: [] }) : k === "plat" ? toUnit(pick(PLATOONS)) : unit(k); }; let shots = 0, dead = 0;
  for (let b = 0; b < 250; b++) {
    const cells = {}; for (let i = 0; i < 60; i++) cells[`${Math.floor(rng() * 16)},${Math.floor(rng() * 16)}`] = pick([{ woods: 1 }, { woods: 2 }, { level: 1 }, { level: 2 }, { depth: 1 }, { rough: 1 }]); const mp = new HexMap({ cols: 16, rows: 16, cells }), us = Array.from({ length: 6 }, mk); us.forEach((u, i) => Object.assign(u, { id: `u${i}`, side: i % 2 ? "a" : "b", hex: h(Math.floor(rng() * 16), Math.floor(rng() * 16)), facing: Math.floor(rng() * 6), map: mp }));
    for (let t = 0; t < 6; t++) {
      for (const u of us) { beginPhase(u); u.hex = rng() < 0.3 && t ? us[Math.floor(rng() * 6)].hex : u.hex; u.sys.turn.mode = pick(["walk", "run", "stand"]); u.sys.turn.tmm = Math.floor(rng() * 4); if (u.kind === "vehicle" && u.sys.motive === "vtol" && !u.sys.status.destroyed) u.sys.elevation = 3; if (u.kind === "aero") { u.sys.flight.altitude = Math.min(u.sys.flight.altitude, 5); u.sys.flight.path = Array.from({ length: 16 }, (_, i) => ({ col: u.hex.col, row: 15 - i, dir: 0 })); u.sys.flight.attack = rng() < 0.5 ? { type: pick(["strafe", "strike"]), hexes: us.map(x => ({ ...x.hex, dir: 0 })) } : null; } }
      for (const A of us) for (const W of A.items.filter(i => i.type === "mechWeapon")) { const T = pick(us); if (T === A || T.sys.status.destroyed || A.sys.status.destroyed || U.aboard(A) || W.sys.special) continue; const mode = W.sys.modes?.length ? pick(W.sys.modes).label ?? "" : "", a = computeAttack({ map: mp, attacker: A, target: T, weapon: W, mode }); assert(!Number.isNaN(a.tn), `${W.name} ${A.kind}>${T.kind}`); if (a.reason) continue; shots++; resolveAttack(A, T, { uid: W.uid, mode, shots: W.sys.rapid || 1, tn: Math.min(a.tn, 7), bracket: a.bracket, zone: a.zone, cover: a.cover, above: a.above, aimed: null }, D); }
      for (const u of us) { endPhase(u, D, []); if (u.kind === "aero") { AIR.resolveHeat(u, D, []); AIR.endTurn(u, D, []); } for (const [l, L] of Object.entries(u.sys.loc ?? {})) assert(L.armor >= 0 && Number.isInteger(L.armor) && (L.is === undefined || L.is >= 0 && Number.isInteger(L.is)), `${u.name} ${l} ${JSON.stringify(L)}`); if (u.kind === "infantry") assert(Number.isInteger(INF.strength(u)) && INF.strength(u) >= 0); if (u.kind === "aero") assert(Number.isInteger(u.sys.si) && u.sys.si >= 0); }
    } dead += us.filter(u => u.sys.status.destroyed).length;
  } assert(shots > 4000, `shots ${shots}`); assert(dead > 200, `dead ${dead}`);
});
test("Attack Values on aircraft (pp. 303-304)", () => { const v = (name, mode) => AIR.attackValue({ name, damage: 9 }, "short", mode); deep(["LB 2-X AC", "LB 5-X AC", "LB 10-X AC", "LB 20-X AC", "Ultra AC/20", "SRM 6", "LRM 20", "MRM 30", "Large Pulse Laser"].map(n => v(n)), [2, 3, 6, 12, 30, 8, 12, 18, 9]); deep(["Standard", "ER", "HE"].map(m => v("ATM 3", m)), [4, 2, 6]); });
