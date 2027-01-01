/** Shared by the ground movement planners: one search that walks first and runs beyond that, turning, and the MP track. */
import * as V from "../rules/movement.mjs"; import { key, same, bearing } from "../rules/hex.mjs";

export const FACES = ["N", "NE", "SE", "S", "SW", "NW"];
/**
 * Every hex in reach. Anything within walking MP is a walk; farther than that is a run. Going backward is never a run (CR 42-43, TW 48).
 * Returns a Map whose nodes carry `mode`.
 */
export function groundSearch(map, m, node, { walk, run, spent = 0, reverse = false, backed = false, blocked, step = null, turn = 1, minimumAny = false, asRun = false }) {
  const used = spent + node.cost, fresh = used === 0, canRun = run > walk && !reverse && !backed && !asRun, out = new Map(), dirs = reverse ? [-1] : [1], start = { ...node, cost: 0, prev: null };
  const pass = (limit, mode, first) => { for (const [k, n] of V.reachable(map, m, start, limit - used, { mode, blocked, step, turn, minimumAny, first, dirs })) if (!out.has(k)) out.set(k, Object.assign(n, { mode })); };
  if (used <= walk) pass(walk, asRun ? "run" : "walk", fresh && !canRun); if (canRun) pass(run, "run", fresh); return out;
}
/** Cheapest way into a hex: walking if it can, running if it must. */
export function arrival(search, h) { let r = null; for (const n of search.values()) if (same(n.hex, h) && (!r || (n.mode === r.mode ? n.cost < r.cost : n.mode === "walk"))) r = n; return r; }
/** Map highlights, one per hex. */
export function fills(search, node, canStop, colors) {
  const seen = new Map(); for (const n of search.values()) { const k = key(n.hex), o = seen.get(k); if (!o || (n.mode === o.mode ? n.cost < o.cost : n.mode === "walk")) seen.set(k, n); }
  return [...seen.values()].filter(n => !same(n.hex, node.hex) && canStop(n.hex)).map(n => ({ hex: n.hex, color: colors[n.mode], alpha: 0.3, label: n.cost + node.cost }));
}
/** Hexsides between two facings, and which way is shorter. A half turn goes right. */
export const turnsTo = (from, to) => { const d = (to - from + 6) % 6; return d <= 3 ? { n: d, dir: 1 } : { n: 6 - d, dir: -1 }; };
/** Buttons for the six facings with what each costs. `free` when turning costs nothing. */
export const compass = (facing, left, { free = false, off = false } = {}) => FACES.map((name, i) => { const n = turnsTo(facing, i).n; return { i, name, on: i === facing, cost: free || !n ? "" : n, deg: i * 60, disabled: off || (!free && n > left) }; });
/** One pip per MP: walking MP first, then the extra for running. */
export const pips = (walk, run, used) => Array.from({ length: Math.max(walk, run) }, (_, i) => ({ used: i < used, run: i >= walk }));
/** Direction from one hex toward another, for shift-click facing. */
export function toward(from, h) { if (same(from, h)) return null; return Math.round(bearing(from, h) / 60 + 6) % 6; }
