/**
 * Flat-top hex geometry. Offsets are {col,row}, zero-based, with odd columns shifted half a hex down:
 * this is BattleTech's mapsheet layout and Foundry's "Hexagonal Columns - Odd" grid.
 * Facings/directions run clockwise: 0=N 1=NE 2=SE 3=S 4=SW 5=NW.
 */
export const DIRS = [[0, -1], [1, -1], [1, 0], [0, 1], [-1, 1], [-1, 0]];
export const DIR_NAMES = ["N", "NE", "SE", "S", "SW", "NW"];
const S3 = Math.sqrt(3), EPS = 1e-6;
export const key = h => `${h.col},${h.row}`;
export const fromKey = k => { const [col, row] = k.split(",").map(Number); return { col, row }; };
export const same = (a, b) => a.col === b.col && a.row === b.row;
export function toAxial({ col, row }) { return { q: col, r: row - (col - (col & 1)) / 2 }; }
export function toOffset({ q, r }) { return { col: q, row: r + (q - (q & 1)) / 2 }; }
export function distance(a, b) {
  const A = toAxial(a), B = toAxial(b), dq = A.q - B.q, dr = A.r - B.r;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}
export function neighbor(h, dir) { const a = toAxial(h), d = DIRS[((dir % 6) + 6) % 6]; return toOffset({ q: a.q + d[0], r: a.r + d[1] }); }
export function directionTo(a, b) { for (let d = 0; d < 6; d++) if (same(neighbor(a, d), b)) return d; return -1; }
export function center(h) { const { q, r } = toAxial(h); return { x: 1.5 * q, y: S3 * (r + q / 2) }; }
/** Clockwise bearing in degrees from north. */
export function bearing(a, b) {
  const p = center(a), t = center(b);
  return (Math.atan2(t.x - p.x, p.y - t.y) * 180 / Math.PI + 360) % 360;
}
/** Angle in (-180,180] of `b` relative to a unit at `a` with the given facing. */
export function relativeAngle(a, facing, b) {
  let x = (bearing(a, b) - facing * 60) % 360;
  if (x > 180 + EPS) x -= 360; if (x <= -180 + EPS) x += 360;
  return x;
}
/** Length of the segment p->t inside hex h, in units where hex radius is 1. */
function clip(p, t, h) {
  const c = center(h), dx = t.x - p.x, dy = t.y - p.y;
  let lo = 0, hi = 1;
  for (let k = 0; k < 6; k++) {
    const a = k * Math.PI / 3, nx = Math.sin(a), ny = -Math.cos(a);
    const den = nx * dx + ny * dy, num = S3 / 2 - EPS - (nx * (p.x - c.x) + ny * (p.y - c.y));
    if (Math.abs(den) < 1e-12) { if (num < 0) return null; }
    else if (den > 0) hi = Math.min(hi, num / den);
    else lo = Math.max(lo, num / den);
    if (lo > hi) return null;
  }
  return { t: (lo + hi) / 2, len: (hi - lo) * Math.hypot(dx, dy) };
}
/**
 * Hexes a line of sight crosses between a and b, exclusive of both (CR 56).
 * When the line runs exactly along a hexside the two candidate paths differ; both are returned.
 * @returns {{left:object[], right:object[], split:boolean}}
 */
export function losPaths(a, b) {
  const n = distance(a, b);
  if (n <= 1) return { left: [], right: [], split: false };
  const p = center(a), t = center(b), ux = t.x - p.x, uy = t.y - p.y, L = Math.hypot(ux, uy);
  const A = toAxial(a), B = toAxial(b), seen = new Map();
  // Candidate hexes: everything within one hex of the interpolated line.
  for (let i = 0; i <= n; i++) {
    const q = A.q + (B.q - A.q) * i / n, r = A.r + (B.r - A.r) * i / n;
    for (let dq = -1; dq <= 1; dq++) for (let dr = -1; dr <= 1; dr++) {
      const h = toOffset({ q: Math.round(q) + dq, r: Math.round(r) + dr });
      seen.set(key(h), h);
    }
  }
  const mid = [], lefts = [], rights = [];
  for (const h of seen.values()) {
    if (same(h, a) || same(h, b)) continue;
    const c = center(h), cross = (ux * (c.y - p.y) - uy * (c.x - p.x)) / L, along = (ux * (c.x - p.x) + uy * (c.y - p.y)) / L;
    if (along <= 0 || along >= L) continue;
    if (Math.abs(Math.abs(cross) - S3 / 2) < 1e-4) {
      // Center sits one apothem from the line: the line runs along this hex's side only if it is parallel to it.
      const ang = (bearing(a, b) + 360) % 60;
      if (Math.abs(ang - 30) < 1e-4) { (cross < 0 ? lefts : rights).push({ h, t: along }); continue; }
    }
    const s = clip(p, t, h);
    if (s && s.len > 1e-3) mid.push({ h, t: s.t * L });
  }
  const order = l => l.sort((x, y) => x.t - y.t).map(x => x.h);
  return { left: order([...mid, ...lefts]), right: order([...mid, ...rights]), split: lefts.length > 0 };
}
/** Hexside (0-5) of `target` that the LOS enters through, given the chosen path. */
export function entrySide(attacker, target, path) {
  const last = path.length ? path[path.length - 1] : attacker;
  const d = directionTo(target, last);
  if (d >= 0) return d;
  return Math.round(bearing(target, attacker) / 60) % 6;
}
/** Attack Direction Diagram, CR 73. */
export function hitZone(side, facing) { return ["front", "front", "right", "rear", "left", "front"][(side - facing + 6) % 6]; }
/** Firing Arcs Diagram, CR 60. `twist` is -1 (left), 0 or 1 (right). */
export function firingArc(from, facing, to, twist = 0) {
  const a = relativeAngle(from, facing + twist, to);
  if (Math.abs(a) <= 60 + 1e-4) return "forward";
  if (a > 0 && a <= 120 + 1e-4) return "right";
  if (a < 0 && a >= -120 - 1e-4) return "left";
  return "rear";
}
/** All hexes within `n` of h. */
export function within(h, n) {
  const a = toAxial(h), out = [];
  for (let dq = -n; dq <= n; dq++) for (let dr = Math.max(-n, -dq - n); dr <= Math.min(n, -dq + n); dr++) out.push(toOffset({ q: a.q + dq, r: a.r + dr }));
  return out;
}
/** Printed mapsheet number, e.g. 0403. */
export const label = h => `${String(h.col + 1).padStart(2, "0")}${String(h.row + 1).padStart(2, "0")}`;
