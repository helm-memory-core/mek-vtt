/** Movement costs, path finding and movement-triggered Piloting Skill Rolls (CR 42-53, 110-111). */
import { key, neighbor, distance, same, directionTo, DIRS } from "./hex.mjs";
import { LEGS, tmmFromHexes } from "./tables.mjs";
import { movement, hipOrLegDamage, gyroHits, heavyGyro, gyroDestroyed, actuator, locDown } from "./mech.mjs";

/** Cost and checks for stepping from one hex to an adjacent one on the ground. Returns null if illegal. */
export function stepCost(map, m, from, to, { back = false, mode = "walk" } = {}) {
  if (!map.has(to)) return null;
  const A = map.at(from), B = map.at(to);
  if (B.building || A.building) return null; // Building entry is resolved by hand (CR 132-134).
  const delta = map.ground(to) - map.ground(from), climb = Math.abs(delta), dir = directionTo(from, to), leads = (t, d) => t.road && (!t.exits || t.exits >> d & 1), road = leads(A, dir) && leads(B, (dir + 3) % 6);
  if (B.impassable && !road) return null;
  if (climb > (back || hipOrLegDamage(m) ? 1 : 2)) return null;
  if (back && (mode !== "walk" || (climb && hipOrLegDamage(m)))) return null;
  let cost = 1; const psr = [];
  if (road) cost += Math.max(0, climb - 1);
  else {
    cost += climb + (B.woods || 0) + (B.foliage ? 1 : 0) + (B.rough ? 1 : 0) + (B.rubble ? 1 : 0) + (B.swamp ? 1 : 0) + (B.unstable ? 1 : 0);
    if (B.depth === 1) cost += 1; else if (B.depth >= 2) cost += 2;
    if (B.rubble) psr.push({ why: "entered rubble", value: 0 });
    if (B.unstable) psr.push({ why: "entered unstable ground", value: 4 });
  }
  if (B.depth >= 1 && mode === "run") psr.push({ why: "ran into water", value: 0 });
  if (back && climb) psr.push({ why: "backward level change", value: 0 });
  return { cost, psr, delta };
}
/**
 * Dijkstra over (hex, facing). `blocked(hex)` -> "enemy" (cannot enter) | "friend" (cannot stop) | null.
 * `dirs`: 1 forward, -1 backward. Returns Map stateKey -> { hex, facing, cost, prev, step, hexes, dir }.
 */
export function reachable(map, m, start, budget, { mode = "walk", blocked = () => null, first = true, step = null, turn = 1, minimumAny = false, dirs = null } = {}) {
  const S = (h, f) => `${key(h)}|${f}`, best = new Map(), open = [];
  const s0 = { hex: start.hex, facing: start.facing, cost: 0, prev: null, step: null, hexes: start.hexes || 0, dir: start.dir || 0 };
  best.set(S(s0.hex, s0.facing), s0); open.push(s0);
  const push = n => {
    const k = S(n.hex, n.facing), old = best.get(k);
    if (!old || n.cost < old.cost || (n.cost === old.cost && n.hexes > old.hexes)) { best.set(k, n); open.push(n); }
  };
  while (open.length) {
    let i = 0; for (let j = 1; j < open.length; j++) if (open[j].cost < open[i].cost) i = j;
    const c = open.splice(i, 1)[0];
    if (best.get(S(c.hex, c.facing)) !== c) continue;
    if (c.prev && c.hexes > (start.hexes || 0) && blocked(c.hex) === "stop") continue; // Entering an enemy's hex ends the move (TW 57).
    if (c.cost + turn <= budget) for (const d of [-1, 1]) { const f = (c.facing + d + 6) % 6; push({ hex: c.hex, facing: f, cost: c.cost + turn, prev: c, step: { type: "turn", facing: f, cost: turn, psr: [] }, hexes: c.hexes, dir: c.dir }); }
    if (!step && gyroDestroyed(m)) continue;
    for (const dir of dirs ?? (mode === "walk" ? [1, -1] : [1])) {
      const to = neighbor(c.hex, dir === 1 ? c.facing : c.facing + 3), st = (step ?? stepCost)(map, m, c.hex, to, { back: dir === -1, mode });
      if (!st || ["enemy", "enter"].includes(blocked(to))) continue;
      // Minimum movement: one hex straight ahead for a full turn's running (CR 49).
      const minimum = first && (minimumAny ? c.cost === 0 && c.hexes === (start.hexes || 0) : mode === "run" && c.prev === null) && dir === 1 && st.cost > budget && budget >= 1;
      const cost = minimum ? budget : c.cost + st.cost;
      if (cost > budget) continue;
      push({ hex: to, facing: c.facing, cost, prev: c, dir, hexes: (c.dir && c.dir !== dir ? 0 : c.hexes) + 1, step: { type: dir === 1 ? "forward" : "back", hex: to, facing: c.facing, cost: st.cost, psr: st.psr, minimum } });
    }
  }
  return best;
}
export function pathTo(node) { const out = []; for (let n = node; n?.prev; n = n.prev) out.unshift(n.step); return out; }
/** Cheapest arrival at a hex, optionally in a particular facing. */
export function bestArrival(best, hex, facing = null) {
  let r = null; for (const n of best.values()) if (same(n.hex, hex) && (facing === null || n.facing === facing) && (!r || n.cost < r.cost)) r = n; return r;
}
/** Can the 'Mech jump there? A legal shortest path must exist (CR 50-51). */
export function jumpPath(map, m, from, to, jump) {
  const n = Math.max(1, distance(from, to)); if (n > jump || !map.has(to) || map.at(to).impassable) return null;
  const max = map.ground(from) + jump;
  if (same(from, to)) return [from];
  const walk = h => {
    if (same(h, to)) return [h];
    for (let d = 0; d < 6; d++) { const x = neighbor(h, d); if (distance(x, to) !== distance(h, to) - 1) continue; const c = map.at(x), top = (c.level || 0) + (c.building || 0); if (top > max) continue; const r = walk(x); if (r) return [h, ...r]; }
    return null;
  };
  const p = walk(from); return p ? p.slice(1) : null;
}
/** PSRs owed at the end of movement because of existing damage (CR 111). One roll per damaged leg. */
export function endOfMovePSR(m, mode, hexes) {
  const out = [], g = gyroHits(m) > 0;
  if (mode === "jump") {
    if (g) out.push({ why: "jumped with gyro damage", value: heavyGyro(m) ? 2 - gyroHits(m) : 0 });
    for (const l of LEGS) if (locDown(m, l)) out.push({ why: "jumped with a leg destroyed", value: 0 }); else if (["hip", "upperleg", "lowerleg", "foot"].some(a => actuator(m, l, a) === "destroyed")) out.push({ why: `jumped on a damaged leg (${l})`, value: 0 });
  } else if (mode === "run" && hexes >= 1) {
    if (g && !heavyGyro(m)) out.push({ why: "ran with gyro damage", value: 0 });
    for (const l of LEGS) if (locDown(m, l)) out.push({ why: "ran with a leg destroyed", value: 0 }); else if (actuator(m, l, "hip") === "destroyed") out.push({ why: `ran on a damaged hip (${l})`, value: 0 });
  }
  return out;
}
export const tmmFor = (mode, hexes) => mode === "stand" || !mode ? 0 : tmmFromHexes(hexes) + (mode === "jump" ? 1 : 0);
/** The hex a unit is shoved into when attacked from `from`. */
export function displacementHex(from, target) { const d = directionTo(from, target); return d < 0 ? null : neighbor(target, d); }
export { movement, DIRS };
