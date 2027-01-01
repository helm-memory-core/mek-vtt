/** Physical attacks (CR 76-83). */
import { AMM, HIT_LOCATION, PUNCH_LOCATION, KICK_LOCATION, LEGS, ARMS, tmmFromHexes } from "./tables.mjs";
import { distance, firingArc, hitZone, directionTo, neighbor } from "./hex.mjs";
import { targetTerrain, unitHeight } from "./terrain.mjs";
import { actuator, locDown, isImmobile, piloting, tsmActive, unconscious, weaponStatus } from "./mech.mjs";
import { resolveHit, groupings, fall } from "./damage.mjs"; import { isMech } from "./units.mjs"; import { computeOther, resolveOther } from "./physunits.mjs";

export const PHYSICAL = {
  punch: { label: "Punch", mod: -1 }, kick: { label: "Kick", mod: -1 }, push: { label: "Push", mod: -1 },
  club: { label: "Club", mod: -1 }, weapon: { label: "Melee weapon", mod: 0 }, charge: { label: "Charge", mod: 0 }, dfa: { label: "Death from above", mod: 0 }
};
/** Physical Weapon Attacks Table, CR 81. */
export const MELEE = { hatchet: { label: "Hatchet", mod: -1, per: 5, plus: 0 }, sword: { label: "Sword", mod: -2, per: 10, plus: 1 }, mace: { label: "Mace", mod: 1, per: 4, plus: 0 } };
/** Working melee weapons: [{ limb, kind }]. */
export function meleeWeapons(m) {
  return m.items.filter(i => i.type === "mechEquipment" && i.sys.kind === "physical").map(i => ({ limb: i.sys.location, kind: Object.keys(MELEE).find(k => i.name.toLowerCase().startsWith(k)), uid: i.uid })).filter(w => w.kind && ARMS.includes(w.limb) && !weaponStatus(m, w.uid).destroyed);
}
const firedFrom = (m, loc) => (m.sys.turn.fired || []).includes(loc);
/** Base damage before actuator damage (CR 78-82). */
export function physicalDamage(m, type, limb, { tmmHexes = 0, kind = null } = {}) {
  const T = m.sys.tonnage, tsm = tsmActive(m) ? 2 : 1;
  let d;
  switch (type) {
    case "punch": {
      d = Math.ceil(T / 10) * tsm;
      for (const a of ["upperarm", "lowerarm"]) if (actuator(m, limb, a) !== "ok") d = Math.floor(d / 2);
      return Math.max(1, d);
    }
    case "kick": {
      d = Math.floor(T / 5) * tsm;
      for (const l of LEGS) for (const a of ["upperleg", "lowerleg"]) if (actuator(m, l, a) === "destroyed") d = Math.floor(d / 2);
      return Math.max(1, d);
    }
    case "weapon": return (Math.ceil(T / MELEE[kind].per) + MELEE[kind].plus) * tsm;
    case "club": return Math.floor(T / 5) * tsm;
    case "charge": return Math.ceil(T / 5 * (tmmFromHexes(tmmHexes) + 1));
    case "dfa": return Math.ceil(T / 10 * 3);
    default: return 0;
  }
}
/**
 * Target number for a physical attack.
 * ctx: { map, attacker, target, type, limb, secondary, extra }
 */
export function computePhysical({ map, attacker: A, target: T, type, limb = null, kind = null, extra = 0 }) {
  if (!isMech(A) || !isMech(T) || type === "brush" || type === "thrash") return computeOther({ map, attacker: A, target: T, type, limb, kind, extra });
  const parts = [], range = distance(A.hex, T.hex), side = directionTo(T.hex, A.hex);
  const info = { range, zone: side >= 0 ? hitZone(side, T.facing) : "front", table: "hit" }, fail = reason => ({ tn: Infinity, reason, parts, ...info });
  const add = (label, value) => { if (value) parts.push({ step: "", label, value }); };
  if (A.sys.status.destroyed || A.sys.status.shutdown || unconscious(A)) return fail("'Mech cannot act");
  if (range !== 1) return fail("Target is not adjacent");
  if (A.sys.status.prone && type !== "dfa") return fail("Prone 'Mechs cannot make physical attacks");
  const Tprone = !!T.sys.status.prone, diff = map.ground(T.hex) - map.ground(A.hex), special = type === "dfa";
  if (!special) {
    // Different Levels Table, CR 77.
    if (Math.abs(diff) > 1) return fail("More than one level apart");
    const allowed = Tprone ? (diff === 0 ? ["club", "kick", "weapon"] : diff === 1 ? ["club", "punch", "weapon"] : []) : diff === 0 ? ["punch", "kick", "push", "club", "weapon", "charge"] : diff === 1 ? ["charge", "club", "weapon", "punch"] : ["charge", "club", "weapon", "kick"];
    if (!allowed.includes(type)) return fail(Tprone ? "Not possible against a prone target here" : "Not possible at this height difference");
  } else if (Tprone && !["dfa"].includes(type)) return fail("Target is prone");
  if (type === "charge" && Tprone) return fail("Cannot charge a prone target");
  info.table = type === "punch" ? (diff === 1 && !Tprone ? "kick" : "punch") : type === "kick" ? (Tprone ? "hit" : diff === -1 ? "punch" : "kick") : (type === "club" || type === "weapon") && !Tprone ? (diff === 1 ? "kick" : diff === -1 ? "punch" : "hit") : "hit";
  const arcTwist = firingArc(A.hex, A.facing, T.hex, A.sys.turn.twist || 0), arcFeet = firingArc(A.hex, A.facing, T.hex, 0);
  parts.push({ step: "", label: "Piloting Skill", value: piloting(A) });
  if (type === "charge" || type === "dfa") add("Relative Piloting Skill", 0 + piloting(A) - (isImmobile(T) ? 4 : piloting(T)));
  if (type === "weapon") add(MELEE[kind].label, MELEE[kind].mod); else add(PHYSICAL[type].label, PHYSICAL[type].mod);
  if (type === "punch") {
    if (locDown(A, limb)) return fail("Arm destroyed");
    if (firedFrom(A, limb)) return fail("That arm fired this turn");
    if (A.sys.turn.flip) return fail("Arms are reversed");
    if (!(arcTwist === "forward" || (arcTwist === "left" && limb === "LA") || (arcTwist === "right" && limb === "RA"))) return fail("Out of arc");
    if (actuator(A, limb, "shoulder") !== "ok") return fail("Shoulder destroyed");
    if (actuator(A, limb, "hand") !== "ok") add("No working hand", 1);
    if (actuator(A, limb, "lowerarm") !== "ok") add("No working lower arm", 2);
    if (actuator(A, limb, "upperarm") !== "ok") add("Upper arm destroyed", 2);
  } else if (type === "weapon") {
    if (firedFrom(A, limb)) return fail("That arm fired this turn");
    if (A.sys.turn.flip) return fail("Arms are reversed");
    if (!(arcTwist === "forward" || (arcTwist === "left" && limb === "LA") || (arcTwist === "right" && limb === "RA"))) return fail("Out of arc");
    if (actuator(A, limb, "shoulder") !== "ok") return fail("Shoulder destroyed");
    if (actuator(A, limb, "hand") === "destroyed") return fail("Hand destroyed");
    if (actuator(A, limb, "lowerarm") !== "ok") add("No working lower arm", 2);
    if (actuator(A, limb, "upperarm") !== "ok") add("Upper arm destroyed", 2);
  } else if (type === "kick") {
    if (LEGS.some(l => locDown(A, l))) return fail("Leg destroyed");
    if (LEGS.some(l => actuator(A, l, "hip") === "destroyed")) return fail("Hip destroyed");
    if (firedFrom(A, limb)) return fail("That leg fired this turn");
    if (arcFeet !== "forward") return fail("Out of arc");
    for (const l of LEGS) { if (actuator(A, l, "foot") === "destroyed") add(`${l} foot destroyed`, 1); for (const a of ["upperleg", "lowerleg"]) if (actuator(A, l, a) === "destroyed") add(`${l} ${a === "upperleg" ? "upper" : "lower"} leg destroyed`, 2); }
  } else if (type === "push") {
    if (ARMS.some(a => locDown(A, a))) return fail("Needs both arms");
    if (ARMS.some(a => firedFrom(A, a))) return fail("An arm fired this turn");
    if (T.sys.turn.charge || T.sys.turn.dfa) return fail("Target is charging");
    if (!(neighbor(A.hex, A.facing).col === T.hex.col && neighbor(A.hex, A.facing).row === T.hex.row)) return fail("Target must be directly in front");
    for (const a of ARMS) if (actuator(A, a, "shoulder") !== "ok") add(`${a} shoulder destroyed`, 2);
  } else if (type === "club") {
    if (!A.sys.turn.club && !A.sys.status.club) return fail("Not holding a club");
    if (ARMS.some(a => firedFrom(A, a))) return fail("An arm fired this turn");
    if (arcTwist !== "forward") return fail("Out of arc");
    for (const a of ARMS) { if (locDown(A, a) || actuator(A, a, "hand") !== "ok" || actuator(A, a, "shoulder") !== "ok") return fail("Needs both hands and shoulders"); for (const x of ["upperarm", "lowerarm"]) if (actuator(A, a, x) !== "ok") add(`${a} ${x === "upperarm" ? "upper" : "lower"} arm destroyed`, 2); }
  }
  add({ walk: "Walked", run: "Ran", jump: "Jumped" }[A.sys.turn.mode] || "", AMM[A.sys.turn.mode] || 0);
  add("Target movement", T.sys.turn.tmm || 0);
  if (!special) { const tt = targetTerrain(map, { hex: T.hex, prone: Tprone }); if (tt) add(tt.label, tt.value); }
  if (Tprone) add("Prone, adjacent", -2);
  if (isImmobile(T)) add("Immobile target", -4);
  if (!Tprone && (map.at(T.hex).depth || 0) === 1 && info.table === "hit" && !["charge", "dfa"].includes(type)) { add("Partial cover (water)", 1); info.cover = "water"; }
  if (extra) add("Situational", Number(extra));
  return { ...info, tn: parts.reduce((n, x) => n + x.value, 0), parts, reason: null };
}
const TABLES = { hit: HIT_LOCATION, punch: PUNCH_LOCATION, kick: KICK_LOCATION };
/**
 * Resolve one physical attack. Damage lands now; PSRs queue for endPhase.
 * Displacement is returned as { who, dir } for the map layer to carry out.
 */
export function resolvePhysical(A, T, d, dice) {
  if (!isMech(A) || !isMech(T)) return resolveOther(A, T, d, dice);
  const log = [], roll = dice.roll2(), hit = d.tn <= 2 || (d.tn <= 12 && roll.total >= d.tn), res = { weapon: (d.kind ? MELEE[d.kind] : PHYSICAL[d.type]).label + (d.limb ? ` (${d.limb})` : ""), target: T.name, roll, tn: d.tn, hit, log, move: null };
  const table = TABLES[d.table || "hit"];
  if (!hit) {
    if (d.type === "kick") A.phase.psr.push({ why: "missed kick", value: 0 });
    if (d.type === "dfa") { res.move = { kind: "dfaMiss" }; log.push({ t: "fall", text: `${A.name} misses its death from above attack` }); }
    return res;
  }
  if (d.type === "punch" || d.type === "kick" || d.type === "club" || d.type === "weapon") {
    const dmg = physicalDamage(A, d.type, d.limb, { kind: d.kind }), wet = (T.depth || 0) >= 1 && d.table === "kick";
    resolveHit(T, wet ? Math.max(1, Math.floor(dmg / 2)) : dmg, d.zone, dice, log, { table, cover: d.cover });
    if (d.type === "kick" || d.type === "club") T.phase.psr.push({ why: d.type === "kick" ? "kicked" : "clubbed", value: 0 });
    if (d.type === "club" && A.sys.status.club === "tree") { A.sys.status.club = ""; log.push({ t: "note", text: "The tree club breaks" }); }
  } else if (d.type === "push") {
    T.phase.psr.push({ why: "pushed", value: 0 }); res.move = { kind: "push" };
  } else if (d.type === "charge") {
    for (const g of groupings(physicalDamage(A, "charge", null, { tmmHexes: d.hexes }))) resolveHit(T, g, d.zone, dice, log);
    log.push({ t: "note", text: `${A.name} takes damage in return` });
    for (const g of groupings(Math.ceil(T.sys.tonnage / 10))) resolveHit(A, g, d.backZone || "front", dice, log);
    T.phase.psr.push({ why: "charged", value: 2 }); A.phase.psr.push({ why: "made a charge", value: 2 }); res.move = { kind: "charge" };
  } else if (d.type === "dfa") {
    const prone = !!T.sys.status.prone;
    for (const g of groupings(physicalDamage(A, "dfa"))) resolveHit(T, g, prone ? "rear" : d.zone, dice, log, { table: prone ? HIT_LOCATION : PUNCH_LOCATION });
    log.push({ t: "note", text: `${A.name} takes landing damage` });
    for (const g of groupings(Math.ceil(A.sys.tonnage / 5))) resolveHit(A, g, "front", dice, log, { table: KICK_LOCATION });
    T.phase.psr.push({ why: "death from above", value: 2 }); A.phase.psr.push({ why: "landed a death from above", value: 2 }); res.move = { kind: "dfa" };
  }
  return res;
}
/** Failed DFA: the attacker lands on its back from two levels up (CR 80). */
export function dfaMissFall(A, dice, log) { fall(A, dice, log, { levels: 2, why: "missed death from above", rear: true }); }
/** Clubs available where the 'Mech stands (CR 79). */
export function clubSource(m, terrain) {
  if (ARMS.some(a => locDown(m, a) || actuator(m, a, "hand") !== "ok" || actuator(m, a, "shoulder") !== "ok")) return null;
  return terrain.woods ? "tree" : terrain.rubble ? "girder" : null;
}
export { unitHeight, weaponStatus };
