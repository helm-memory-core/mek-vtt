/**
 * Derived state of a BattleMech. A "mech" here is a plain object:
 * { id, name, sys: <actor system data>, items: [{uid, name, type, sys}], hex, facing, depth }
 * so the same code runs in Foundry and in the unit tests.
 */
import { LOCATIONS, TORSOS, ARMS, LEGS, HEAT_MP, HEAT_FIRE, heatStep } from "./tables.mjs";
import * as U from "./units.mjs";
export const INERT = new Set(["empty", "structure", "armor", "case", "tsm"]);
export const locGone = (m, loc) => { const L = m.sys.loc[loc]; return L.is <= 0 || !!L.gone; };
export const locDown = (m, loc) => locGone(m, loc) || !!m.sys.loc[loc].breached;
export function slots(m, loc) { return m.sys.crits?.[loc] ?? []; }
export function eachSlot(m, fn) { for (const loc of LOCATIONS) slots(m, loc).forEach((s, i) => fn(s, loc, i)); }
export const slotDown = (m, loc, s) => !!s.hit || locDown(m, loc);
export function countDown(m, type, locs = LOCATIONS) { let n = 0; for (const l of locs) for (const s of slots(m, l)) if (s.type === type && slotDown(m, l, s)) n++; return n; }
export function countHit(m, type, locs = LOCATIONS) { let n = 0; for (const l of locs) for (const s of slots(m, l)) if (s.type === type && s.hit) n++; return n; }
/** Is an actuator present and working? Returns "ok" | "destroyed" | "missing". */
export function actuator(m, loc, type) {
  if (locDown(m, loc)) return "destroyed";
  const s = slots(m, loc).find(x => x.type === type);
  return !s ? "missing" : s.hit ? "destroyed" : "ok";
}
/** Components grouped by uid: number of distinct items of `type` that are out of action. */
export function brokenItems(m, type, locs = LOCATIONS) {
  const set = new Set();
  for (const l of locs) for (const s of slots(m, l)) if (s.type === type && slotDown(m, l, s)) set.add(s.uid || `${l}`);
  return set;
}
export function itemsIn(m, type, locs = LOCATIONS) { const set = new Set(); for (const l of locs) for (const s of slots(m, l)) if (s.type === type) set.add(s.uid); return set; }

export const engineHits = m => countDown(m, "engine");
export const sensorHits = m => !U.isMech(m) ? 0 : countHit(m, "sensors");
export function gyroHits(m) { return countHit(m, "gyro"); }
export const heavyGyro = m => m.sys.gyro === "Heavy-Duty";
export function gyroDestroyed(m) { return gyroHits(m) >= (heavyGyro(m) ? 4 : 2) || m.sys.loc.CT.breached === true; }
export const lifeSupportOut = m => countHit(m, "lifesupport") > 0;
export const legsLost = m => LEGS.filter(l => locDown(m, l)).length;
export const armsLost = m => ARMS.filter(l => locDown(m, l)).length;
export const unconscious = m => !!m.sys.warrior.unconscious;
export const isDestroyed = m => !!m.sys.status.destroyed;
export const hasTSM = m => m.sys.myomer === "TSM";
export const tsmActive = m => hasTSM(m) && m.sys.heat.value >= 9;

/** Movement allowances, CR 44-45, 50, 90, 99, 104. */
export function movement(m, depth = m.depth ?? 0) {
  if (!U.isMech(m)) return U.movement(m);
  const s = m.sys, lost = legsLost(m);
  let walk;
  if (lost >= 2) walk = 0;
  else if (lost === 1) walk = Math.min(1, s.walk);
  else {
    let hits = 0;
    for (const l of LEGS) for (const t of ["hip", "upperleg", "lowerleg", "foot"]) if (actuator(m, l, t) === "destroyed") hits++;
    walk = Math.max(Math.min(1, s.walk), s.walk - hits);
  }
  if ((m.riders ?? []).some(r => r.sys.status.carriedBy === m.id && !m.sys.omni)) walk = Math.max(0, walk - 1); // Clamped-on battle armor (TW 227)
  const damagedWalk = walk;
  if (walk > 0 || lost < 2) { if (tsmActive(m)) walk += 2; walk = Math.max(0, walk - heatStep(HEAT_MP, s.heat.value)); }
  const run = Math.ceil(walk * 1.5);
  let jump = 0;
  if (s.jump > 0 && !s.status.prone && depth < 2) {
    const locs = depth === 1 ? LOCATIONS.filter(l => !LEGS.includes(l)) : LOCATIONS;
    const all = itemsIn(m, "jumpjet", locs), down = brokenItems(m, "jumpjet", locs);
    jump = itemsIn(m, "jumpjet").size ? Math.min(s.jump, all.size - down.size) : s.jump;
  }
  return { walk, run, jump, damagedWalk };
}
/** CR 49. Heat and equipment never make a 'Mech immobile; damage, shutdown and unconsciousness do. */
export function isImmobile(m) {
  if (!U.isMech(m)) return U.isImmobile(m);
  if (isDestroyed(m) || m.sys.status.shutdown || unconscious(m)) return true;
  const mv = movement(m);
  if (gyroDestroyed(m)) return mv.damagedWalk === 0;
  return mv.damagedWalk === 0 && (m.sys.status.prone || mv.jump === 0);
}
export const hipOrLegDamage = m => U.isMech(m) && LEGS.some(l => locDown(m, l) || actuator(m, l, "hip") === "destroyed");
export function canStand(m) {
  if (gyroDestroyed(m) || isImmobile(m)) return false;
  const L = legsLost(m); return !(L >= 2 || (L === 1 && armsLost(m) >= 2));
}

/** Persistent Piloting Skill Roll modifiers (Special Cases / Preexisting Damage, CR 111). */
export function psrModifiers(m) {
  const out = [], g = gyroHits(m);
  if (heavyGyro(m)) { if (g) out.push({ label: "Heavy-duty gyro hits", value: g }); }
  else if (g) out.push({ label: "Gyro hit", value: 2 });
  for (const l of LEGS) {
    if (locDown(m, l)) out.push({ label: `${l} destroyed`, value: 4 });
    else for (const t of ["hip", "upperleg", "lowerleg"]) if (actuator(m, l, t) === "destroyed") out.push({ label: `${l} ${t === "hip" ? "hip" : t === "upperleg" ? "upper leg" : "lower leg"}`, value: 1 });
  }
  if (/hardened/i.test(m.sys.armorType || "")) out.push({ label: "Hardened armor", value: 1 });
  return out;
}
/** Weapons whose slots are intact enough to fire. Autocannons survive their first critical (CR 183). */
export function weaponStatus(m, uid) {
  if (!U.isMech(m)) return U.weaponStatus(m, uid);
  let n = 0, total = 0, down = false, loc = null;
  eachSlot(m, (s, l) => { if (s.uid !== uid) return; total++; loc ??= l; if (locDown(m, l)) down = true; n += s.hit ? (s.hits || 1) : 0; });
  const it = m.items.find(i => i.uid === uid);
  const need = it?.sys.autocannon ? 2 : 1;
  return { destroyed: down || n >= need, damaged: n > 0 && n < need, loc: it?.sys.location || loc, slots: total };
}
export function ammoStatus(m, uid) {
  if (!U.isMech(m)) return true;
  let ok = true; eachSlot(m, (s, l) => { if (s.uid === uid && slotDown(m, l, s)) ok = false; }); return ok;
}
export const hasEquipment = (m, kind) => m.items.some(i => i.type === "mechEquipment" && i.sys.kind === kind && !weaponStatus(m, i.uid).destroyed);
export function gunnery(m) { return m.sys.warrior.gunnery; }
export function piloting(m) { return m.sys.warrior.piloting; }
export const heatToHit = m => !U.isMech(m) ? 0 : heatStep(HEAT_FIRE, m.sys.heat.value);
/** Can the arms be reversed? CR 62: neither arm built with lower arm or hand actuators. */
export function canFlipArms(m) {
  if (!U.isMech(m)) return false;
  if (m.sys.status.prone) return false;
  return ARMS.every(a => !slots(m, a).some(s => s.type === "lowerarm" || s.type === "hand"));
}
export { LOCATIONS, TORSOS, ARMS, LEGS };
