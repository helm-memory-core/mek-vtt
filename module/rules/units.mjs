/**
 * Everything that is not a 'Mech, from Total Warfare (TW): what the kinds share.
 * A working unit has the same shape as a 'Mech ({ id, name, sys, items, hex, facing, depth }) plus `kind`:
 * "vehicle" | "infantry" | "protomech" | "aero". 'Mechs have kind "mech" or none, and always use the Core Rulebook.
 */
import * as VEH from "./vehicle.mjs"; import * as INF from "./infantry.mjs"; import * as PRO from "./protomech.mjs"; import * as AIR from "./aero.mjs";
export const KINDS = ["mech", "vehicle", "infantry", "protomech", "aero"];
export const isMech = m => !m.kind || m.kind === "mech";
export const isInfantry = m => m.kind === "infantry";
export const isConventional = m => m.kind === "infantry" && m.sys.type !== "battlearmor";
export const isBattleArmor = m => m.kind === "infantry" && m.sys.type === "battlearmor";
const R = () => ({ vehicle: VEH, infantry: INF, protomech: PRO, aero: AIR });
export const rulesFor = m => R()[m.kind];
/** Location names by kind; a function because these modules import each other. */
export const locName = (m, l) => R()[m.kind]?.NAMES[l] ?? l;
/** Flying as a ground-map unit (VTOL or WiGE) or as an aircraft. */
export const airborne = m => m.kind === "vehicle" ? (m.sys.elevation || 0) > 0 : m.kind === "aero" ? !!m.sys.flight.airborne : false;
/** Rides on the water instead of walking along the bottom. */
export const onSurface = m => (m.kind === "vehicle" && ["hover", "wige", "naval", "hydrofoil", "submarine", "vtol"].includes(m.sys.motive)) || (m.kind === "infantry" && m.sys.motive === "hover");
/** Carried inside a transport or clinging to a unit; not on the map in its own right. */
export const aboard = m => !!(m.sys.status.carriedBy || m.sys.status.swarming);
/** The shape line of sight needs (TW 99). */
export function losUnit(m) { return isMech(m) ? { hex: m.hex, prone: m.sys.status.prone } : { hex: m.hex, prone: false, h: 1, elev: m.kind === "vehicle" ? m.sys.elevation || 0 : 0, surface: onSurface(m) }; }
/** Labels for walking and running by kind. */
export const modeLabels = m => m.kind === "vehicle" ? { walk: "Cruise", run: "Flank" } : m.kind === "infantry" ? { walk: "Move" } : { walk: "Walk", run: "Run" };
const PAST = { vehicle: { walk: "Cruised", run: "Flanked" }, mech: { walk: "Walked", run: "Ran" } };
export const pastMode = (m, mode) => ({ jump: "Jumped", ...(PAST[m.kind] ?? PAST.mech) })[mode] || "Moved";
/** Attacker movement never affects infantry (TW 106). */
export const attackerMove = (m, amm) => isInfantry(m) ? 0 : amm;
/** Heat-tracking units take outside heat; everything else takes the damage instead (TW 113). */
export const tracksHeat = m => isMech(m) || m.kind === "aero";

export function movement(m) { return R()[m.kind].movement(m); }
export function isImmobile(m) { return m.sys.status.destroyed || !!R()[m.kind].immobile?.(m); }
export function weaponStatus(m, uid) { const it = m.items.find(i => i.uid === uid), loc = it?.sys.location || "", out = !it || !!it.sys.destroyed || !!R()[m.kind].locationLost?.(m, loc); return { destroyed: out, damaged: !!it?.sys.malfunction, loc, slots: 1 }; }
export function weaponBlocked(m, w) {
  const s = m.sys; if (weaponStatus(m, w.uid).destroyed) return "Destroyed"; if (w.sys.category === "special" && w.sys.long == null) return "Not an attack weapon";
  if (s.status.destroyed || s.status.shutdown || s.warrior.unconscious || s.warrior.dead) return "Unit cannot act";
  if (s.turn.charge) return "Charging"; if (s.turn.noFire) return s.turn.noFire; if (w.sys.jammed) return "Jammed"; if (w.sys.malfunction) return "Malfunctioning; spend a turn fixing it"; if (w.sys.oneShot && w.sys.expended) return "Expended";
  return R()[m.kind].weaponBlocked?.(m, w) ?? null;
}
/** To-hit modifiers that come from the attacker's own state: [{ label, value }]. */
export function attackMods(m, w) { return R()[m.kind].attackMods?.(m, w) ?? []; }
/** Can this weapon point that way? Returns a reason or null. */
export function arcProblem(m, w, to) { return R()[m.kind].arcProblem?.(m, w, to) ?? null; }
export function resolveHit(m, dmg, zone, dice, log, o = {}) { return R()[m.kind].hit(m, dmg, zone, dice, log, o); }
export function beginPhase(m) { m.phase = { damage: 0, pilotHits: 0, psr: [], fired: m.phase?.fired ?? [], queue: [] }; return m; }
export function endPhase(m, dice, log) { R()[m.kind].endPhase?.(m, dice, log); if (m.phase) Object.assign(m.phase, { damage: 0, psr: [], queue: [], pilotHits: 0 }); return log; }
export function aimPoints(m) { return m.kind === "vehicle" ? Object.keys(m.sys.loc).filter(l => m.sys.loc[l].isMax > 0) : []; }

/** Riders take part of a hit on the unit they cling to (TW 222, 227). Returns the damage left for the carrier. */
export function shieldedByRiders(m, loc, dmg, dice, log) {
  for (const r of m.riders ?? []) {
    if (dmg <= 0) break; if (r.sys.status.destroyed) continue;
    const swarm = r.sys.status.swarming === m.id; if (!swarm && r.sys.status.carriedMode !== "outside") continue;
    if (isMech(m) && !["LT", "RT", "CT"].includes(loc)) continue;
    const at = swarm ? [null] : INF.ridersAt(r, m, loc);
    for (const i of at) {
      if (dmg <= 0) break; const d = dice.d6(); if (d < 5) continue;
      if (INF.isPlatoon(r)) { log.push({ t: "hit", dice: [d], text: `The hit catches ${r.name} instead` }); INF.loseTroops(r, dmg, dice, log); return 0; }
      const before = dmg; dmg = INF.hurtTrooper(r, i ?? INF.randomTrooper(r, dice), dmg, log); log.push({ t: "hit", dice: [d], text: `${r.name} shields the carrier from ${before - dmg} damage` });
    }
  }
  return dmg;
}
/** What happens to passengers when their ride is destroyed (TW 223, 227). */
export function carrierLost(m, dice, log) {
  for (const r of m.riders ?? []) {
    const s = r.sys.status; if (s.destroyed) continue; const swarm = s.swarming === m.id, outside = s.carriedMode === "outside", air = m.kind === "vehicle" && ["vtol", "wige"].includes(m.sys.motive);
    const d = dice.d6(), limit = swarm ? 6 : outside ? 2 : m.kind === "aero" ? 0 : air ? (m.crashedInAir ? 0 : 3) : 4, ok = d <= limit;
    log.push({ t: ok ? "note" : "destroyed", dice: [d], text: `${r.name}: ${ok ? "survives" : "lost with its transport"}` });
    Object.assign(s, { carriedBy: "", carriedMode: "", swarming: "" }); if (!ok) { s.destroyed = true; s.reason = "lost with its transport"; }
  }
}
