/** Conventional infantry and battle armor (TW 212-229). */
import { clusterHits } from "./tables.mjs"; import { destroy } from "./damage.mjs"; import { targetTerrain } from "./terrain.mjs"; import { losUnit, isMech, isInfantry, airborne } from "./units.mjs"; import { distance, same } from "./hex.mjs"; import { RIDE } from "./vehicle.mjs";
export const NAMES = {};
export const isPlatoon = m => m.sys.type !== "battlearmor";
export const mechanized = m => isPlatoon(m) && ["hover", "wheeled", "tracked"].includes(m.sys.motive);
export const strength = m => isPlatoon(m) ? m.sys.men : m.sys.troopers.filter(t => t.hp > 0).length;
export const MOTIVES = { foot: "Foot", motorized: "Motorized", jump: "Jump", hover: "Mechanized (hover)", wheeled: "Mechanized (wheeled)", tracked: "Mechanized (tracked)" };

/** Generic platoons: weapon -> to-hit modifier by range, damage by troopers striking (TW 215-216). */
export const PLATOON = {
  rifleB: { label: "Rifle, Ballistic", type: "DB", range: [-2, 0, 2, 4], dmg: [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 14, 14, 15, 15, 16] },
  rifleE: { label: "Rifle, Energy", type: "DE", range: [-2, 0, 0, 2, 2, 4, 4], dmg: [0, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 6, 6, 6, 6, 7, 7, 7, 8, 8, 8, 8] },
  mg: { label: "Machine Gun", type: "DB", range: [-2, 0, 2, 4], dmg: [1, 1, 2, 2, 3, 3, 4, 4, 5, 6, 6, 7, 7, 8, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 15, 15, 16, 16, 17] },
  srm: { label: "SRM", type: "M", range: [-1, 0, 0, 2, 2, 4, 4], dmg: [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15] },
  lrm: { label: "LRM", type: "M", range: [-1, 0, 0, 0, 2, 2, 2, 4, 4, 4], dmg: [0, 1, 1, 2, 2, 3, 3, 3, 4, 4, 5, 5, 6, 6, 6, 7, 7, 8, 8, 9, 9, 9, 10, 10, 11, 11, 11, 12, 12, 13] },
  flamer: { label: "Flamer", type: "DE", range: [-1, 0, 2, 4], dmg: [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 12, 13, 13, 14, 14] }
};
const S = (name, o) => ({ name, type: "mechWeapon", sys: { category: "infantry", types: [], heat: 0, damage: 0, min: 0, short: 0, medium: null, long: 0, cluster: 0, rapid: 0, toHit: 0, modes: [], ammoKey: "", location: "", ...o } });
const flameModes = k => k === "flamer" ? { modes: [{ label: "Damage" }, { label: "Heat" }] } : {};
/** Attacks a unit has without carrying an item for them. */
export function virtualItems(sys) {
  const out = [], P = PLATOON[sys.weapon]; if (sys.type !== "battlearmor") { if (P) out.push({ uid: "platoon", ...S(P.label, { types: [P.type], platoon: sys.weapon, long: P.range.length - 1, ...flameModes(sys.weapon) }) }); }
  else if (sys.apWeapon) out.push({ uid: "ap", ...S("Anti-personnel rifles", { types: ["DB"], platoon: "rifleB", long: 3, location: "arm" }) });
  if (sys.type === "battlearmor" ? sys.canSwarm : !["hover", "wheeled", "tracked"].includes(sys.motive)) out.push({ uid: "leg", ...S("Leg attack", { special: "leg" }) }, { uid: "swarm", ...S("Swarm attack", { special: "swarm" }) });
  if (sys.type === "battlearmor" ? sys.canSwarm : true) out.push({ uid: "swarmhit", ...S("Attack the swarmed unit", { special: "swarmhit" }) }); return out;
}
export function movement(m) { const s = m.sys; if (s.status.destroyed || strength(m) === 0) return { walk: 0, run: 0, jump: 0, damagedWalk: 0 }; return { walk: Math.max(1, s.walk), run: 0, jump: s.jump || 0, damagedWalk: 1 }; }
export const immobile = () => false;
export function weaponBlocked(m, w) {
  const st = m.sys.status, k = w.sys.special; if (st.carriedBy) return "Riding"; if (st.swarming ? k !== "swarmhit" : k === "swarmhit") return st.swarming ? "Swarming" : "Not swarming anything"; if (strength(m) === 0) return "No troopers left"; if (w.sys.platoon === "ap" && !m.sys.apWeapon) return "No weapon"; return null;
}
/* ------------------------------ Taking damage ------------------------------ */
export function randomTrooper(m, dice) { const n = m.sys.troopers.length; if (!strength(m)) return -1; for (;;) { const i = dice.d6() - 1; if (i < n && m.sys.troopers[i].hp > 0) return i; } }
/** Damage one battle armor trooper; returns whatever is left over. */
export function hurtTrooper(m, i, dmg, log) {
  const t = m.sys.troopers[i]; if (!t || t.hp <= 0) return dmg; const a = Math.min(t.hp, dmg); t.hp -= a; m.phase && (m.phase.damage += a); log.push({ t: t.hp ? "armor" : "structure", text: `${m.name}, trooper ${i + 1}: ${a} damage, ${t.hp ? `${t.hp} left` : "KILLED"}` }); if (!strength(m)) destroy(m, "all troopers killed", log); return dmg - a;
}
/** Remove men from a platoon as damage points; mechanized troopers absorb two each (TW 217). */
export function loseTroops(m, points, dice, log) {
  if (points <= 0) return; let men = points; if (mechanized(m)) { const p = points + (m.sys.spill || 0); men = Math.floor(p / 2); m.sys.spill = p % 2; } killMen(m, men, log);
}
export function killMen(m, n, log) { const k = Math.min(n, m.sys.men); m.sys.men -= k; log.push({ t: "structure", text: `${m.name}: ${k} trooper${k === 1 ? "" : "s"} down, ${m.sys.men} left` }); if (m.sys.men <= 0) destroy(m, "platoon wiped out", log); }
/** In terrain with no to-hit modifier a platoon suffers double (TW 216). */
export const inTheOpen = m => !m.map || !targetTerrain(m.map, losUnit(m));
/** A generic hit: battle armor assigns it to a random trooper; a platoon takes it as points. */
export function hit(m, dmg, zone, dice, log, { area = false } = {}) {
  if (m.sys.status.destroyed) return null; if (isPlatoon(m)) { loseTroops(m, dmg * (area ? 2 : 1) * (inTheOpen(m) ? 2 : 1), dice, log); return "men"; }
  if (area) { m.sys.troopers.forEach((t, i) => t.hp > 0 && hurtTrooper(m, i, dmg, log)); return "all"; } const i = randomTrooper(m, dice); hurtTrooper(m, i, dmg, log); return i;
}
const BURST = { mech: [[/ap gauss/i, 2], [/light machine/i, 1], [/heavy machine/i, 3], [/machine gun/i, 2], [/(small|micro) pulse|er pulse small/i, 2], [/flamer/i, 4]], ba: [[/light machine|firedrake.*x/i, 0.5], [/heavy machine/i, 2], [/machine gun/i, 1], [/flamer|firedrake|bearhunter/i, 3], [/light recoilless/i, 1], [/recoilless/i, 2], [/heavy grenade/i, 1], [/grenade/i, 0.5], [/mortar/i, 1]] };
export function burstDice(name, ba) { for (const t of ba ? [BURST.ba, BURST.mech] : [BURST.mech]) for (const [re, n] of t) if (re.test(name)) return n; return 0; }
const rollBurst = (n, dice) => n === 0.5 ? Math.ceil(dice.d6() / 2) : Array.from({ length: n }, () => dice.d6()).reduce((a, b) => a + b, 0);
/**
 * One successful shot at a conventional platoon (TW 215-217). `size` is the weapon's full damage value.
 * Cluster weapons use their maximum, never the Cluster Hits Table.
 */
export function shootPlatoon(T, p, size, dice, log, { from = "unit", hits = 1 } = {}) {
  const open = inTheOpen(T) ? 2 : 1, ba = from === "ba", b = burstDice(p.name || "", ba), why = open > 1 ? ", doubled in the open" : "";
  if (b) { let n = 0; for (let i = 0; i < hits; i++) n += rollBurst(b, dice); log.push({ t: "hit", text: `Burst fire: ${n} points${why}` }); return loseTroops(T, n * open, dice, log); }
  const t = p.types || [], opts = [Math.ceil(size / 10)]; if (t.includes("M")) opts.push(Math.ceil(size / 5)); else if (t.includes("C") || (p.rapid || 0) > 0 && p.fired > 1) opts.push(Math.ceil(size / 10 + 1)); if (t.includes("P")) opts.push(Math.ceil(size / 10 + 2)); if (t.includes("AE")) opts.push(size * 2);
  const n = Math.max(...opts) * hits * open * (mechanized(T) ? 2 : 1); log.push({ t: "hit", text: `${hits > 1 ? `${hits} hits, each ` : ""}damage ${size}: ${Math.max(...opts)} trooper${Math.max(...opts) === 1 ? "" : "s"}${why}${mechanized(T) ? ", doubled against mechanized infantry" : ""}` }); killMen(T, n, log);
}
/** How many of the unit's shots strike; missiles are pooled first (TW 218). */
export function volley(m, p, dice, log) {
  const n = strength(m); if (p.cluster) { let left = n * p.cluster, total = 0; while (left > 0) { const c = left >= 40 && left < 60 ? 40 : Math.min(30, left), r = dice.roll2(), h = clusterHits(c, r.total + (p.clusterMod || 0)); log.push({ t: "roll", dice: r.dice, text: `Missiles (${c}): ${h} hit` }); total += h; left -= c; } return total; }
  if (n === 1) return 1; const r = dice.roll2(), h = clusterHits(n, r.total); log.push({ t: "roll", dice: r.dice, text: `${h} of ${n} troopers hit` }); return h;
}
/* ------------------------------ Anti-'Mech attacks ------------------------------ */
export function legMod(m) { const n = strength(m); return isPlatoon(m) ? (n >= 22 ? 0 : n >= 16 ? 2 : n >= 10 ? 5 : n >= 5 ? 7 : null) : n >= 4 ? 0 : n === 3 ? 2 : n === 2 ? 5 : n === 1 ? 7 : null; }
export function swarmMod(m) { const n = strength(m); return isPlatoon(m) ? (n >= 22 ? 2 : n >= 16 ? 5 : null) : n >= 4 ? 2 : n >= 1 ? 5 : null; }
/** Swarm Attack Modifiers Table: attackers against battle armor already riding the target (TW 221). */
export function contested(m, defenders) {
  if (!defenders) return 0; const n = strength(m), row = isPlatoon(m) ? (n >= 28 ? 5 : n >= 24 ? 4 : n >= 21 ? 3 : n >= 18 ? 2 : 1) : Math.min(6, n); return { 6: [0, 0, 0, 0, 1, 2], 5: [0, 0, 0, 1, 2, 3], 4: [0, 0, 1, 2, 3, 4], 3: [0, 1, 2, 3, 4, 5], 2: [1, 2, 3, 4, 5, 6], 1: [2, 3, 4, 5, 6, 7] }[row][Math.min(6, defenders) - 1];
}
export function computeSpecial({ map, attacker: A, target: T, weapon: W, extra = 0 }) {
  const k = W.sys.special, parts = [], info = { range: distance(A.hex, T.hex), los: { blocked: false, list: [], range: 0 }, bracket: "short", zone: "front", cover: null, immobile: false, profile: W.sys, loc: "" }, fail = reason => ({ tn: Infinity, parts, reason, ...info }), add = (label, value) => { if (value) parts.push({ step: "O", label, value }); };
  if (k === "swarmhit") return A.sys.status.swarming === T.id ? { ...info, tn: 2, parts: [{ step: "", label: "Automatic", value: 2 }], reason: null } : fail("Not swarming this unit");
  if (!same(A.hex, T.hex)) return fail("Must start this phase in the target's hex"); if (T.kind === "protomech") return fail("ProtoMechs cannot be attacked this way"); if (isInfantry(T)) return fail("Not against infantry"); if (k === "leg" && !isMech(T)) return fail("Only 'Mechs have legs to attack"); if (airborne(T)) return fail("Target is airborne");
  if (k === "swarm" && (T.riders ?? []).some(r => r.sys.status.swarming === T.id && !r.sys.status.destroyed)) return fail("Already swarmed");
  const mod = k === "leg" ? legMod(A) : swarmMod(A); if (mod === null) return fail("Too few troopers"); parts.push({ step: "", label: "Anti-'Mech Skill", value: A.sys.antiMech }); add("Active troopers", mod);
  if (T.sys.turn.tmm) add("Target movement", T.sys.turn.tmm); const tt = targetTerrain(map, losUnit(T)); if (tt) add(tt.label, tt.value); const imm = T.sys.status.shutdown || T.sys.warrior.unconscious || T.sys.dmg?.immobile || T.sys.dmg?.engine; if (T.sys.status.prone) add("'Mech prone", -2); if (imm) add("Immobile", -4); if (!isMech(T)) add("Vehicle", -2);
  if (k === "swarm") { if (A.sys.magClaws) add("Magnetic claws", -1); const d = (T.riders ?? []).filter(r => r.sys.status.carriedMode === "outside").reduce((n, r) => n + strength(r), 0); add("Defending battle armor", contested(A, d)); } if (extra) add("Situational", Number(extra));
  return { ...info, tn: parts.reduce((n, x) => n + x.value, 0), parts, reason: null };
}
const SWARM_LOC = { 2: ["HD"], 3: ["CT", 1], 4: ["RT", 1], 5: ["RT"], 6: ["RA"], 7: ["CT"], 8: ["LA"], 9: ["LT"], 10: ["LT", 1], 11: ["CT", 1], 12: ["HD"] };
/** Resolve leg attacks, new swarms and damage from an ongoing swarm. `D` is the damage module, passed in to keep imports simple. */
export function resolveSpecial(A, T, k, dice, log, D) {
  if (k === "swarm") { A.sys.status.swarming = T.id; (T.riders ??= []).push(A); log.push({ t: "note", text: `${A.name} swarms ${T.name}. It does no damage until next turn.` }); return; }
  if (k === "leg") { const d = dice.d6(), loc = d <= 3 ? "RL" : "LL"; log.push({ t: "hit", dice: [d], text: `Charges on the ${loc === "RL" ? "right" : "left"} leg` }); D.applyDamage(T, loc, 4 + (A.sys.vibro || 0), dice, log); if (!T.sys.status.destroyed && T.sys.loc[loc].is > 0) D.critCheck(T, loc, dice, log); return; }
  const mech = isMech(T), loc = () => { const r = dice.roll2(), [l, rear] = SWARM_LOC[r.total]; return { l, rear: !!rear, dice: r.dice }; }, strike = n => { if (mech) { const h = loc(); log.push({ t: "hit", dice: h.dice, text: `${n} damage to ${h.l}${h.rear ? " (rear)" : ""}` }); D.applyDamage(T, h.l, n, dice, log, { rear: h.rear }); return h.l; } D.resolveHit(T, n, dice.d6() <= 3 ? "left" : "right", dice, log, { noRiders: true }); return null; };
  if (isPlatoon(A)) { const n = strength(A), r = dice.roll2(), h = n === 1 ? 1 : clusterHits(n, r.total), P = PLATOON[A.sys.weapon]; let left = P.dmg[h - 1]; log.push({ t: "roll", dice: r.dice, text: `${h} of ${n} troopers hit for ${left}` }); while (left > 0 && !T.sys.status.destroyed) { strike(Math.min(2, left)); left -= 2; } return; }
  const n = strength(A), per = A.items.filter(i => i.type === "mechWeapon" && !i.sys.special && !i.sys.platoon && !i.sys.cluster && !i.sys.types.includes("M") && i.sys.location === "arm").reduce((t, i) => t + (Array.isArray(i.sys.damage) ? i.sys.damage[0] : i.sys.damage || 0), 0), dmg = n * per + (A.sys.vibro || 0);
  if (!dmg) { log.push({ t: "miss", text: "No arm-mounted weapons to use" }); return; } const l = strike(dmg); if (mech && l && !T.sys.status.destroyed && T.sys.loc[l].is > 0) D.critCheck(T, l, dice, log);
}
/** Knock a unit off whatever it is clinging to. `each`: every trooper takes `points`. */
export function shakeOff(r, points, dice, log, why, each = false) { Object.assign(r.sys.status, { swarming: "", carriedBy: "", carriedMode: "" }); r.sys.turn.noFire = "Knocked off this turn"; r.sys.turn.actedMove = true; log.push({ t: "note", text: `${r.name} is thrown off (${why})` }); if (!points) return; if (!each) return absorb(r, points, dice, log); if (isPlatoon(r)) loseTroops(r, points * r.sys.men, dice, log); else r.sys.troopers.forEach((t, i) => t.hp > 0 && hurtTrooper(r, i, points, log)); }
/** Damage "as if from an infantry attack": points off a platoon, 2-point hits on battle armor. */
export function absorb(r, points, dice, log) { if (isPlatoon(r)) return loseTroops(r, points, dice, log); for (let n = points; n > 0 && strength(r); n -= 2) hurtTrooper(r, randomTrooper(r, dice), Math.min(2, n), log); }

/* ------------------------------ Riding ------------------------------ */
const ON_MECH = [["RT", "front"], ["LT", "front"], ["RT", "rear"], ["LT", "rear"], ["CT", "rear"], ["CT", "front"]];
/** Troopers riding at a struck location (TW 227). */
export function ridersAt(r, m, loc) { return r.sys.troopers.map((t, i) => t.hp > 0 && (isMech(m) ? ON_MECH[i]?.[0] === loc : RIDE[i] === loc) ? i : -1).filter(i => i >= 0); }
export const blocksTorso = (r, loc) => r.sys.troopers.some((t, i) => t.hp > 0 && ON_MECH[i]?.[0] === loc);
/** Can `r` ride `c`, and how? Returns { mode, reason } (TW 223-228). */
export function rideMode(r, c, riders = []) {
  const load = riders.filter(x => x.sys.status.carriedBy === c.id && x.sys.status.carriedMode === "inside").reduce((n, x) => n + x.sys.cargo, 0);
  if (c.kind === "vehicle" && (c.sys.troops || 0) - load >= r.sys.cargo && !(mechanized(r) && c.sys.tonnage <= 100)) return { mode: "inside" };
  if (r.sys.type === "battlearmor" && r.sys.canRide && !riders.some(x => x.sys.status.carriedBy === c.id && x.sys.status.carriedMode === "outside")) { if ((isMech(c) || c.kind === "vehicle") && (c.sys.omni || r.sys.magClamps)) return c.kind === "vehicle" && ["vtol", "wige"].includes(c.sys.motive) && c.sys.elevation > 0 ? { reason: "Not while it is airborne" } : { mode: "outside" }; }
  return { reason: c.kind === "vehicle" && c.sys.troops ? "Not enough room" : "No way to carry this unit" };
}
