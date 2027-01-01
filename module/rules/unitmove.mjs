/** Ground movement for vehicles, infantry and ProtoMechs (TW 48-68). */
import { neighbor, distance, directionTo, same } from "./hex.mjs"; import * as U from "./units.mjs"; import { drivingRoll, hit, motiveRoll, slips, flies, crash, canLand } from "./vehicle.mjs"; import { mechanized, isPlatoon } from "./infantry.mjs"; import { groupings, destroy } from "./damage.mjs";
/** Height of the surface a unit moves on: the water for boats and hovercraft, the bottom for walkers. */
export const surface = (map, m, h) => U.onSurface(m) ? map.at(h).level || 0 : map.ground(h);
const paved = c => !!c.road, leads = (t, d) => t.road && (!t.exits || t.exits >> d & 1);
/** Top of whatever stands in a hex, in absolute levels. */
export const clearance = c => (c.level || 0) + (c.woods ? 2 : c.building || (c.foliage ? 1 : 0));
export const flying = m => m.kind === "vehicle" && (m.sys.elevation || 0) > 0;
/**
 * Cost to enter an adjacent hex, or null if the unit may not. `abs` is a flying VTOL's absolute height.
 * Prohibited terrain and costs: Movement Costs Table, TW 52. Terrain the Core Rulebook adds (foliage, swamp, unstable) costs +1.
 */
export function unitStep(map, m, from, to, { back = false, mode = "walk", abs = null } = {}) {
  if (!map.has(to)) return null; const A = map.at(from), B = map.at(to), s = m.sys, k = m.kind, mot = s.motive;
  if (k === "vehicle" && mot === "vtol") return abs !== null && abs > clearance(B) ? { cost: 1, psr: [], delta: 0 } : null;
  const dir = directionTo(from, to), road = leads(A, dir) && leads(B, (dir + 3) % 6), delta = surface(map, m, to) - surface(map, m, from), climb = Math.abs(delta), deep = B.depth || 0; if (B.impassable && !road) return null; if (B.building || A.building) return null;
  if (k === "vehicle" && mot === "wige" && s.elevation > 0) return back || delta > 1 || (B.woods && !road) ? null : { cost: 1, psr: [], delta };
  if (back && (climb || mode !== "walk")) return null; const extra = road ? 0 : (B.foliage ? 1 : 0) + (B.swamp ? 1 : 0) + (B.unstable ? 1 : 0), broken = road ? 0 : (B.rough ? 1 : 0) + (B.rubble ? 1 : 0);
  if (k === "protomech") { if (climb > 1) return null; return { cost: 1 + climb + (road ? 0 : (B.woods || 0) + broken + extra + (deep >= 2 ? 3 : deep ? 1 : 0)), psr: [], delta }; }
  if (climb > 1) return null; const type = k === "infantry" ? (mechanized(m) ? mot : "foot") : mot, level = climb * 2;
  if (type === "foot") { if (deep && !(s.umu > 0)) return null; if (deep) return { cost: 1, psr: [], delta }; return { cost: (road || B.woods !== 2 ? 1 : 2) + broken + extra + level, psr: [], delta }; }
  if (["naval", "hydrofoil", "submarine"].includes(type)) return deep ? { cost: 1, psr: [], delta } : null; if (deep) return ["hover", "wige"].includes(type) ? { cost: 1, psr: [], delta } : null;
  if (!road) { if (B.woods && (type !== "tracked" || B.woods === 2)) return null; if (broken && type === "wheeled") return null; } return { cost: 1 + (road ? 0 : B.woods || 0) + broken + extra + level, psr: [], delta };
}
/** May the unit stand here after a jump, a mount or a landing? */
export function mayStand(map, m, h) {
  const c = map.at(h); if (!map.has(h) || c.impassable || c.building) return false; if (m.kind === "protomech") return true; if (m.kind === "infantry" && mechanized(m)) return (m.sys.motive === "hover" || !c.depth) && !(c.woods && (m.sys.motive !== "tracked" || c.woods === 2)); if (m.kind === "infantry") return !c.depth || m.sys.umu > 0;
  const type = m.sys.motive; if (["naval", "hydrofoil", "submarine"].includes(type)) return !!c.depth; if (c.depth && !["hover", "wige", "vtol"].includes(type)) return false; return !(c.woods && (type !== "tracked" || c.woods === 2)) && !((c.rough || c.rubble) && type === "wheeled");
}
/** Facing changes cost infantry nothing (TW 52). */
export const turnCost = m => U.isInfantry(m) ? 0 : 1;
export function setElevation(m, map, abs) { m.sys.elevation = Math.max(0, abs - (map.at(m.hex).level || 0)); }

/* ------------------------------ Losing control ------------------------------ */
export const skidMod = n => n <= 2 ? -1 : n <= 4 ? 0 : n <= 7 ? 1 : n <= 10 ? 2 : n <= 17 ? 4 : n <= 24 ? 5 : 6;
/** Does entering a new hex after turning need a driving roll? (TW 62, 67) */
export function needsControl(m, mode, map, from) { return m.kind === "vehicle" && mode === "run" && (slips(m) ? (flies(m) ? m.sys.elevation > 0 : true) : !["naval", "hydrofoil", "submarine"].includes(m.sys.motive) && paved(map.at(from))) ? (slips(m) ? { why: "sideslip", mods: [] } : { why: "skid", ground: true }) : null; }
/**
 * Slide the vehicle after a failed roll. Returns the hexes crossed. `occupied(hex)` names a unit in the way.
 * Collisions with units are left to the players: the rules offer dodges and unintentional charges (TW 63).
 */
export function slide(m, map, dir, hexes, margin, ground, dice, log, occupied) {
  const T = m.sys.tonnage, trail = [], base = Math.ceil(T / 10); let left = ground ? Math.ceil(hexes / 2) : Math.min(margin, Math.max(0, hexes - 1)), dmg = ground ? base : 0, abs = (map.at(m.hex).level || 0) + (m.sys.elevation || 0); log.push({ t: "fall", text: `${m.name} ${ground ? "SKIDS" : "SIDESLIPS"} ${left} hex${left === 1 ? "" : "es"}` });
  const f = dice.d6(), zone = ["front", "right", "right", "rear", "left", "left"][f - 1]; let stop = false;
  while (left > 0 && !stop) {
    const to = neighbor(m.hex, dir); if (!map.has(to)) { log.push({ t: "note", text: "Stops at the edge of the map" }); break; } const B = map.at(to), rise = surface(map, m, to) - surface(map, m, m.hex), who = occupied(to);
    if (flying(m)) { if (m.sys.motive === "vtol" ? abs <= clearance(B) : rise > 1 || B.woods) { m.hex = to; trail.push(to); m.sys.turn.hexes++; if (B.building) { log.push({ t: "note", text: "Hits a building: resolve as a charge (TW 68)" }); } crash(m, dice, log); return trail; } if (who) { log.push({ t: "note", text: `Path crosses ${who}: resolve any collision by hand (TW 67)` }); } }
    else {
      if (rise > 0) { log.push({ t: "note", text: "Hits rising ground" }); dmg += Math.ceil(T / 20); break; } if (B.building || who) { log.push({ t: "note", text: `Stops short of ${who || "a building"}: resolve the collision by hand (TW 63)` }); break; }
      if (B.depth && !["hover", "wige"].includes(m.sys.motive)) { m.hex = to; trail.push(to); return destroy(m, "slid into deep water", log), trail; } if (!mayStand(map, m, to)) { m.hex = to; trail.push(to); m.sys.turn.hexes++; m.sys.dmg.immobile = true; log.push({ t: "crit", text: "Slams into prohibited terrain and is IMMOBILIZED" }); dmg += Math.ceil(T / 5); break; }
      if (rise < -1) { log.push({ t: "fall", text: `Drops ${-rise} levels` }); dmg += base * (-rise + 1); stop = true; } else if (ground) dmg += Math.ceil(base / 2); left -= (B.woods || 0) + (B.rough ? 1 : 0) + (B.rubble ? 1 : 0);
    }
    m.hex = to; trail.push(to); m.sys.turn.hexes++; left--; if (m.sys.motive === "vtol") setElevation(m, map, abs);
  }
  if (dmg > 0) { log.push({ t: "fall", text: `${dmg} damage to the ${zone}` }); for (const g of groupings(dmg)) if (!m.sys.status.destroyed) hit(m, g, zone, dice, log, { weaponDamage: false }); } if (ground && !m.sys.status.destroyed) motiveRoll(m, zone, dice, log); if (ground) m.sys.turn.skid = true; return trail;
}
/** Close out a flyer's move: WiGEs need five hexes to stay up, and landing needs clear ground (TW 55). */
export function settle(m, dice, log) {
  if (m.kind !== "vehicle" || !flies(m) || m.sys.status.destroyed) return; const t = m.sys.turn; if (m.sys.motive === "wige" && m.sys.elevation > 0) { m.sys.elevation = 1; if (t.hexes < 5 && !t.tookOff) { if (canLand(m)) { m.sys.elevation = 0; log.push({ t: "note", text: "Moved fewer than 5 hexes and lands" }); } else crash(m, dice, log); } }
}
/**
 * How other units limit movement (TW 57). "enter": cannot go in. "stop": may go in but no further. "full": may pass, not stay.
 * `list` holds working units; stacking counts two a side, one 'Mech in all.
 */
export function stacking(m, h, list) {
  const e = U.losUnit(m).elev || 0, here = list.filter(x => x.id !== m.id && !x.sys.status.destroyed && !U.aboard(x) && x.kind !== "aero" && same(x.hex, h) && (U.isMech(m) || U.isMech(x) || (U.losUnit(x).elev || 0) === e) && !(U.losUnit(x).elev >= 2 && !e) && !(e >= 2 && !(U.losUnit(x).elev || 0))); if (!here.length) return null;
  const foes = here.filter(x => x.side !== m.side), pals = here.filter(x => x.side === m.side), mechHere = here.some(U.isMech); if (U.isMech(m) && foes.some(x => U.isMech(x) && !x.immobileNow)) return "enter"; if (U.isMech(m) && mechHere) return "full"; if (pals.length >= 2) return "full"; if (foes.some(x => !U.isInfantry(x)) || (foes.length && !U.isMech(m))) return "stop"; return null;
}
export { drivingRoll, distance, isPlatoon };
