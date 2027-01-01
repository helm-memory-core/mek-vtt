/**
 * Map model and line of sight. A map is a Map of "col,row" -> terrain:
 * { level, depth, woods:0|1|2, foliage, rough, rubble, road, building (height in levels), swamp, unstable, impassable,
 *   exits (six-bit mask of the directions a road leaves by, bit 0 = north; absent means every direction) }
 */
import { key, distance, losPaths, entrySide, same } from "./hex.mjs";
export const CLEAR = Object.freeze({ level: 0 });
export class HexMap {
  constructor({ cols = Infinity, rows = Infinity, cells = {} } = {}) { this.cols = cols; this.rows = rows; this.cells = cells; }
  at(h) { return this.cells[key(h)] ?? CLEAR; }
  has(h) { return h.col >= 0 && h.row >= 0 && h.col < this.cols && h.row < this.rows; }
  /** Level a unit's feet stand on: water depth counts below the surface level. */
  ground(h) { const t = this.at(h); return (t.level || 0) - (t.depth || 0); }
}
export const unitHeight = u => u.prone ? 1 : 2;
/** `u` may also carry h (height), elev (height off the ground) and surface (rides on water) for units that are not 'Mechs. */
export const losLevel = (map, u) => (u.surface ? map.at(u.hex).level || 0 : map.ground(u.hex)) + (u.elev || 0) + (u.h ?? unitHeight(u));
export function submerged(map, u) { if (u.surface || u.elev > 0) return false; const d = map.at(u.hex).depth || 0; return d >= 2 || (d >= 1 && (!!u.prone || u.h === 1)); }

/** Effect of one intervening hex: {blocks, points, kind} (CR 57-58). */
function hexEffect(map, h, aLvl, tLvl, adjA, adjT) {
  const t = map.at(h), base = t.level || 0;
  const intervenes = top => (top >= aLvl && top >= tLvl) || (adjA && top >= aLvl) || (adjT && top >= tLvl);
  if (intervenes(base)) return { blocks: true, points: 0, kind: `Level ${base} hill` };
  if (t.building && intervenes(base + t.building)) return { blocks: true, points: 0, kind: "building" };
  if (t.woods && intervenes(base + 2)) return { blocks: false, points: t.woods, kind: t.woods === 2 ? "heavy woods" : "light woods" };
  if (t.foliage && intervenes(base + 1)) return { blocks: false, points: 1, kind: "foliage" };
  return null;
}
function evaluate(map, a, t, path) {
  const aLvl = losLevel(map, a), tLvl = losLevel(map, t), list = [];
  let points = 0, blocked = false;
  for (const h of path) {
    const e = hexEffect(map, h, aLvl, tLvl, distance(h, a.hex) === 1, distance(h, t.hex) === 1);
    if (!e) continue;
    list.push({ hex: h, ...e }); points += e.points; blocked ||= e.blocks;
  }
  return { blocked: blocked || points >= 3, points, list };
}
/** Partial cover for `t` from `a` along the chosen path (CR 66). */
export function partialCover(map, a, t, path) {
  if (t.prone || t.h === 1) return null; // Only standing 'Mechs are tall enough to use cover.
  if ((map.at(t.hex).depth || 0) === 1) return "water";
  if (losLevel(map, a) > losLevel(map, t)) return null;
  const adj = path.filter(h => distance(h, t.hex) === 1);
  const g = map.ground(t.hex);
  for (const h of adj) { const c = map.at(h); if ((c.level || 0) + (c.building || 0) === g + 1) return c.building ? "building" : "hill"; }
  return null;
}
/**
 * Full line-of-sight report between two units {hex, prone}.
 * On a split line the target's controller chooses; `side` may be "left"/"right", otherwise the path worst for the attacker is used.
 */
export function lineOfSight(map, a, t, side = null) {
  const range = distance(a.hex, t.hex), paths = losPaths(a.hex, t.hex);
  const build = (name) => {
    const path = paths[name], e = range <= 1 ? { blocked: false, points: 0, list: [] } : evaluate(map, a, t, path);
    return { side: name, path, ...e, cover: partialCover(map, a, t, path), attackerCover: partialCover(map, t, a, [...path].reverse()), entry: entrySide(a.hex, t.hex, path) };
  };
  let best = build("left");
  if (paths.split) {
    const r = build("right"), score = e => (e.blocked ? 100 : 0) + e.points + (e.cover ? 1 : 0);
    if (side === "right" || (side !== "left" && score(r) > score(best))) best = r;
  }
  const sa = submerged(map, a), st = submerged(map, t);
  let waterline = null;
  if (sa !== st) {
    const other = sa ? t : a;
    waterline = (map.at(other.hex).depth || 0) === 1 ? "partial" : "blocked";
  }
  return { range, split: paths.split, waterline, underwater: sa && st, sameHex: same(a.hex, t.hex), ...best };
}
/** Terrain modifier for the hex the target stands in (CR 66). */
export function targetTerrain(map, t) {
  const c = map.at(t.hex), up = t.elev || 0;
  if (c.woods && up < 2) return { value: c.woods, label: c.woods === 2 ? "Target in heavy woods" : "Target in light woods" };
  if (c.foliage && (t.prone || t.h === 1) && !up) return { value: 1, label: t.h === 1 ? "Hidden by foliage" : "Prone in foliage" };
  return null;
}
