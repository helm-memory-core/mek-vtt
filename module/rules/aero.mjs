/** Aerospace and conventional fighters: flight, air-to-air, air-to-ground and ground-to-air combat (TW 74-93, 234-250). */
import { firingArc, hitZone, neighbor, distance, directionTo, same, key } from "./hex.mjs"; import { heatStep, HEAT_FIRE, HEAT_SHUTDOWN, HEAT_AMMO, AMM } from "./tables.mjs"; import { destroy, pilotHit, consciousnessCheck, groupings } from "./damage.mjs"; import { targetTerrain } from "./terrain.mjs"; import * as U from "./units.mjs";
export const NAMES = { NO: "Nose", LW: "Left Wing", RW: "Right Wing", AF: "Aft" };
export const SCALES = { ground: { label: "Ground map", hexes: 16, air: true }, low: { label: "Low-altitude map", hexes: 1, air: true }, space: { label: "Space map", hexes: 1, air: false } };
export const structure = (t, thrust) => Math.max(Math.floor(t / 10), thrust);

/* ---------------------------------- State ---------------------------------- */
export const bombCount = m => Object.values(m.sys.bombs).reduce((a, b) => a + b, 0);
export const bombLimit = m => Math.floor(m.sys.tonnage / 5);
export function thrust(m) { let s = Math.max(0, m.sys.walk - 2 * m.sys.dmg.engine - Math.ceil(bombCount(m) / 5)); if (m.sys.dmg.engine >= 3 || m.sys.status.shutdown) s = 0; return { safe: s, max: Math.ceil(s * 1.5) }; }
export function movement(m) { const t = thrust(m); return { walk: t.safe, run: t.max, jump: 0, damagedWalk: t.safe }; }
export const immobile = m => !m.sys.flight.airborne && (m.sys.status.shutdown || m.sys.warrior.unconscious || m.sys.dmg.engine >= 3);
export function weaponBlocked(m, w) { const f = m.sys.flight; if (m.sys.dmg.fcs >= 3) return "Fire control destroyed"; if (f.evading) return "Evading"; if (!f.airborne) return "Grounded fighters are resolved by hand"; if (f.offmap && !f.attack) return "Off the map"; return null; }
export function attackMods(m) {
  const d = m.sys.dmg, f = m.sys.flight, o = []; if (f.overSafe) o.push({ label: "Exceeded Safe Thrust", value: 2 }); if (f.out) o.push({ label: "Out of control", value: 2 }); if (m.sys.warrior.hits) o.push({ label: "Pilot hits", value: m.sys.warrior.hits }); if (d.fcs) o.push({ label: "Fire control hits", value: 2 * d.fcs }); if (d.sensors) o.push({ label: d.sensors >= 3 ? "Sensors destroyed" : "Sensor hits", value: d.sensors >= 3 ? 5 : d.sensors });
  const h = heatStep(HEAT_FIRE, m.sys.heat.value); if (h) o.push({ label: "Heat", value: h }); return o;
}
/* ---------------------------------- Attack values ---------------------------------- */
const AV = [[/^LRM 5|^Enhanced LRM 5/, 3, 4], [/LRM 10/, 6, 8], [/LRM 15/, 9, 12], [/LRM 20/, 12, 16], [/^Streak SRM 2/, 4], [/^Streak SRM 4/, 8], [/^Streak SRM 6/, 12], [/^SRM 2/, 2, 4], [/^SRM 4/, 4, 6], [/^SRM 6/, 8, 10], [/^MRM (\d+)/, m => 0.6 * m], [/^Rocket Launcher 10/, 6], [/^Rocket Launcher 15/, 9], [/^Rocket Launcher 20/, 12], [/^LB 2-/, 2], [/^LB 5-/, 3], [/^LB 10/, 6], [/^LB 20/, 12], [/^Ultra AC\/2$/, 3], [/^Ultra AC\/5/, 7], [/^Ultra AC\/10/, 15], [/^Ultra AC\/20/, 30], [/^Rotary AC\/2/, 8], [/^Rotary AC\/5/, 20], [/^ATM 3/, 4], [/^ATM 6/, 10], [/^ATM 9/, 14], [/^ATM 12/, 20]];
const MML = { 3: { LRM: 2, SRM: 4 }, 5: { LRM: 3, SRM: 6 }, 7: { LRM: 4, SRM: 8 }, 9: { LRM: 5, SRM: 10 } }, HAG = { 20: [16, 12, 12], 30: [24, 18, 18], 40: [32, 24, 24] };
/** Fixed Attack Value for a weapon on an aircraft (TW 303-304). */
export function attackValue(p, b = "short", mode = "") {
  const n = (p.name || "").replace(/ \(R\)$/, ""), i = Math.min(2, ["short", "medium", "long", "extreme"].indexOf(b)); let x;
  if ((x = /^HAG (\d+)/.exec(n))) return HAG[x[1]][i]; if ((x = /^MML (\d)/.exec(n))) return MML[x[1]][mode === "SRM" ? "SRM" : "LRM"];
  if ((x = /^ATM (\d+)/.exec(n))) { const v = { 3: 4, 6: 10, 9: 14, 12: 20 }[x[1]]; return mode === "ER" ? Math.ceil(v / 2) : mode === "HE" ? Math.ceil(v * 1.5) : v; }
  for (const [re, v, art] of AV) if ((x = re.exec(n))) return typeof v === "function" ? v(Number(x[1])) : p.artemis && art ? art : v; return Array.isArray(p.damage) ? p.damage[i] : p.damage || 0;
}
const REACH = ["short", "medium", "long", "extreme"], AIR_MOD = { short: 0, medium: 2, long: 4, extreme: 6 };
/** One standard range bracket for everything (TW 235, 303). */
export function airReach(p, mode = "") { const l = p.modes?.find(x => x.label === mode)?.long ?? p.long ?? p.medium ?? p.short ?? 0; return l <= 9 ? 0 : l <= 18 ? 1 : l <= 24 ? 2 : 3; }
export const airBracket = r => r <= 6 ? 0 : r <= 12 ? 1 : r <= 20 ? 2 : r <= 25 ? 3 : -1;
/** How an Attack Value breaks into hits (TW 238). */
export function airGroups(p, av) { if (/^Ultra/.test(p.name)) return [Math.ceil(av / 2), Math.floor(av / 2)].filter(Boolean); const c = p.types.includes("C") || p.types.includes("M") || (p.rapid || 0) > 2; return c ? groupings(av) : [av]; }

/* ---------------------------------- Control ---------------------------------- */
export function controlMods(m, { over = null } = {}) {
  const d = m.sys.dmg, f = m.sys.flight, o = []; if (m.sys.warrior.hits) o.push({ label: "Pilot hits", value: m.sys.warrior.hits }); if (d.avionics) o.push({ label: "Avionics", value: d.avionics >= 3 ? 5 : d.avionics }); if (d.life) o.push({ label: "Life support", value: 2 }); if (SCALES[f.scale]?.air) o.push({ label: "Atmosphere", value: 2 }); if (over ?? f.overSafe) o.push({ label: "Above Safe Thrust", value: 1 }); return o;
}
export function controlRoll(m, extra, dice, log, why, o) { const mods = [...controlMods(m, o), ...extra], tn = mods.reduce((n, x) => n + x.value, m.sys.warrior.piloting), auto = m.sys.warrior.unconscious || m.sys.status.shutdown, r = dice.roll2(), ok = !auto && (tn <= 2 || (tn <= 12 && r.total >= tn)); log.push({ t: "psr", dice: r.dice, ok, text: `Control roll (${why}): ${auto ? "automatic failure" : `${r.total} vs ${tn}`} — ${ok ? "in control" : "FAILS"}` }); return { ok, margin: auto ? 10 : tn - r.total }; }
export function loseControl(m, margin, dice, log) {
  const f = m.sys.flight; f.out = true; f.random = margin >= 5; log.push({ t: "crit", text: `${m.name} is OUT OF CONTROL${f.random ? " and will tumble" : ""}` });
  if (SCALES[f.scale]?.air && f.airborne) { const d = dice.d6(); f.altitude = Math.max(0, f.altitude - d); log.push({ t: "fall", dice: [d], text: `Loses ${d} altitude${d > 1 ? "s" : ""}, now at ${f.altitude}` }); if (f.altitude <= 0) crash(m, dice, log); }
}
/** A crash usually ends the aircraft (TW 81-82). The caller works out who is underneath from `m.crashDamage`. */
export function crash(m, dice, log) {
  const f = m.sys.flight, r = dice.roll2(), n = r.total * 10 * (f.velocity || 2); f.airborne = false; f.velocity = 0; f.altitude = 0; f.path = []; m.crashDamage = n; log.push({ t: "fall", dice: r.dice, text: `${m.name} CRASHES for ${n} damage` }); for (const g of groupings(n, 10)) { if (m.sys.status.destroyed) break; hit(m, g, "front", dice, log, { quiet: true }); } if (!m.sys.status.destroyed) log.push({ t: "note", text: "The wreck survives. Taking off again is resolved by hand (TW 88)." });
}

/* ---------------------------------- Flight ---------------------------------- */
const STRAIGHT = { ground: { aerospace: [8, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52] } };
/** Hexes flown straight before a free facing change (TW 84, 92). Conventional fighters use the same column on ground maps. */
export function straightNeeded(m, scale, v) { if (scale === "space") return 1; if (scale === "ground") return STRAIGHT.ground.aerospace[Math.min(12, v)]; const i = v <= 3 ? 0 : v <= 6 ? 1 : v <= 9 ? 2 : v <= 12 ? 3 : v <= 15 ? 4 : 5; return (m.sys.type === "conventional" ? [1, 1, 1, 2, 3, 4] : [1, 1, 2, 3, 4, 5])[i]; }
/** Thrust for a turn: always paid in space; in air only when turning early (TW 77, 84). */
export function turnCost(scale, v) { if (scale !== "space") return Math.ceil(v / 2); return v <= 2 ? 1 : v <= 5 ? 2 : v <= 7 ? 3 : v <= 9 ? 4 : v <= 10 ? 5 : v - 5; }
export const MANEUVERS = {
  loop: { label: "Loop", min: 4, cost: 4, mod: 1, note: "spends 4 velocity in place" }, immelmann: { label: "Immelmann", min: 3, cost: 4, mod: 1, note: "up 2, velocity -2, any facing" }, splits: { label: "Split-S", min: 0, cost: 2, mod: 2, note: "down 2, velocity +1, any facing" },
  hammerhead: { label: "Hammerhead", min: 0, cost: "v", mod: 3, note: "reverses facing in place" }, halfroll: { label: "Half-roll", min: 0, cost: 1, mod: -1, note: "swaps left and right" }, barrel: { label: "Barrel roll", min: 2, cost: 1, mod: 0, note: "velocity -1" }
};
/**
 * Work out a planned flight. plan: { dv, dAlt, turns: [{ at, dir }], maneuver, face, evade, entry: { hex, facing } }.
 * `has(hex)` says whether a hex is on the map. Returns { path, thrust, velocity, altitude, facing, problems, rolls, straight, offmap }.
 */
export function plotFlight(m, plan, { scale, has }) {
  const f = m.sys.flight, T = thrust(m), S = SCALES[scale], problems = [], rolls = [], mv = MANEUVERS[plan.maneuver]; let v = f.velocity + (plan.dv || 0), alt = f.altitude + (plan.dAlt || 0), used = Math.abs(plan.dv || 0), facing = plan.entry?.facing ?? m.facing, hex = plan.entry?.hex ?? m.hex, straight = plan.entry ? 0 : f.straight || 0, budget;
  if (f.out) { v = f.velocity; alt = f.altitude; used = 0; } if (v < 0) problems.push("Velocity cannot go below 0");
  if (S.air) { if (plan.dAlt > 0) used += 2 * plan.dAlt; if (plan.dAlt <= -2 && v < 12) v++; if (plan.dAlt <= -3) rolls.push({ why: `dived ${-plan.dAlt} altitudes`, value: -plan.dAlt }); }
  let still = 0; if (mv && !f.out) { if (v < mv.min) problems.push(`${mv.label} needs velocity ${mv.min}`); used += mv.cost === "v" ? v : mv.cost; if (plan.maneuver === "loop") still = 4; if (plan.maneuver === "immelmann") { alt += 2; v = Math.max(0, v - 2); facing = plan.face ?? facing; } if (plan.maneuver === "splits") { alt -= 2; v++; facing = plan.face ?? facing; } if (plan.maneuver === "hammerhead") { facing = (facing + 3) % 6; still = v; } if (plan.maneuver === "barrel") v = Math.max(0, v - 1); }
  if (plan.evade) used += 2; if (S.air && alt > 10) problems.push("Above altitude 10 is off the low-altitude map"); if (S.air && alt < 1) problems.push("Altitude must stay at 1 or higher; landing is resolved by hand"); if (S.air && alt === 1 && m.sys.dmg.sensors) problems.push("Damaged sensors: cannot fly at altitude 1"); if (scale === "ground" && v > 12) { v = 12; rolls.push({ why: "over velocity 12", value: 0 }); }
  if (S.air && v > 2 * T.safe) rolls.push({ why: "over twice Safe Thrust", value: v - 2 * T.safe }); budget = Math.max(0, v - still) * S.hexes; const path = [], need = straightNeeded(m, scale, v), start = facing; let off = !has(hex); if (plan.entry && !off) path.push({ ...hex, dir: facing });
  const turns = [...(f.out ? [] : plan.turns || [])].sort((a, b) => a.at - b.at); let steps = path.length, ti = 0;
  const applyTurns = () => { let n = 0; while (ti < turns.length && turns[ti].at <= steps) { const t = turns[ti++]; if (v === 0) { used += scale === "space" ? 1 : 0; } else { if (steps === 0) { problems.push("Fly at least one hex before turning"); continue; } if (n++) { problems.push("One hexside per hex"); continue; } if (scale === "space") used += turnCost(scale, v) + thruster(m, t.dir); else if (straight < need) used += turnCost(scale, v); else if (thruster(m, t.dir)) { /* aerodyne control surfaces are unaffected (TW 84) */ } } facing = (facing + t.dir + 6) % 6; straight = 0; } };
  if (f.random && f.out) { const r = plan.random || []; let i = 0; for (let k = 0; k < v * (scale === "ground" ? 2 : 1) && !off; k++) { for (let j = 0; j < (scale === "ground" ? 8 : 1); j++) { hex = neighbor(hex, facing); if (!has(hex)) { off = true; break; } path.push({ ...hex, dir: facing }); } const d = r[i++] ?? 3; facing = (facing + ({ 1: -2, 2: -1, 5: 1, 6: 2 }[d] || 0) + 6) % 6; } }
  else { applyTurns(); while (steps < budget && !off) { const n = neighbor(hex, facing); if (!has(n)) { off = true; break; } hex = n; steps++; straight++; path.push({ ...hex, dir: facing }); applyTurns(); } if (v === 0) applyTurns(); }
  if (used > T.max) problems.push(`Needs ${used} thrust; the maximum is ${T.max}`); if (S.air && v === 0) rolls.push({ why: "stalled", value: 0, stall: true }); if (mv && !f.out) rolls.unshift({ why: mv.label, value: mv.mod, maneuver: true });
  const single = Math.abs(plan.dv || 0); if (single > m.sys.si) rolls.push({ why: "high-G maneuver", value: single - m.sys.si, highG: true }); return { path, thrust: used, safe: T.safe, max: T.max, velocity: v, altitude: alt, facing, start, end: hex, straight, offmap: off, over: used > T.safe, problems, rolls, need, budget };
}
const thruster = (m, dir) => m.sys.dmg[dir > 0 ? "thrusterL" : "thrusterR"] || 0;

/* ---------------------------------- Hits ---------------------------------- */
const TABLE = {
  front: ["NO weapon", "NO sensors", "RW heatsink", "RW weapon", "NO avionics", "NO control", "NO fcs", "LW weapon", "LW heatsink", "NO gear", "NO weapon"], rear: ["AF weapon", "AF heatsink", "RW fuel", "RW weapon", "AF engine", "AF control", "AF engine", "LW weapon", "LW fuel", "AF heatsink", "AF weapon"],
  side: ["NO weapon", "S gear", "NO sensors", "NO crew", "S weapon", "S avionics", "S bomb", "AF control", "AF engine", "S gear", "AF weapon"], above: ["NO weapon", "S gear", "NO sensors", "NO crew", "S weapon", "NO avionics", "S weapon", "AF control", "AF engine", "S gear", "AF weapon"]
};
export function hit(m, dmg, zone, dice, log, { lucky = false, above = false } = {}) {
  const r = dice.roll2(), col = above ? "above" : zone === "front" || zone === "rear" ? zone : "side", side = above ? (dice.d6() <= 3 ? "RW" : "LW") : zone === "left" ? "LW" : "RW"; let [loc, c] = TABLE[col][r.total - 2].split(" "); if (loc === "S") loc = side; if (m.sys.flight.rolled && (loc === "LW" || loc === "RW")) loc = loc === "LW" ? "RW" : "LW";
  const L = m.sys.loc[loc], limit = Math.ceil(L.armorMax / 10), a = Math.min(dmg, L.armor), over = dmg - a, si = Math.floor(over / 2); L.armor -= a; m.phase.damage += dmg; log.push({ t: "hit", dice: r.dice, text: `${dmg} damage to ${NAMES[loc]}: ${L.armor} armor left${si ? `, ${si} to structural integrity` : ""}` }); let n = 0;
  if (dmg > limit) n++; if (si > 0) { m.sys.si = Math.max(0, m.sys.si - si); n++; } if (lucky) n++; if (m.sys.si <= 0) return destroy(m, "structure failed", log), loc; for (let i = 0; i < n && !m.sys.status.destroyed; i++) { const x = dice.roll2(); if (x.total >= 8) crit(m, loc, c, dice, log, x.dice); else log.push({ t: "roll", dice: x.dice, text: `Critical check: ${x.total} vs 8+ → none` }); } return loc;
}
export function crit(m, loc, c, dice, log, rolled) {
  const d = m.sys.dmg, say = t => log.push({ t: "crit", dice: rolled, text: `Critical, ${NAMES[loc]}: ${t}` }), ctl = why => m.phase.queue.push({ control: why });
  switch (c) {
    case "weapon": { const l = m.items.filter(i => i.type === "mechWeapon" && i.sys.location === loc && !i.sys.destroyed).sort((a, b) => attackValue({ ...b.sys, name: b.name }) - attackValue({ ...a.sys, name: a.name })); if (!l.length) return say("no weapon there"); const x = dice.d6(), w = x >= 4 ? l[0] : l[l.length - 1]; w.sys.destroyed = true; w.dirty = true; say(`${w.name} destroyed`); if (w.sys.explosive) ammoBlast(m, 2 * (w.sys.slots || 1), dice, log); break; }
    case "sensors": d.sensors = Math.min(3, d.sensors + 1); say("sensors"); break; case "avionics": d.avionics = Math.min(3, d.avionics + 1); say("avionics"); ctl("avionics hit"); break; case "control": say("control surfaces"); ctl("control hit"); break; case "fcs": d.fcs = Math.min(3, d.fcs + 1); say("fire control"); break;
    case "gear": d.gear = true; say("landing gear"); break; case "heatsink": m.sys.heat.off = Math.min(m.sys.heat.sinks, (m.sys.heat.off || 0) + 1); say("heat sink"); break; case "crew": say("cockpit"); pilotHit(m, 1, log, "cockpit hit"); break;
    case "engine": d.engine = Math.min(3, d.engine + 1); say(`engine (${d.engine} of 3), Safe Thrust -2`); if (d.engine >= 3) { m.sys.status.shutdown = true; ctl("engine destroyed"); } break; case "bomb": { const k = Object.keys(m.sys.bombs).find(x => m.sys.bombs[x] > 0); if (k) m.sys.bombs[k]--; say(k ? "a bomb is lost" : "no bombs aboard"); break; }
    case "fuel": { const x = dice.roll2(); say(`fuel tank, explodes on 10+: ${x.total}`); if (x.total >= 10) destroy(m, "fuel tank exploded", log); break; }
  }
}
function ammoBlast(m, n, dice, log) { const s = Math.max(1, Math.floor(n / (m.sys.case ? 20 : 10))); m.sys.si = Math.max(0, m.sys.si - s); log.push({ t: "explosion", text: `Explosion: ${s} structural integrity${m.sys.case ? " (CASE)" : ""}` }); pilotHit(m, 1, log, "explosion"); if (m.sys.si <= 0) destroy(m, "torn apart by an explosion", log); }
/** Damage and criticals force control rolls, but not until the End Phase; remember them for then. */
export function endPhase(m, dice, log) { const f = m.sys.flight; if (m.phase) { f.damage = (f.damage || 0) + m.phase.damage; for (const q of m.phase.queue) if (q.control) f.causes = [...(f.causes || []), q.control]; } consciousnessCheck(m, dice, log); }
/** End Phase: control rolls, recovery, then drag for the coming turn (TW 84, 93). */
export function endTurn(m, dice, log) {
  const f = m.sys.flight, air = SCALES[f.scale]?.air; if (m.sys.status.destroyed || !f.airborne) return; const was = f.out;
  if (!was) { const list = [...(f.causes || [])]; const extra = []; if (air) extra.push({ label: "Fighter", value: -1 }); if (f.damage && air) list.push("damage in atmosphere"); const dm = Math.floor((f.damage || 0) / 20); for (const why of list) { const r = controlRoll(m, [...extra, ...(dm ? [{ label: "20+ damage", value: dm }] : [])], dice, log, why); if (!r.ok) { loseControl(m, r.margin, dice, log); break; } } }
  else if (!m.sys.status.shutdown && !m.sys.warrior.unconscious) { const r = controlRoll(m, [], dice, log, "recover"); if (r.ok) { f.out = false; f.random = false; } }
  if (m.sys.status.destroyed || !f.airborne) return; if (air) f.velocity = Math.floor(f.velocity / 2); Object.assign(f, { damage: 0, causes: [], evading: false, attack: null, overSafe: false, moved: false });
}
const RANDOM = [[25, 10], [20, 8], [15, 7], [10, 6], [5, 5]], PILOT = [[27, 9], [21, 6]];
export function resolveHeat(m, dice, log) {
  const s = m.sys, h = s.heat, t = s.turn, each = h.double ? 2 : 1, sink = Math.max(0, h.sinks - (h.off || 0)) * each, gen = (t.heatWeapons || 0) + 2 * s.dmg.engine + Math.min(15, t.heatOutside || 0), before = h.value; if (s.status.destroyed) return; h.value = Math.max(0, before + gen - sink); log.push({ t: "heat", text: `Heat ${before} + ${gen} − ${sink} = ${h.value}` });
  const roll = (tb, what) => { const n = heatStep(tb, h.value); if (!n) return true; if (n === Infinity) { log.push({ t: "heat", text: `Automatic ${what}` }); return false; } const r = dice.roll2(), ok = r.total >= n; log.push({ t: "roll", dice: r.dice, ok, text: `Avoid ${what}: ${r.total} vs ${n}+ — ${ok ? "avoided" : "FAILS"}` }); return ok; };
  if (s.status.shutdown) { if (s.dmg.engine < 3 && (h.value < 14 || roll(HEAT_SHUTDOWN, "staying shut down"))) { s.status.shutdown = false; log.push({ t: "heat", text: "Power restored" }); } } else if (!roll(HEAT_SHUTDOWN, "shutdown")) { s.status.shutdown = true; s.flight.out = true; }
  if (s.flight.airborne && !s.flight.out && !roll(RANDOM, "random movement")) { s.flight.out = true; s.flight.random = true; } const b = m.items.filter(i => i.type === "ammo" && i.sys.shots > 0 && i.sys.explosive !== false).sort((x, y) => (y.sys.damagePerShot || 0) - (x.sys.damagePerShot || 0))[0];
  if (b && !roll(HEAT_AMMO, "ammunition explosion")) { const n = b.sys.shots * (b.sys.damagePerShot || 0); b.sys.shots = 0; b.dirty = true; ammoBlast(m, n, dice, log); } if (!s.status.destroyed && !roll(PILOT, "pilot damage")) pilotHit(m, 1, log, "heat"); endPhase(m, dice, log);
}

/* ---------------------------------- Air-to-air ---------------------------------- */
const sum = parts => parts.reduce((n, x) => n + x.value, 0);
export function computeAirToAir({ attacker: A, target: T, weapon: W, mode, secondary, extra = 0 }) {
  const a = A.sys.flight, t = T.sys.flight, p = { ...W.sys, name: W.name }, parts = [], diff = Math.abs(a.altitude - t.altitude), air = SCALES[a.scale].air, d0 = distance(A.hex, T.hex), range = Math.ceil(d0 / SCALES[a.scale].hexes) + (air ? diff : 0), info = { range, los: { blocked: false, list: [], range }, bracket: null, zone: "front", cover: null, immobile: false, profile: p, loc: W.sys.location, air: true, above: air && diff > 2 }, fail = reason => ({ tn: Infinity, parts, reason, ...info });
  const bl = U.weaponBlocked(A, W); if (bl) return fail(bl); if (W.sys.ammoKey && !A.items.some(i => i.type === "ammo" && i.sys.ammoKey === W.sys.ammoKey && i.sys.shots > 0)) return fail("No ammunition"); if (a.attack) return fail("Making an air-to-ground attack"); if (a.offmap || t.offmap) return fail("Off the map"); if (air && diff >= 1 && Math.ceil(d0 / SCALES[a.scale].hexes) < diff + 1) return fail("In the dead zone above or below");
  const from = d0 ? A.hex : neighbor(A.hex, A.facing + 3), loc = W.sys.location, swap = a.rolled ? { LW: "RW", RW: "LW" }[loc] ?? loc : loc, arc = firingArc(from, A.facing, T.hex), ok = swap === "NO" ? arc === "forward" : swap === "AF" ? arc === "rear" : swap === "LW" ? ["forward", "left"].includes(arc) : ["forward", "right"].includes(arc); if (!ok) return fail(`Out of arc (${arc})`);
  const b = airBracket(range); if (b < 0 || b > airReach(p, mode)) return fail("Out of range"); info.bracket = REACH[b]; const side = Math.round(bearingSide(T.hex, from)); info.zone = hitZone(side, T.facing); const add = (step, label, value) => { if (value) parts.push({ step, label, value }); }; parts.push({ step: "G", label: "Gunnery Skill", value: A.sys.warrior.gunnery });
  for (const x of attackMods(A)) add("O", x.label, x.value); add("T", { front: "Firing at the nose", rear: "", left: "Firing at the side", right: "Firing at the side" }[info.zone], { front: 1, rear: 0, left: 2, right: 2 }[info.zone]); if (t.velocity === 0) add("T", "Target at velocity 0", -2); if (t.evading) add("T", "Target evading", 3); if (t.attack) add("T", "Target on a ground attack", -3);
  if (air && a.altitude === 1) add("O", "Flying at altitude 1", A.sys.omni ? 1 : 2); if (secondary) add("O", "Secondary target", arc === "forward" ? 1 : 2); add("O", "Weapon", airToHit(p, mode)); add("R", `${info.bracket[0].toUpperCase()}${info.bracket.slice(1)} range`, AIR_MOD[info.bracket]); if (extra) add("O", "Situational", Number(extra)); return { ...info, tn: sum(parts), parts, reason: null };
}
function bearingSide(target, from) { const d = directionTo(target, from); if (d >= 0) return d; let best = 0, m = Infinity; for (let i = 0; i < 6; i++) { const n = distance(neighbor(target, i), from); if (n < m) { m = n; best = i; } } return best; }
/** LB-X on aircraft always fire cluster at -1 (TW 238, 303). */
function airToHit(p) { if (/^LB/.test(p.name)) return -1; return Array.isArray(p.toHit) ? p.toHit[0] : p.toHit || 0; }

/* ---------------------------------- Ground-to-air ---------------------------------- */
/** The hex of the flight path nearest the shooter (TW 105, 109). */
export function nearestOnPath(T, hex) { let best = null, n = Infinity, i = -1; (T.sys.flight.path || []).forEach((h, k) => { const d = distance(h, hex); if (d < n) { n = d; best = h; i = k; } }); if (best && n === 0 && i > 0) return { hex: T.sys.flight.path[i - 1], dir: best.dir, n: 0 }; return best ? { hex: best, dir: best.dir, n } : null; }
export function computeGroundToAir({ attacker: A, target: T, weapon: W, mode, secondary, extra = 0 }, C) {
  const f = T.sys.flight, p = C.profile({ ...W.sys, name: W.name }, mode), parts = [], near = nearestOnPath(T, A.hex), range = (near?.n ?? 0) + 2 * f.altitude, info = { range, los: { blocked: false, list: [], range }, bracket: null, zone: "front", cover: null, immobile: false, profile: p, loc: W.sys.location }, fail = reason => ({ tn: Infinity, parts, reason, ...info });
  const bl = C.weaponBlocked(A, W); if (bl) return fail(bl); if (U.isInfantry(A) && !A.sys.antiAir) return fail("Infantry cannot attack aircraft"); if (!near) return fail("It did not cross this map"); if (f.altitude > 8) return fail("Too high"); const arc = C.arcProblem(A, W, near.hex); if (arc && near.n > 0) return fail(arc); const b = C.bracket(p, range); if (!b) return fail("Out of range"); info.bracket = b; if (p.ammoKey && !C.ammoFor(A, W, mode)?.length) return fail("No ammunition");
  const add = (step, label, value) => { if (value) parts.push({ step, label, value }); }, amm = U.attackerMove(A, AMM[A.sys.turn.mode] || 0); parts.push({ step: "G", label: "Gunnery Skill", value: A.sys.warrior.gunnery }); add("A", U.pastMode(A, A.sys.turn.mode), amm); if (A.sys.status.prone) add("A", "Firing while prone", 2); for (const x of C.selfMods(A, W)) add("O", x.label, x.value);
  // The craft shows its nose to units still ahead of the point it passes nearest (TW 236, 248).
  info.zone = near.n === 0 ? "front" : hitZone(bearingSide(near.hex, A.hex), near.dir); add("T", { front: "Firing at the nose", left: "Firing at the side", right: "Firing at the side", rear: "" }[info.zone], { front: 1, left: 2, right: 2, rear: 0 }[info.zone]); if (f.altitude === 1) add("T", near.n <= 1 ? "Low aircraft, near its path" : "Low aircraft", near.n <= 1 ? 1 : 3);
  const h = Array.isArray(p.toHit) ? p.toHit[["short", "medium", "long"].indexOf(b)] : p.toHit; if (p.types.includes("F")) add("O", "Flak", -2); add("O", h < 0 ? "Accurate weapon" : "Inaccurate weapon", h || 0); if (secondary) add("O", "Secondary target", 1); add("R", `${b[0].toUpperCase()}${b.slice(1)} range`, { short: 0, medium: 2, long: 4 }[b]); if (extra) add("O", "Situational", Number(extra)); return { ...info, tn: sum(parts), parts, reason: null };
}

/* ---------------------------------- Air-to-ground ---------------------------------- */
export const ATTACKS = { strafe: { label: "Strafe", max: 5, mod: 4, alt: 3, drop: 0 }, strike: { label: "Strike", max: 1, mod: 2, alt: 5, drop: 1 }, dive: { label: "Dive-bomb", max: 1, mod: 2, alt: 5, drop: 2 }, bomb: { label: "Altitude bomb", max: 10, mod: 2, alt: 10, drop: 0 } };
export function attackProblem(m, type, alt) { const k = ATTACKS[type]; if (!k) return null; if (alt > k.alt) return `${k.label} needs altitude ${k.alt} or lower`; if (type === "strike" && alt <= 1) return "Cannot strike from altitude 1"; if (alt - k.drop < 1) return "Would drop into the ground"; if (["dive", "bomb"].includes(type) && !bombCount(m)) return "No bombs aboard"; return null; }
export const strafes = w => (w.sys.types || []).some(t => t === "DE" || t === "P") && !w.sys.ammoKey;
export const frontal = w => ["NO", "LW", "RW"].includes(w.sys.location) && !w.sys.rear;
export function computeAirToGround({ map, attacker: A, target: T, weapon: W, extra = 0 }) {
  const f = A.sys.flight, k = f.attack, p = { ...W.sys, name: W.name }, parts = [], h = k?.hexes.find(x => same(x, T.hex)), info = { zone: h ? hitZone((h.dir + 3) % 6, T.facing) : "front", profile: p, bracket: "short", range: 0, loc: W.sys.location }, fail = reason => ({ tn: Infinity, parts, reason, ...info });
  const b = U.weaponBlocked(A, W); if (b) return fail(b); if (!h) return fail("Not in the attack path"); if (!frontal(W)) return fail("Only nose and wing weapons bear"); if (k.type === "strafe" && !strafes(W)) return fail("Only energy weapons without ammunition strafe"); if (T.kind === "aero") return fail("Aircraft");
  if (f.altitude === 1) { const front = neighbor(T.hex, (h.dir + 3) % 6), lift = (map.at(front).level || 0) + (map.at(front).building || 0) - map.ground(T.hex) - (T.sys.elevation || 0); if (lift >= 2) return fail("Target is in a dead zone"); }
  const add = (label, value) => { if (value) parts.push({ step: "O", label, value }); }; parts.push({ step: "G", label: "Gunnery Skill", value: A.sys.warrior.gunnery }); add(ATTACKS[k.type].label, ATTACKS[k.type].mod); for (const x of attackMods(A)) add(x.label, x.value); add("Target movement", T.sys.turn.tmm || 0); if (U.airborne(T)) add("Airborne target", 1); if (U.isBattleArmor(T)) add("Battle armor", 1);
  const tt = targetTerrain(map, U.losUnit(T)); if (tt) add(tt.label, tt.value); if (k.type === "strafe" && f.altitude === 1) { const n = neighbor(T.hex, (h.dir + 3) % 6), c = map.at(n); if (c.woods) add("Woods ahead of the target", c.woods); } if (f.altitude === 1) add("Flying at altitude 1", 2); if (T.immobileNow) add("Immobile target", -4); add("Weapon", airToHit(p)); if (extra) add("Situational", Number(extra)); return { ...info, tn: sum(parts), parts, reason: null };
}
export function bombTarget(m) { const f = m.sys.flight, parts = [{ label: "Gunnery Skill", value: m.sys.warrior.gunnery }, { label: "Bombing", value: 2 }, ...attackMods(m)]; if (f.attack?.type === "bomb") parts.push({ label: "Altitude", value: f.altitude }); return { tn: sum(parts), parts }; }
/** Drop one bomb. `strike(hex, damage, center)` applies it to everything standing there. */
export function dropBomb(m, type, hex, dice, log, strike) {
  const { tn } = bombTarget(m), r = dice.roll2(), ok = tn <= 2 || (tn <= 12 && r.total >= tn); let at = hex; if (ok) log.push({ t: "hit", dice: r.dice, text: `Bomb: ${r.total} vs ${tn}, on target` }); else { const d = dice.d6(), n = tn - r.total; at = hex; for (let i = 0; i < n; i++) at = neighbor(at, d - 1); log.push({ t: "miss", dice: r.dice, text: `Bomb: ${r.total} vs ${tn}, drifts ${n} hex${n > 1 ? "es" : ""}` }); }
  if (type === "cluster") { strike(at, 5, at); for (let i = 0; i < 6; i++) strike(neighbor(at, i), 5, at); } else strike(at, 10, at); return at;
}
export { key };
