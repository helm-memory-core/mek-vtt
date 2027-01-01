import test from "node:test"; import assert from "node:assert/strict"; import fs from "node:fs";
import { ScriptedDice, Dice, chance2d6 } from "../module/rules/dice.mjs";
import * as T from "../module/rules/tables.mjs"; import * as H from "../module/rules/hex.mjs"; import { HexMap, lineOfSight } from "../module/rules/terrain.mjs";
import * as M from "../module/rules/mech.mjs"; import * as D from "../module/rules/damage.mjs"; import { computeAttack, resolveAttack } from "../module/rules/attack.mjs";
import { computePhysical, physicalDamage, resolvePhysical, meleeWeapons } from "../module/rules/physical.mjs"; import { resolveHeat, heatForecast, movementHeat, dissipation } from "../module/rules/heat.mjs";
import * as V from "../module/rules/movement.mjs"; import { activationOrder, currentActivation } from "../module/rules/sequence.mjs"; import * as C from "../module/rules/character.mjs";
import { mech, LIB, mtf } from "./helpers.mjs";
const eq = assert.equal, deep = assert.deepEqual, h = (col, row) => ({ col, row }), open = new HexMap({});
const cells = o => new HexMap({ cells: o }); const wpn = (m, n) => m.items.find(i => i.name === n && i.type === "mechWeapon");
const give = (m, name, tech = "IS", loc = "RT") => { const w = LIB.find(x => x.name === name && x.system.tech === tech); const uid = "x" + m.items.length; m.items.push({ uid, name, type: "mechWeapon", sys: { ...structuredClone(w.system), uid, location: loc } }); if (w.system.ammoKey) m.items.push({ uid: uid + "a", name: "ammo", type: "ammo", sys: { uid: uid + "a", ammoKey: w.system.ammoKey, shots: 20, munition: "", damagePerShot: 5, explosive: true } }); return m.items.find(i => i.uid === uid); };
const kill = (m, loc, type) => { const s = m.sys.crits[loc].find(x => x.type === type && !x.hit); s.hit = true; };

test("Cluster Hits Table matches the printed table (CR 74)", { skip: !fs.existsSync(process.env.BT_CORE_TXT) }, () => {
  const pg = fs.readFileSync(process.env.BT_CORE_TXT, "latin1").split("\f")[74], sizes = [2, 3, 4, 5, 6, 7, 9, 10, 12, 15, 20, 30, 40]; let n = 0;
  for (const l of pg.split("\n")) { const v = (l.match(/\d+/g) || []).map(Number); if (v.length === 14 && v[0] >= 2 && v[0] <= 12) { n++; sizes.forEach((s, i) => eq(T.clusterHits(s, v[0]), v[i + 1], `size ${s} roll ${v[0]}`)); } }
  eq(n, 11);
});
test("Hex distance, bearing and mapsheet labels", () => { eq(H.distance(h(0, 0), h(3, 3)), 5); eq(H.label(h(3, 2)), "0403"); for (let d = 0; d < 6; d++) { eq(H.directionTo(h(4, 4), H.neighbor(h(4, 4), d)), d); eq(Math.round(H.bearing(h(4, 4), H.neighbor(h(4, 4), d))), d * 60); eq(H.directionTo(h(5, 5), H.neighbor(h(5, 5), d)), d); } });
test("Firing arcs follow the diagram on CR 60", () => {
  const c = h(6, 3), at = (col, row) => H.firingArc(c, 0, h(col - 1, row - 1)); // mech in hex 0704 facing north
  for (const [x, y] of [[7, 2], [6, 2], [8, 2], [5, 3], [9, 3], [7, 3], [6, 3], [8, 3]]) eq(at(x, y), "forward", `${x},${y}`);
  for (const [x, y] of [[5, 4], [6, 4], [5, 5]]) eq(at(x, y), "left", `${x},${y}`); for (const [x, y] of [[9, 4], [8, 4], [9, 5]]) eq(at(x, y), "right", `${x},${y}`);
  for (const [x, y] of [[7, 5], [7, 6]]) eq(at(x, y), "rear", `${x},${y}`);
  eq(H.firingArc(c, 0, h(7, 3), 1), "forward");
});
test("Hit zones: front three hexsides, rear side only directly behind (CR 73)", () => { deep([0, 1, 2, 3, 4, 5].map(s => H.hitZone(s, 0)), ["front", "front", "right", "rear", "left", "front"]); eq(H.hitZone(3, 3), "front"); });
test("Line of sight: intervening terrain cases from the CR 58 diagram", () => {
  const a = { hex: h(4, 10) }, t = { hex: h(4, 5) }, k = (r, x) => ({ [`4,${r}`]: x }), los = (c, A = a, B = t) => lineOfSight(cells(c), A, B);
  eq(los(k(7, { level: 0, woods: 1 })).points, 1, "woods between level-0 'Mechs intervene");
  eq(los(k(7, { level: 1 })).blocked, false); eq(los(k(7, { level: 2 })).blocked, true);
  eq(los({ ...k(10, { level: 2 }), ...k(7, { level: 0, woods: 1 }) }).points, 0, "attacker higher, woods not adjacent");
  eq(los({ ...k(10, { level: 2 }), ...k(6, { level: 0, woods: 1 }) }).points, 1, "woods adjacent to the lower target still count");
  eq(los({ ...k(7, { level: 0, woods: 2 }), ...k(8, { level: 0, woods: 1 }) }).blocked, true, "three points block");
  eq(los({ ...k(10, { level: 10 }), ...k(6, { level: 2 }) }).blocked, true, "hill hides the target beside it");
  eq(los(k(6, { level: 1 })).cover, "hill"); eq(los({ ...k(6, { level: 1 }), ...k(10, { level: 1 }) }).cover, null, "no cover from a higher attacker");
  eq(los(k(6, { level: 1 }), a, { hex: t.hex, prone: true }).blocked, true, "prone behind a level 1 hill cannot be seen");
  eq(los({ ...k(5, { level: 0, depth: 1 }) }).cover, "water"); eq(los(k(5, { level: 0, depth: 2 })).waterline, "blocked");
});
test("Split lines of sight offer both paths and default to the one that favours the target", () => {
  const a = { hex: h(2, 5) }, t = { hex: h(4, 5) }, p = H.losPaths(a.hex, t.hex); assert(p.split); eq(p.left.length, 1); eq(p.right.length, 1);
  const L = p.left[0], map = cells({ [H.key(L)]: { level: 3 } }); eq(lineOfSight(map, a, t).blocked, true); eq(lineOfSight(map, a, t, "right").blocked, false);
});
test("LOS never misses a hex on straight or ragged lines", () => { for (let c = 0; c < 9; c++) for (let r = 0; r < 9; r++) { const a = h(4, 4), b = h(c, r), n = H.distance(a, b); if (n < 2) continue; const p = H.losPaths(a, b); for (const s of [p.left, p.right]) { const all = [a, ...s, b]; for (let i = 1; i < all.length; i++) eq(H.distance(all[i - 1], all[i]), 1, `gap ${c},${r}`); } } });

test("G.A.T.O.R. worked example (CR 65)", () => {
  const vulture = mech("shadowhawk", { turn: { mode: "run", tmm: 2 } }), eris = mech("uziel", { warrior: { gunnery: 3 }, turn: { mode: "jump", tmm: V.tmmFor("jump", 2) }, top: { hex: h(5, 0), facing: 3 } });
  eq(eris.sys.turn.tmm, 1);
  const go = (A, B, n, mode, tech) => computeAttack({ map: open, attacker: A, target: B, weapon: give(A, n, tech), mode }).tn;
  eq(go(vulture, eris, "ER PPC", null, "Clan"), 7); eq(go(vulture, eris, "LB 5-X AC", "Cluster", "Clan"), 6); eq(go(vulture, eris, "SRM 6", null, "Clan"), 9);
  eq(go(eris, vulture, "Heavy PPC"), 8); eq(go(eris, vulture, "ER Medium Laser"), 10); eq(go(eris, vulture, "Streak SRM 6"), 10);
});
test("Indirect fire worked example (CR 71)", () => {
  const map = cells({ "5,5": { level: 2 }, "5,0": { level: 0, woods: 1 } }), A = mech("rakshasa", { turn: { mode: "walk" }, top: { hex: h(5, 9) } }), B = mech("uziel", { top: { hex: h(5, 0) } }), w = wpn(A, "LRM 10");
  const sp = mode => mech("uziel", { top: { hex: h(8, 0) }, turn: { mode } }), at = s => computeAttack({ map, attacker: A, target: B, weapon: w, indirect: { spotter: s } });
  eq(computeAttack({ map, attacker: A, target: B, weapon: w }).reason, "No line of sight");
  A.hex = h(5, 7); eq(at(sp("run")).tn, 9); eq(at(sp("stand")).tn, 7);
  A.hex = h(5, 6); B.hex = h(5, 1); map.cells["5,1"] = { level: 0, woods: 1 }; map.cells["5,4"] = { level: 2 }; delete map.cells["5,5"]; eq(at(sp("stand")).tn, 9, "two hexes inside minimum range");
});
test("Range, minimum range and immobile targets", () => {
  const A = mech("warhammer", { top: { hex: h(5, 9) } }), P = wpn(A, "PPC"), tn = (n, o) => computeAttack({ map: open, attacker: A, target: mech("uziel", { top: { hex: h(5, 9 - n) }, ...o }), weapon: P }).tn;
  deep([1, 2, 3, 4, 6, 7].map(n => tn(n)), [7, 6, 5, 4, 4, 6]); eq(tn(4, { status: { shutdown: true } }), 0);
  eq(tn(1, { status: { prone: true } }), 5); eq(tn(4, { status: { prone: true } }), 5);
  eq(computeAttack({ map: open, attacker: A, target: mech("uziel", { top: { hex: h(5, 5) }, status: { shutdown: true } }), weapon: P, aimed: "HD" }).tn, 7);
});
test("Arc, damage and heat effects on weapons", () => {
  const A = mech("warhammer", { top: { hex: h(5, 5) } }), T1 = mech("uziel", { top: { hex: h(4, 6) } }), P = A.items.filter(i => i.name === "PPC"), L = P.find(p => p.sys.location === "LA"), R = P.find(p => p.sys.location === "RA");
  eq(computeAttack({ map: open, attacker: A, target: T1, weapon: L }).reason, null); assert(/arc/.test(computeAttack({ map: open, attacker: A, target: T1, weapon: R }).reason));
  T1.hex = h(5, 1); A.sys.heat.value = 13; eq(computeAttack({ map: open, attacker: A, target: T1, weapon: L }).tn, 6); kill(A, "LA", "upperarm"); eq(computeAttack({ map: open, attacker: A, target: T1, weapon: L }).tn, 7); kill(A, "LA", "shoulder"); eq(computeAttack({ map: open, attacker: A, target: T1, weapon: L }).tn, 10);
  kill(A, "HD", "sensors"); eq(computeAttack({ map: open, attacker: A, target: T1, weapon: R }).tn, 8); kill(A, "HD", "sensors"); eq(computeAttack({ map: open, attacker: A, target: T1, weapon: R }).reason, "Sensors destroyed");
});
test("Cluster, streak, rapid-fire and anti-missile resolution", () => {
  const A = mech("rakshasa"), B = mech("madcat2"), w = give(A, "LRM 15"), log = resolveAttack(A, B, { uid: w.uid, tn: 7, zone: "front", bracket: "short" }, new ScriptedDice([4, 4, 6, 3, 6, 1, 6, 1, 6, 1]));
  eq(log.hits, 12); eq(B.sys.loc.CT.armor, B.sys.loc.CT.armorMax - 12, "12 missiles: groups of 5, 5 and 2");
  const s = give(A, "Streak SRM 6"), miss = resolveAttack(A, B, { uid: s.uid, tn: 9, zone: "front", bracket: "short", ammoUid: s.uid + "a" }, new ScriptedDice([1, 2])); eq(miss.heat, 0); eq(A.items.find(i => i.uid === s.uid + "a").sys.shots, 20);
  const r = give(A, "Rotary AC/5"), jam = resolveAttack(A, B, { uid: r.uid, tn: 2, zone: "front", bracket: "short", shots: 6 }, new ScriptedDice([2, 2, 1, 1, 6, 1, 6, 1])); eq(jam.heat, 6); assert(r.sys.jammed); eq(jam.hits, 2);
  give(B, "Anti-Missile System", "IS", "CT"); const am = resolveAttack(A, B, { uid: w.uid, tn: 2, zone: "front", bracket: "short" }, new ScriptedDice([4, 4, 1, 3])); eq(am.hits, 0);
});

test("Damage application example (CR 89)", () => {
  const m = mech("rakshasa"), log = [], d = new ScriptedDice([1, 1, 1, 1]); for (const x of [10, 7, 5, 5]) D.applyDamage(m, "LA", x, d, log);
  eq(m.sys.loc.LA.armor, 0); eq(m.sys.loc.LA.is, 6); eq(d.list.length, 0, "one critical check per structure hit");
  D.applyDamage(m, "LA", 8, new ScriptedDice([1, 1]), log); eq(m.sys.loc.LA.is, 0); eq(m.sys.loc.LT.armor, 20, "excess goes to the left torso");
});
test("Record sheet import matches the printed Rakshasa (CR 36)", () => { const r = mtf("rakshasa").system; deep([r.tonnage, r.walk, Math.ceil(r.walk * 1.5), r.jump], [75, 5, 8, 0]); deep(["HD", "LA", "LT", "CT", "LL"].map(l => [r.loc[l].armorMax, r.loc[l].isMax]), [[9, 3], [21, 12], [22, 16], [32, 23], [28, 16]]); deep([r.loc.CT.rearMax, r.loc.LT.rearMax], [9, 7]); eq(r.heat.sinks * 2, 30); });
test("Explosion examples with no CASE, CASE and CASE II (CR 97)", () => {
  const set = c => { const m = mech("shadowhawk"); m.sys.tonnage = 40; Object.assign(m.sys.loc.LT, { is: 8, isMax: 10, armor: 0, rear: 6, rearMax: 6, case: c }); Object.assign(m.sys.loc.CT, { is: 12, isMax: 12, rear: 8 }); for (const l of ["LT", "CT"]) m.sys.crits[l].forEach(s => { if (!["ammo", "engine", "gyro"].includes(s.type)) s.type = "empty"; }); const uid = "boom"; m.sys.crits.LT = m.sys.crits.LT.map((s, i) => i === 0 ? { name: "Ammo (SRM 2)", type: "ammo", uid, hit: false } : { type: "empty", name: "", hit: false }); m.items.push({ uid, name: "Ammo", type: "ammo", sys: { shots: 50, damagePerShot: 4, explosive: true } }); return D.beginPhase(m); };
  const lo = () => new Dice(() => 0), bang = m => { D.explode(m, "LT", m.sys.crits.LT[0], lo(), []); return m; };
  let m = bang(set(0)); eq(m.sys.loc.CT.is, 0); assert(m.sys.status.destroyed, "8 + 12 = 20 kills the 40-tonner"); eq(m.sys.warrior.hits, 1 + 0);
  m = bang(set(1)); eq(m.sys.loc.LT.is, 0); eq(m.sys.loc.CT.is, 12, "CASE stops the transfer"); assert(m.sys.loc.LA.gone);
  m = bang(set(2)); eq(m.sys.loc.LT.is, 7); eq(m.sys.loc.LT.rear, 0, "blast vents through rear armor"); eq(m.sys.loc.CT.is, 12);
});
test("Autocannons survive one critical; engines, cockpit and head kills", () => {
  const m = mech("hunchback"), ac = wpn(m, "Autocannon/20"), S = m.sys.crits.RT.filter(s => s.uid === ac.uid); D.critSlot(m, "RT", S[0], new Dice(), []); eq(M.weaponStatus(m, ac.uid).destroyed, false); D.critSlot(m, "RT", S[1], new Dice(), []); eq(M.weaponStatus(m, ac.uid).destroyed, true);
  const e = mech("rakshasa"); D.applyDamage(e, "LT", 100, new Dice(() => 0), []); assert(e.sys.status.destroyed); eq(e.sys.status.reason, "three engine hits");
  const c = mech("uziel"); D.critSlot(c, "HD", c.sys.crits.HD.find(s => s.type === "cockpit"), new Dice(), []); assert(c.sys.warrior.dead && c.sys.status.destroyed);
});
test("Piloting Skill Roll examples (CR 110)", () => {
  const m = mech("uziel"); m.phase.damage = 40; for (const t of ["upperleg", "lowerleg"]) D.critSlot(m, "LL", m.sys.crits.LL.find(s => s.type === t), new Dice(), []);
  const log = []; D.endPhase(m, new ScriptedDice([6, 6, 6, 6]), log); const p = log.filter(l => l.t === "psr"); eq(p.length, 2, "one roll for 20+ damage, one for the leg"); for (const x of p) assert(/vs 8/.test(x.text), x.text);
  D.beginPhase(m); m.phase.damage = 20; m.phase.psr.push({ why: "kicked" }, { why: "kicked" }); D.critSlot(m, "RL", m.sys.crits.RL.find(s => s.type === "hip"), new Dice(), []); const l2 = []; D.endPhase(m, new ScriptedDice(Array(8).fill(6)), l2); const q = l2.filter(l => l.t === "psr"); eq(q.length, 4); for (const x of q) assert(/vs 9/.test(x.text), x.text);
});
test("Falling damage examples (CR 116)", () => { const m = mech("rakshasa"), log = []; D.fall(m, new ScriptedDice([2, 3, 4, 3, 4, 6, 6]), log); assert(/8 damage/.test(log[0].text)); eq(m.sys.loc.CT.armor, 24); const n = mech("rakshasa"), l2 = []; D.fall(n, new Dice(), l2, { levels: 3 }); assert(/32 damage/.test(l2[0].text)); });
test("One consciousness roll per combat phase at the highest number (CR 117)", () => { const m = mech("uziel"), log = []; D.pilotHit(m, 1, log, "x"); D.pilotHit(m, 1, log, "x"); D.endPhase(m, new ScriptedDice([2, 2]), log); eq(log.filter(l => /Consciousness/.test(l.text)).length, 1); assert(/vs 5\+/.test(log.at(-1).text)); assert(m.sys.warrior.unconscious); });

test("Physical attack examples (CR 78-83, 88)", () => {
  const A = mech("rakshasa", { top: { hex: h(5, 5) } }), B = mech("uziel", { top: { hex: h(5, 4), facing: 5 } }), map = cells({ "5,4": { level: 0, woods: 1 } }); kill(A, "RA", "lowerarm");
  const r = computePhysical({ map, attacker: A, target: B, type: "punch", limb: "RA" }); eq(r.tn, 8); eq(physicalDamage(A, "punch", "RA"), 4); eq(r.zone, "left");
  eq(physicalDamage({ sys: { ...A.sys, tonnage: 45 }, items: [] }, "charge", null, { tmmHexes: 5 }), 27); eq(physicalDamage({ sys: { ...A.sys, tonnage: 45 }, items: [] }, "dfa"), 14); eq(physicalDamage(A, "kick", "LL"), 15);
  const H9 = mech("hunchback"); H9.sys.tonnage = 90; eq(physicalDamage(H9, "punch", "LA"), 9); kill(H9, "LA", "lowerarm"); eq(physicalDamage(H9, "punch", "LA"), 4); kill(H9, "LA", "upperarm"); eq(physicalDamage(H9, "punch", "LA"), 2);
  A.sys.turn.fired = ["LA"]; assert(/fired/.test(computePhysical({ map, attacker: A, target: B, type: "punch", limb: "LA" }).reason));
  eq(computePhysical({ map: open, attacker: A, target: B, type: "kick", limb: "LL" }).tn, 4); const k = resolvePhysical(A, B, { type: "kick", limb: "LL", tn: 13, table: "kick", zone: "front" }, new ScriptedDice([6, 6])); eq(k.hit, false); eq(A.phase.psr[0].why, "missed kick");
  const up = cells({ "5,4": { level: 1 } }); eq(computePhysical({ map: up, attacker: A, target: B, type: "punch", limb: "RA" }).table, "kick"); assert(computePhysical({ map: up, attacker: A, target: B, type: "kick", limb: "RL" }).reason);
});

test("Hatchets, swords and maces (CR 81-82)", () => {
  const A = mech("hunchback", { top: { hex: h(5, 5) } }), B = mech("uziel", { top: { hex: h(5, 4) } }); A.items.push({ uid: "hx", name: "Hatchet", type: "mechEquipment", sys: { kind: "physical", location: "RA" } }); A.sys.crits.RA[5] = { name: "Hatchet", type: "equipment", uid: "hx", hit: false };
  deep(meleeWeapons(A).map(w => w.kind), ["hatchet"]); eq(computePhysical({ map: open, attacker: A, target: B, type: "weapon", limb: "RA", kind: "hatchet" }).tn, 4); eq(physicalDamage(A, "weapon", "RA", { kind: "hatchet" }), 10); eq(physicalDamage(A, "weapon", "RA", { kind: "sword" }), 6); eq(physicalDamage(A, "weapon", "RA", { kind: "mace" }), 13);
  const r = resolvePhysical(A, B, { type: "weapon", kind: "hatchet", limb: "RA", tn: 2, table: "hit", zone: "front" }, new ScriptedDice([3, 3, 6, 1])); eq(B.sys.loc.CT.armorMax - B.sys.loc.CT.armor, 10); eq(r.weapon, "Hatchet (RA)"); eq(B.phase.psr.length, 0);
});

test("Heat example: Uziel UZL-2S (CR 105)", () => {
  const m = mech("uziel"); m.sys.heat.value = 3; m.sys.turn.heatMove = 2; m.sys.turn.heatWeapons = 24; const log = [];
  eq(heatForecast(m).generated, 26); resolveHeat(m, new ScriptedDice([]), log); eq(m.sys.heat.value, 9); deep([M.movement(m).walk, M.movement(m).run, M.movement(m).jump], [5, 8, 6]); eq(M.heatToHit(m), 1);
  resolveHeat(m, new ScriptedDice([2, 2]), log); eq(m.sys.heat.value, 15); eq(m.sys.status.shutdown, false); deep([M.movement(m).walk, M.movement(m).run], [3, 5]); eq(M.heatToHit(m), 2);
});
test("Movement heat, engine heat, water cooling and overheating", () => {
  const m = mech("warhammer"); deep(["stand", "walk", "run"].map(x => movementHeat(m, x)), [0, 1, 2]); deep([1, 3, 4, 6].map(n => movementHeat(m, "jump", n)), [3, 3, 4, 6]); kill(m, "CT", "engine"); eq(heatForecast(m).engine, 5); m.depth = 2; eq(dissipation(m).water, 6);
  const x = mech("warhammer"); x.sys.heat.value = 28; x.sys.heat.sinks = 0; D.beginPhase(x); const log = []; resolveHeat(x, new ScriptedDice([5, 5, 1, 1, ...Array(60).fill(1)]), log); assert(/vs 10\+ — overridden/.test(log[1].text)); assert(log.some(l => /EXPLODES/.test(l.text)));
});
test("Triple-strength myomer example (CR 205)", () => { const m = mech("uziel"); m.sys.walk = 7; m.sys.myomer = "TSM"; m.sys.heat.value = 9; deep([M.movement(m).walk, M.movement(m).run], [8, 12]); m.sys.heat.value = 10; deep([M.movement(m).walk, M.movement(m).run], [7, 11]); m.sys.heat.value = 0; eq(M.movement(m).run, 11); });

test("Movement costs and path finding (CR 46-49)", () => {
  const m = mech("uziel"), map = cells({ "5,4": { level: 2 }, "5,3": { level: 2, woods: 2 }, "6,5": { level: 0, woods: 2 } });
  eq(V.stepCost(map, m, h(5, 5), h(5, 4)).cost, 3); eq(V.stepCost(map, m, h(5, 4), h(5, 3)).cost, 3); eq(V.stepCost(map, m, h(5, 5), h(5, 6), { back: true }).cost, 1); eq(V.stepCost(cells({ "5,4": { level: 3 } }), m, h(5, 5), h(5, 4)), null);
  eq(V.stepCost(cells({ "5,4": { level: 0, depth: 1 } }), m, h(5, 5), h(5, 4)).cost, 3, "depth 1: base + water + level change"); eq(V.stepCost(cells({ "5,5": { level: 0, road: true }, "5,4": { level: 1, road: true, woods: 1 } }), m, h(5, 5), h(5, 4)).cost, 1, "road ignores terrain and one level");
  const r = V.reachable(open, m, { hex: h(5, 5), facing: 0 }, 5, { mode: "walk" }); eq(V.bestArrival(r, h(5, 0)).cost, 5); eq(V.bestArrival(r, h(5, 5), 3).cost, 3); assert(V.bestArrival(r, h(5, 7)).cost === 2, "walks backward");
  const run = V.reachable(open, m, { hex: h(5, 5), facing: 0 }, 5, { mode: "run" }); assert(V.bestArrival(run, h(5, 6)).cost > 1, "cannot run backward");
  const slow = V.reachable(cells({ "5,4": { level: 1, woods: 2 } }), m, { hex: h(5, 5), facing: 0 }, 2, { mode: "run" }); eq(V.bestArrival(slow, h(5, 4)).cost, 2, "minimum movement"); eq(V.tmmFor("run", 5), 2); eq(V.tmmFor("jump", 7), 4);
});
test("Backing up then advancing only counts the last leg (CR 63)", () => { const m = mech("uziel"), r = V.reachable(open, m, { hex: h(5, 5), facing: 0, dir: -1, hexes: 3 }, 2, { mode: "walk" }); eq(V.bestArrival(r, h(5, 3)).hexes, 2); });
test("Jumping: shortest path, height limit, leg jets under water (CR 50)", () => {
  const m = mech("uziel"); assert(V.jumpPath(open, m, h(5, 5), h(5, 1), 6)); eq(V.jumpPath(cells({ "5,3": { level: 5 } }), m, h(5, 5), h(5, 1), 4), null); assert(V.jumpPath(cells({ "5,3": { level: 4 } }), m, h(5, 5), h(5, 1), 4)); eq(V.jumpPath(cells({ "5,5": { level: 0, depth: 1 }, "5,3": { level: 4 } }), m, h(5, 5), h(5, 1), 4), null, "starts at level -1");
  const legs = M.itemsIn(m, "jumpjet", ["LL", "RL"]).size; eq(M.movement(m, 1).jump, 6 - legs); eq(M.movement(m, 2).jump, 0);
});
test("Unequal numbers tables (CR 41)", () => { const f = (L, W) => activationOrder(L, W); deep(f(10, 18).filter(x => x.side === "winner").map(x => x.n), [2, 2, 2, 2, 2, 2, 2, 2, 1, 1]); deep(f(5, 14).filter(x => x.side === "winner").map(x => x.n), [3, 3, 3, 3, 2]); deep(currentActivation(1, 3, 1, 1), { side: "winner", left: 2 }); eq(currentActivation(2, 2, 2, 2), null); });

test("MechWarrior archetypes reproduce their printed targets (MW 34, 48)", () => {
  const vet = { bld: 5, ref: 4, itn: 6, lrn: 4, cha: 5 }; deep(C.characteristics(vet), { athletic: 9, physical: 8, mental: 8, social: 7 }); deep(Object.values(vet).map(C.attributeSave), [8, 10, 6, 10, 8]);
  eq(C.skillTarget(vet, "Gunnery/'Mech", 4), 4); eq(C.skillTarget(vet, "Piloting/'Mech", 3), 5); eq(C.skillTarget(vet, "Leadership", 2), 5); eq(C.skillTarget(vet, "Tactics", 1), 7);
  const tech = { bld: 3, ref: 5, itn: 5, lrn: 6, cha: 3 }; deep(C.characteristics(tech), { athletic: 10, physical: 8, mental: 7, social: 10 }); eq(C.skillTarget(tech, "Engineering", 3), 4);
});
test("Skill, saving and untrained rolls (MW 10-11)", () => { eq(C.rollCheck(new ScriptedDice([6, 6]), 15).success, true); eq(C.rollCheck(new ScriptedDice([1, 1]), 2).success, false); eq(C.rollCheck(new ScriptedDice([1, 5, 4]), 9, "best").success, true); eq(C.rollCheck(new ScriptedDice([6, 5, 4]), 10, "untrained").success, false); eq(C.rollCheck(new ScriptedDice([1, 1, 6]), 2, "untrained").auto, "failure"); eq(C.rollCheck(new ScriptedDice([6, 6, 6]), 20, "untrained").auto, "success"); });
test("Character construction rules (MW 13-22)", () => {
  const d = C.newDraft(); d.points = { bld: 4, ref: 5, itn: 8, lrn: 4, cha: 3 }; deep(C.draftAttributes(d), { bld: 4, ref: 5, itn: 4, lrn: 4, cha: 3 });
  d.package = { type: "Advanced Academy", lists: ["BattleMech Pilot MOS"], choices: ["Gunnery/'Mech", "Piloting/'Mech", "Small Arms", "Medtech", "Technician/'Mech", "Survival"] }; eq(C.skillPointsSpent(d), 15); d.skills = { "Gunnery/'Mech": 4, "Perception": 1 }; eq(C.skillPointsSpent(d), 20); deep(C.validateDraft(d).errors, []);
  eq(C.validateDraft(d).mech, "Heavy"); d.skills["Tactics"] = 3; assert(C.validateDraft(d).errors.some(e => /Skill points/.test(e))); delete d.skills.Tactics; d.skills["Gunnery/'Mech"] = 5; assert(C.validateDraft(d).errors.some(e => /above Learn/.test(e)));
  d.priority.race = 1; assert(C.validateDraft(d).errors.some(e => /exactly once/.test(e))); eq(C.skillCost(8), 36);
  const c = C.newDraft(); c.priority = { race: 2, attributes: 3, skills: 4, advantages: 0, battlemech: 1 }; c.points = { bld: 5, ref: 5, itn: 8, lrn: 5, cha: 4 }; c.package = { type: "Primary Clan Warrior" }; const v = C.validateDraft(c); deep(v.errors, []); deep([v.attr.ref, v.attr.itn], [6, 5]); eq(C.skillTarget(v.attr, "Gunnery/'Mech", v.skills["Gunnery/'Mech"]), 3);
});
test("Condition monitor (MW 57)", () => { let s = C.applyWound(5, { lethal: 0, bruise: 0 }, 5, false); s = C.applyWound(5, s, 9, true); deep(s, { lethal: 5, bruise: 9 }); const c = C.condition(5, 5, 9); eq(c.name, "Fair"); eq(c.save, 5); eq(c.woundFactor, 1); deep(C.applyWound(5, s, 3, false), { lethal: 8, bruise: 6 }); eq(C.applyWound(5, { lethal: 0, bruise: 30 }, 10, true).lethal, 10); assert(C.condition(5, 30, 0).dead); });
test("Advancement costs (MW 51)", () => { eq(C.raiseSkillCost(3).ap, 3); eq(C.raiseAttributeCost("bld", 4), 40); eq(C.raiseAttributeCost("itn", 5), 100); eq(C.raiseEdgeCost(5), 50); });
test("2D6 odds", () => { eq(Math.round(chance2d6(7) * 36), 21); eq(chance2d6(13), 0); eq(chance2d6(2), 1); });

test("Stress: 400 random battles keep every record sheet sane", () => {
  let seed = 7; const rng = () => (seed = (seed * 48271) % 2147483647) / 2147483647, dice = new Dice(rng), names = ["rakshasa", "warhammer", "uziel", "shadowhawk", "hunchback", "madcat2"];
  for (let g = 0; g < 400; g++) {
    const a = mech(names[g % 6], { top: { hex: h(5, 8) } }), b = mech(names[(g + 1 + g % 5) % 6], { top: { hex: h(5, 4), facing: g % 6 } });
    for (let t = 0; t < 12 && !a.sys.status.destroyed && !b.sys.status.destroyed; t++) {
      for (const [x, y] of [[a, b], [b, a]]) { D.beginPhase(x); x.facing = x === a ? 0 : 3; }
      const plan = []; for (const [x, y] of [[a, b], [b, a]]) for (const w of x.items.filter(i => i.type === "mechWeapon")) { const c = computeAttack({ map: open, attacker: x, target: y, weapon: w }); if (!c.reason) plan.push([x, y, w, c]); }
      for (const [x, y, w, c] of plan) { const r = resolveAttack(x, y, { uid: w.uid, tn: c.tn, zone: c.zone, bracket: c.bracket, cover: c.cover, shots: 1 }, dice); x.sys.turn.heatWeapons += r.heat; }
      for (const x of [a, b]) { const log = []; D.endPhase(x, dice, log); resolveHeat(x, dice, log); D.endPhase(x, dice, log); x.sys.turn.heatWeapons = 0; x.sys.turn.heatOutside = 0; for (const l of T.LOCATIONS) { const L = x.sys.loc[l]; assert(L.armor >= 0 && L.is >= 0 && L.rear >= 0 && L.is <= L.isMax, `${x.name} ${l}`); } assert(x.sys.warrior.hits <= 6 && x.sys.heat.value >= 0); }
    }
  }
});
test("On-map results are cut down to what reads at a glance", async () => {
  const { brief, toSteps } = await import("../module/documents/fx.mjs");
  assert.deepEqual(brief([{ t: "hit", dice: [5, 4], text: "10 damage to Left Arm" }, { t: "armor", text: "Left Arm: 4 armor, 0 left" }, { t: "structure", text: "Left Arm: 6 internal structure, 2 left" }, { t: "roll", dice: [2, 2], text: "Critical check, Left Arm: 4 → none" }]).map(x => x.text), ["10 damage to Left Arm, 2 structure left", "Critical check, Left Arm: 4 → none"]);
  assert.equal(brief(Array.from({ length: 20 }, () => ({ text: "x" }))).length, 8);
  const s = toSteps([{ head: "a", lines: [] }, { head: "b", from: "1", to: "2", hit: true, roll: { dice: [3, 4], total: 7, sum: 7 }, tn: 6, lines: [] }]); assert.equal(s.length, 1); assert.deepEqual(s[0].roll, { dice: [3, 4], total: 7, tn: 6, hit: true });
});
