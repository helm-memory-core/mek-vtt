/** Ranged attacks: G.A.T.O.R. target numbers and resolution (CR 56-74). */
import { AMM, HIT_LOCATION, KICK_LOCATION, clusterHits, ARMS, LEGS } from "./tables.mjs";
import { firingArc, hitZone, distance } from "./hex.mjs";
import { lineOfSight, targetTerrain, losLevel } from "./terrain.mjs";
import { actuator, sensorHits, weaponStatus, heatToHit, isImmobile, gunnery, locDown, unconscious, ammoStatus, hasEquipment, canFlipArms } from "./mech.mjs";
import { resolveHit, groupings } from "./damage.mjs"; import * as DMG from "./damage.mjs";
import * as U from "./units.mjs"; import * as INF from "./infantry.mjs"; import * as AIR from "./aero.mjs"; import * as PRO from "./protomech.mjs";

/** The firing profile for a weapon in a given mode: merges the mode's overrides over the base stats. */
export function profile(w, modeName) { const mode = (w.modes || []).find(x => x.label === modeName) ?? (w.modes || [])[0]; return mode ? { ...w, ...Object.fromEntries(Object.entries(mode).filter(([, v]) => v !== null && v !== undefined)), modes: w.modes } : w; }
export function bracket(p, range) {
  if (range <= (p.short ?? 0)) return "short"; if (p.medium && range <= p.medium) return "medium"; if (p.long && range <= p.long) return "long"; return null;
}
const RANGE = { short: 0, medium: 2, long: 4 };
/** Target's movement modifier: stored on the turn so it survives falling or being knocked out (CR 63). */
export const tmm = t => (t.sys.turn.tmm || 0);
/** Bins that can feed a weapon in a mode. */
export function ammoFor(m, w, modeName) {
  if (!w.sys.ammoKey) return null;
  return m.items.filter(i => i.type === "ammo" && i.sys.ammoKey === w.sys.ammoKey && (i.sys.shots > 0) && ammoStatus(m, i.uid) && (!i.sys.munition || !modeName || !(w.sys.modes?.length) || i.sys.munition === modeName));
}
/** Which weapons can bear at all this turn, before any target is chosen. Returns a reason string or null. */
export function weaponBlocked(m, w) {
  if (!U.isMech(m)) return U.weaponBlocked(m, w);
  const st = weaponStatus(m, w.uid), loc = st.loc;
  if (st.destroyed) return "Destroyed";
  if (w.sys.category === "special" && w.sys.long == null) return "Not an attack weapon";
  if (m.sys.status.destroyed || m.sys.status.shutdown || unconscious(m)) return "'Mech cannot act";
  if (sensorHits(m) >= 2) return "Sensors destroyed";
  if (["LT", "RT", "CT"].includes(loc) && (m.riders ?? []).some(r => r.sys.status.carriedBy === m.id && INF.blocksTorso(r, loc))) return "Blocked by riding battle armor";
  if (m.sys.turn.charge || m.sys.turn.dfa) return "Charging or making a death from above attack";
  if (w.sys.jammed) return "Jammed";
  if (w.sys.oneShot && w.sys.expended) return "Expended";
  if (m.sys.status.prone) {
    if (LEGS.includes(loc)) return "Leg weapon while prone";
    if (ARMS.every(a => locDown(m, a))) return "Prone with no arm to prop on";
    if (loc === m.sys.turn.propArm) return "Propping arm";
  }
  const d = m.depth || 0, wet = d >= 2 || (d >= 1 && (m.sys.status.prone || LEGS.includes(loc)));
  if (wet && !["energy", "pulse"].includes(w.sys.category)) return "Submerged; only energy weapons fire underwater";
  return null;
}
export function weaponArcs(m, w) {
  if (w.sys.rear) return ["rear"];
  const loc = weaponStatus(m, w.uid).loc;
  if (m.sys.turn.flip && ARMS.includes(loc) && canFlipArms(m)) return ["rear"];
  return loc === "LA" ? ["forward", "left"] : loc === "RA" ? ["forward", "right"] : ["forward"];
}
/** Attacker-side modifiers that apply whatever the target is. */
function selfMods(A, W) {
  if (!U.isMech(A)) return [...U.attackMods(A, W), ...(A.sys.turn.skid ? [{ label: "Skidded", value: 1 }] : [])]; const o = [], h = heatToHit(A), loc = weaponStatus(A, W.uid).loc; if (h) o.push({ label: "Heat", value: h }); if (sensorHits(A) === 1) o.push({ label: "Sensor hit", value: 2 });
  if (ARMS.includes(loc)) { if (actuator(A, loc, "shoulder") === "destroyed") o.push({ label: "Shoulder destroyed", value: 4 }); else if (actuator(A, loc, "upperarm") === "destroyed") o.push({ label: "Upper arm actuator", value: 1 }); } if (hasEquipment(A, "targetingcomputer") && canUseTC({ ...W.sys, name: W.name })) o.push({ label: "Targeting computer", value: -1 }); return o;
}
/** Where a weapon can point, for any kind of attacker. */
export function arcProblem(A, W, to) {
  if (U.isInfantry(A)) return null; if (!U.isMech(A)) return U.arcProblem(A, W, to); const leg = LEGS.includes(weaponStatus(A, W.uid).loc), arc = firingArc(A.hex, A.facing, to, leg || A.sys.status.prone ? 0 : (A.sys.turn.twist || 0)); return weaponArcs(A, W).includes(arc) ? null : `Out of arc (${arc})`;
}
/** Stealth, camouflage and size: modifiers from what the target is (TW 117, 219, 228). */
function targetKindMods(A, T, b) {
  const o = [], push = (label, value) => { if (value) o.push({ label, value }); }; if (U.airborne(T)) push("Airborne target", 1); if (T.sys.turn.skid) push("Skidding target", 2); if (U.isBattleArmor(T)) {
    if (!U.isInfantry(A)) push("Battle armor", 1); const s = T.sys.stealth, i = ["short", "medium", "long"].indexOf(b), n = T.sys.turn.hexes || 0;
    if (s === "mimetic") push("Mimetic armor", Math.max(0, 3 - n)); else if (s === "camo") push("Camo system", Math.max(0, 2 - n)); else if (s && !U.isConventional(A)) push("Stealth armor", { basic: [0, 1, 2], prototype: [0, 1, 2], standard: [1, 1, 2], improved: [1, 2, 3] }[s]?.[i] || 0);
  } return o;
}
const canUseTC = w => ["DB", "DE", "P"].some(t => w.types.includes(t)) && !/flamer|machine gun/i.test(w.name || "") && !(w.types.includes("C") && !w.hag) && !w.types.includes("F");

/**
 * Work out one attack.
 * ctx: { map, attacker, target, weapon, mode, shots, secondary, indirect:{spotter}|null, aimed, side, extra }
 * attacker/target are mechs with hex and facing. Returns { tn, parts, reason, bracket, range, zone, cover, los }.
 */
export function computeAttack(ctx) {
  const { map, attacker: A, target: T, weapon: W, aimed = null, indirect = null, extra = 0 } = ctx;
  if (W.sys.special) return { ...INF.computeSpecial(ctx), ...(weaponBlocked(A, W) ? { reason: weaponBlocked(A, W), tn: Infinity } : {}) };
  if (A.kind === "aero" && T.kind === "aero") return AIR.computeAirToAir(ctx); if (A.kind === "aero") return AIR.computeAirToGround(ctx);
  if (T.kind === "aero" && T.sys.flight.airborne) return { ...AIR.computeGroundToAir(ctx, { profile, bracket, ammoFor, weaponBlocked, arcProblem, selfMods }), above: true };
  const p = profile({ ...W.sys, name: W.name }, ctx.mode), parts = [], fail = reason => ({ tn: Infinity, parts, reason, ...info });
  const a = U.losUnit(A), t = U.losUnit(T), mech = U.isMech(A);
  const los = lineOfSight(map, a, t, ctx.side), range = los.range;
  let info = { range, los, bracket: null, zone: hitZone(los.entry, T.facing), cover: null, immobile: isImmobile(T) };
  const blocked = weaponBlocked(A, W); if (blocked) return fail(blocked);
  const loc = weaponStatus(A, W.uid).loc, leg = mech && LEGS.includes(loc);
  if (U.aboard(T)) return fail(T.sys.status.swarming ? "Swarming; shoot the unit it is on" : "Riding; shoot its carrier");
  if (range === 0 && !U.isInfantry(A)) return fail("Same hex");
  if (los.waterline === "blocked") return fail("Attack would cross the water line");
  if (los.waterline === "partial") return fail("Partly submerged combat: resolve by hand (CR 127)");
  const arc = arcProblem(A, W, T.hex); if (arc) return fail(arc);
  const squad = p.platoon ? INF.PLATOON[p.platoon] : null, near = range === 0 ? 1 : range; // Battle armor weapons treat the same hex as range 1 (TW 218).
  let b = squad ? (squad.range[range] === undefined ? null : squad.range[range] <= 0 ? "short" : squad.range[range] === 2 ? "medium" : "long") : bracket(p, near);
  if (A.kind === "protomech" && b === "long" && PRO.noLongRange(A)) return fail("Head destroyed: no long-range fire");
  if (b && los.underwater) b = { short: "medium", medium: "long", long: null }[b];
  if (!b) return fail("Out of range");
  info.bracket = b;
  if (p.ammoKey && !ammoFor(A, W, ctx.mode)?.length) return fail("No ammunition");
  let view = los;
  if (indirect) {
    if (!p.indirect) return fail("Cannot fire indirectly");
    if (!los.blocked) return fail("Has line of sight; must fire directly");
    if (!indirect.spotter) return fail("Needs a spotter");
    view = lineOfSight(map, U.losUnit(indirect.spotter), t);
    if (view.blocked) return fail("Spotter cannot see the target");
    if (aimed) return fail("Indirect fire cannot be aimed");
  } else if (los.blocked) return fail("No line of sight");
  if (leg && los.attackerCover && los.attackerCover !== "water") return fail("Leg weapon blocked by own cover");

  const add = (step, label, value) => { if (value) parts.push({ step, label, value }); };
  parts.push({ step: "G", label: "Gunnery Skill", value: gunnery(A) });
  add("A", U.pastMode(A, A.sys.turn.mode), U.attackerMove(A, AMM[A.sys.turn.mode] || 0));
  if (A.sys.status.prone) add("A", "Firing while prone", 2);
  let tm = tmm(T); if (p.precision) tm = Math.max(0, tm - 2);
  add("T", "Target movement", tm);
  for (const x of targetKindMods(A, T, b)) add("T", x.label, x.value);
  if (U.airborne(T) && p.types.includes("F")) add("O", "Flak", -2);
  const tt = targetTerrain(map, t); if (tt) add("O", tt.label, tt.value);
  if (range > 1 || indirect) for (const e of view.list) add("O", `Intervening ${e.kind}`, e.points);
  let cover = indirect ? (los.cover === "water" ? "water" : null) : los.cover;
  if (cover && !aimed) add("O", "Partial cover", 1);
  info.cover = cover;
  if (T.sys.status.prone) add("O", range === 1 ? "Prone, adjacent" : "Prone", range === 1 ? -2 : 1);
  if (aimed) {
    const okType = !["AE", "C", "F"].some(x => p.types.includes(x)) && !((ctx.shots || 1) > 1);
    if (!okType) return fail("This weapon cannot make aimed shots");
    if (!U.isMech(T) && !info.immobile) return fail("Only immobile vehicles can be aimed at"); if (cover && LEGS.includes(aimed)) return fail("Legs are behind cover");
    const tc = hasEquipment(A, "targetingcomputer") && canUseTC(p);
    if (info.immobile) { if (aimed === "HD") add("O", "Aimed shot: head", 3); else { add("O", "Immobile target", -4); if (tc && !p.types.includes("P")) add("O", "Targeting computer", -1); } }
    else if (tc && !p.types.includes("P") && aimed !== "HD") add("O", "Aimed shot (targeting computer)", 3);
    else return fail(aimed === "HD" ? "Head shots need an immobile target" : "Aimed shots need an immobile target or a targeting computer");
  } else {
    if (info.immobile) add("O", "Immobile target", -4);
    if (hasEquipment(A, "targetingcomputer") && canUseTC(p)) add("O", "Targeting computer", -1);
  }
  if (!mech) for (const x of selfMods(A, W)) add("O", x.label, x.value);
  add("O", "Heat", heatToHit(A));
  if (sensorHits(A) === 1) add("O", "Sensor hit", 2);
  if (mech && ARMS.includes(loc)) {
    if (actuator(A, loc, "shoulder") === "destroyed") add("O", "Shoulder destroyed", 4);
    else if (actuator(A, loc, "upperarm") === "destroyed") add("O", "Upper arm actuator", 1);
  }
  if (ctx.secondary) add("O", "Secondary target", 1);
  if (A.sys.turn.spotting) add("O", "Spotting this turn", 1);
  if (indirect) {
    add("O", "Indirect fire", 1);
    if (indirect.spotterAttacks) add("O", "Spotter also attacking", 1);
    add("O", "Spotter movement", U.attackerMove(indirect.spotter, AMM[indirect.spotter.sys.turn.mode] || 0));
  }
  const hit = Array.isArray(p.toHit) ? p.toHit[["short", "medium", "long"].indexOf(b)] : p.toHit;
  add("O", hit < 0 ? "Accurate weapon" : "Inaccurate weapon", hit || 0);
  if (p.artemis === 5 && !indirect) add("O", "Artemis V", -1);
  if (squad) add("R", `Range ${range}`, squad.range[range]);
  else { add("R", `${b[0].toUpperCase()}${b.slice(1)} range`, RANGE[b]); if (p.min && near <= p.min) add("R", "Minimum range", p.min - near + 1); }
  if (extra) add("O", "Situational", Number(extra));
  return { ...info, tn: parts.reduce((n, x) => n + x.value, 0), parts, reason: null, profile: p, loc };
}
export function damageAt(p, b) { return Array.isArray(p.damage) ? p.damage[["short", "medium", "long"].indexOf(b)] : p.damage; }
/** Heat from one attack. */
export function attackHeat(p, shots = 1) { return p.rapid ? (p.heat || 0) * Math.max(1, shots) : (p.heat || 0); }

/** Anti-missile systems that cover the zone and still have a use left (two engagements each per turn, CR 206). */
function findAMS(T, zone) {
  for (const it of T.items) {
    if (it.type !== "mechWeapon" || U.isInfantry(T) || !it.sys.ams || (it.amsUsed || 0) >= 2) continue;
    const st = weaponStatus(T, it.uid); if (st.destroyed) continue;
    const covers = !U.isMech(T) ? { TU: true, FR: zone === "front", LS: zone === "left", RS: zone === "right", RR: zone === "rear" }[st.loc] ?? T.kind !== "vehicle" : it.sys.rear ? zone === "rear" : zone === "front" || (st.loc === "LA" && zone === "left") || (st.loc === "RA" && zone === "right");
    if (!covers) continue;
    let bin = null; if (it.sys.ammoKey) { bin = T.items.find(x => x.type === "ammo" && x.sys.ammoKey === it.sys.ammoKey && x.sys.shots > 0 && ammoStatus(T, x.uid)); if (!bin) continue; }
    return { it, bin };
  }
  return null;
}
/**
 * Roll and apply one declared attack. `d` is the record made at declaration: { uid, mode, shots, tn, bracket, zone, cover, aimed, indirect }.
 * Damage goes straight onto the target's sheet; its effects wait for endPhase.
 */
export function resolveAttack(A, T, d, dice) {
  const W = A.items.find(i => i.uid === d.uid), p = profile({ ...W.sys, name: W.name }, d.mode), log = [];
  const roll = dice.roll2(), hit = d.tn <= 2 || (d.tn <= 12 && roll.total >= d.tn), res = { weapon: W.name, target: T.name, roll, tn: d.tn, hit, log, heat: attackHeat(p, d.shots) };
  if (p.jamAt && d.shots > 1) {
    const at = d.shots >= 6 ? 4 : d.shots >= 4 ? 3 : 2;
    if (roll.total <= at) { W.sys.jammed = true; W.dirty = true; log.push({ t: "miss", text: `${W.name} JAMS` }); }
  }
  if (p.streak && !hit) { res.heat = 0; res.noFire = true; log.push({ t: "miss", text: "No lock: does not fire, no heat or ammunition used" }); return res; }
  if (p.streak && d.ammoUid) { const bin = A.items.find(i => i.uid === d.ammoUid); if (bin) { bin.sys.shots--; bin.dirty = true; } }
  if (p.oneShot) { W.sys.expended = true; W.dirty = true; }
  if (!hit) return res;
  if (p.manual) { log.push({ t: "note", text: `Hit. ${p.manual}` }); return res; }
  if (p.special) { INF.resolveSpecial(A, T, p.special, dice, log, DMG); return res; }
  if (A.kind === "aero") { hitFromAir(A, T, p, d, roll, dice, log); return res; }
  if (U.isInfantry(A)) { hitFromInfantry(A, T, p, d, dice, log); return res; }
  if (!U.isMech(T) && hitOther(A, T, p, d, dice, log, res)) return res;
  const legsOnly = d.legsOnly, opts = { cover: d.cover, table: legsOnly ? KICK_LOCATION : HIT_LOCATION, above: d.above, lucky: roll.total === 12 };
  if (d.aimed) {
    const a = dice.d6();
    if (a >= 4) opts.aimed = d.aimed; else if (d.cover) opts.noLegs = true;
    log.push({ t: "roll", dice: [a], text: `Aimed at ${d.aimed}: ${a >= 4 ? "on target" : "rolls normally"}` });
  }
  const dmg = damageAt(p, d.bracket) || 0;
  if (p.outsideHeat && U.tracksHeat(T)) {
    const h = dice.formula(p.outsideHeat); T.sys.turn.heatOutside = (T.sys.turn.heatOutside || 0) + h;
    log.push({ t: "heat", text: `${h} outside heat to ${T.name}` });
  }
  if (p.cluster || p.rapid && d.shots > 1) {
    const size = p.rapid ? d.shots : (Array.isArray(p.cluster) ? p.cluster[["short", "medium", "long"].indexOf(d.bracket)] : p.cluster);
    let mod = p.clusterMod || 0;
    if (p.hag) mod += { short: 2, medium: 0, long: -2 }[d.bracket];
    if (p.artemis && !d.indirect) mod += p.artemis === 5 ? 3 : 2;
    let n, r = null, fixed = p.streak ? 12 : null;
    const ams = p.types.includes("M") ? findAMS(T, d.zone) : null;
    if (ams) {
      ams.it.amsUsed = (ams.it.amsUsed || 0) + 1; if (ams.bin) { ams.bin.sys.shots--; ams.bin.dirty = true; }
      T.sys.turn.heatWeapons = (T.sys.turn.heatWeapons || 0) + (ams.it.sys.heat || 0);
      if (fixed) fixed = 7; else mod -= 4;
      log.push({ t: "note", text: `${ams.it.name} engages` });
    }
    if (fixed) n = clusterHits(size, fixed);
    else { r = dice.roll2(); n = ams && r.total + mod < 2 ? 0 : clusterHits(size, r.total + mod); }
    log.push({ t: "roll", dice: r?.dice, text: `Cluster hits (${size})${r ? `: ${r.total}${mod ? (mod > 0 ? " + " : " − ") + Math.abs(mod) : ""}` : ""} → ${n} hit` });
    res.hits = n;
    if (p.infernoHeat) { T.sys.turn.heatOutside = (T.sys.turn.heatOutside || 0) + n * p.infernoHeat; log.push({ t: "heat", text: `${n * p.infernoHeat} outside heat to ${T.name}` }); return res; }
    const list = p.rapid ? Array(n).fill(dmg) : groupings(n * (p.perHit ?? 1), p.group || 5);
    list.forEach((g, i) => resolveHit(T, g, d.zone, dice, log, i ? { ...opts, lucky: false } : opts));
  } else {
    if (p.types.includes("M")) {
      const ams = findAMS(T, d.zone);
      if (ams) {
        ams.it.amsUsed = (ams.it.amsUsed || 0) + 1; if (ams.bin) { ams.bin.sys.shots--; ams.bin.dirty = true; }
        T.sys.turn.heatWeapons = (T.sys.turn.heatWeapons || 0) + (ams.it.sys.heat || 0);
        const x = dice.d6(); log.push({ t: "note", dice: [x], text: `${ams.it.name}: ${x >= 4 ? "missile destroyed" : "misses"}` }); if (x >= 4) return res;
      }
    }
    if (dmg > 0) resolveHit(T, dmg, d.zone, dice, log, opts);
  }
  return res;
}

/** Largest damage a cluster weapon could do: what matters against platoons (TW 215). */
function fullValue(p, d) { const i = ["short", "medium", "long"].indexOf(d.bracket), dmg = damageAt(p, d.bracket) || 0; return p.cluster ? (Array.isArray(p.cluster) ? p.cluster[i] : p.cluster) * (p.perHit ?? 1) : p.rapid ? dmg * Math.max(1, d.shots || 1) : dmg; }
/** Damage a target that tracks no heat takes from plasma and other heat weapons (TW 139). */
const plasma = (p, dice) => /plasma cannon/i.test(p.name) ? dice.formula("3d6") : /plasma/i.test(p.name) ? (damageAt(p, "short") || 0) + dice.formula("2d6") : null;
/** 'Mech, vehicle and ProtoMech fire at anything Total Warfare treats differently. Returns true when it handled the hit. */
function hitOther(A, T, p, d, dice, log) {
  const heat = plasma(p, dice);
  if (p.infernoHeat && !U.tracksHeat(T)) { const n = clusterHits(p.cluster, dice.roll2().total); log.push({ t: "note", text: `${n} inferno missiles strike` }); infernos(T, n, dice, log); return true; }
  if (U.isConventional(T)) { if (heat !== null) { log.push({ t: "hit", text: `Plasma: ${heat} points` }); INF.loseTroops(T, heat * (INF.inTheOpen(T) ? 2 : 1), dice, log); } else INF.shootPlatoon(T, { ...p, fired: d.shots }, fullValue(p, d), dice, log); return true; }
  if (heat !== null && !U.tracksHeat(T)) { log.push({ t: "note", text: `Plasma: ${heat} damage` }); for (const g of groupings(heat)) resolveHit(T, g, d.zone, dice, log); return true; }
  return false;
}
/** Infernos do not burn heatless targets; they cripple them (TW 141). */
export function infernos(T, n, dice, log) {
  if (U.isConventional(T)) return INF.killMen(T, 3 * n, log); if (U.isBattleArmor(T)) { if (T.sys.stealth === "fire") return void log.push({ t: "note", text: "Fire-resistant armor shrugs it off" }); for (let i = 0; i < Math.floor(n / 3) && !T.sys.status.destroyed; i++) INF.hurtTrooper(T, INF.randomTrooper(T, dice), 99, log); return; }
  if (T.kind === "protomech") { for (let i = 0; i < Math.floor(n / 3) && !T.sys.status.destroyed; i++) PRO.hit(T, 99, "front", dice, log); return; } if (T.kind === "vehicle") for (let i = 0; i < n && !T.sys.status.destroyed; i++) log.push({ t: "note", text: "Inferno hit on a vehicle: resolve by hand (TW 141)" });
}
function hitFromInfantry(A, T, p, d, dice, log) {
  const ba = U.isBattleArmor(A), n = INF.strength(A), F = p.platoon ? INF.PLATOON[p.platoon] : null; if (F) {
    const r = dice.roll2(), h = n === 1 ? 1 : clusterHits(n, r.total); let dmg = F.dmg[h - 1]; log.push({ t: "roll", dice: r.dice, text: `${h} of ${n} troopers hit for ${dmg}` });
    if (U.isConventional(T)) { if (p.platoon === "mg") { const x = dice.d6(); dmg += x; log.push({ t: "roll", dice: [x], text: `Machine guns: +${x}` }); } return INF.loseTroops(T, dmg * (INF.inTheOpen(T) ? 2 : 1), dice, log); }
    if (p.platoon === "flamer" && d.mode === "Heat" && U.tracksHeat(T)) { T.sys.turn.heatOutside = (T.sys.turn.heatOutside || 0) + dmg; return void log.push({ t: "heat", text: `${dmg} outside heat to ${T.name}` }); } for (const g of groupings(dmg, 2)) resolveHit(T, g, d.zone, dice, log, { cover: d.cover, above: d.above }); return;
  }
  if (U.isConventional(T)) { if (p.cluster) return INF.shootPlatoon(T, p, n * p.cluster * (p.perHit ?? 1), dice, log, { from: "ba" }); return INF.shootPlatoon(T, p, damageAt(p, d.bracket) || 0, dice, log, { from: "ba", hits: INF.volley(A, p, dice, log) }); }
  const h = INF.volley(A, p, dice, log), each = damageAt(p, d.bracket) || 0; if (p.outsideHeat && U.tracksHeat(T) && p.damage === 0) { T.sys.turn.heatOutside += h * 2; return; }
  for (const g of p.cluster ? groupings(h * (p.perHit ?? 1), p.group || 5) : Array(h).fill(each)) if (g) resolveHit(T, g, d.zone, dice, log, { cover: d.cover, above: d.above });
}
/** Aircraft use fixed Attack Values (TW 236, 245). */
function hitFromAir(A, T, p, d, roll, dice, log) {
  const av = AIR.attackValue(p, d.bracket, d.mode), heat = plasma(p, dice); if (U.isConventional(T)) return heat !== null ? INF.loseTroops(T, heat * (INF.inTheOpen(T) ? 2 : 1), dice, log) : INF.shootPlatoon(T, p, av, dice, log);
  if (heat !== null && !U.tracksHeat(T)) { for (const g of groupings(heat)) resolveHit(T, g, d.zone, dice, log); return; } if (p.outsideHeat && U.tracksHeat(T)) { const h = dice.formula(p.outsideHeat); T.sys.turn.heatOutside = (T.sys.turn.heatOutside || 0) + h; log.push({ t: "heat", text: `${h} outside heat to ${T.name}` }); }
  AIR.airGroups(p, av).forEach((g, i) => { if (g > 0) resolveHit(T, g, d.zone, dice, log, { above: d.above, lucky: i === 0 && roll.total === 12 }); });
}
