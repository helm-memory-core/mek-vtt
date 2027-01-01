/** Combat vehicles: movement allowance, hit locations, motive damage and critical hits (TW 192-199). */
import { firingArc } from "./hex.mjs"; import { destroy, groupings } from "./damage.mjs"; import { shieldedByRiders } from "./units.mjs"; import { loseTroops, hurtTrooper, randomTrooper, isPlatoon } from "./infantry.mjs";
export const NAMES = { FR: "Front", RS: "Right Side", LS: "Left Side", RR: "Rear", TU: "Turret", RO: "Rotor", BD: "Body" };
export const MOTIVES = { tracked: "Tracked", wheeled: "Wheeled", hover: "Hover", vtol: "VTOL", wige: "WiGE", naval: "Naval", hydrofoil: "Hydrofoil", submarine: "Submarine" };
export const flies = m => ["vtol", "wige"].includes(m.sys.motive);
export const slips = m => ["vtol", "wige", "hover"].includes(m.sys.motive);

/* ---------------------------------- State ---------------------------------- */
export function movement(m) {
  const s = m.sys, d = s.dmg; let c = Math.max(0, s.walk - (d.mpLost || 0) - (m.clampLoad ? 1 : 0)); if (d.immobile || d.engine || s.status.destroyed) c = 0;
  return { walk: c, run: d.stunned || d.flight ? 0 : Math.ceil(c * 1.5), jump: 0, damagedWalk: c };
}
/** Losing all MP to damage does not make a vehicle an immobile target; a 12 on the motive table or an engine hit does (TW 193). */
export const immobile = m => !!(m.sys.dmg.immobile || m.sys.dmg.engine || m.sys.dmg.crewKilled);
export const locationLost = (m, loc) => !!m.sys.loc[loc] && m.sys.loc[loc].isMax > 0 && m.sys.loc[loc].is <= 0;
export function weaponBlocked(m, w) {
  const d = m.sys.dmg, loc = w.sys.location; if (d.stunned) return "Crew stunned"; if (d.sensors >= 4) return "Sensors destroyed"; if (d.engine && ["energy", "pulse"].includes(w.sys.category)) return "No engine power";
  if (d.turretJam && m.sys.turn.fixing === "turret") return "Crew is freeing the turret";
  if (["LS", "RS", "RR"].includes(loc) && (m.riders ?? []).some(r => !r.sys.status.destroyed && r.sys.status.carriedMode === "outside" && r.sys.troopers.some((t, i) => t.hp > 0 && RIDE[i] === loc))) return "Blocked by riding battle armor";
  return null;
}
export const RIDE = ["RS", "RS", "LS", "LS", "RR", "RR"];
export function attackMods(m, w) {
  const d = m.sys.dmg, out = []; if (d.sensors) out.push({ label: "Sensor hits", value: d.sensors }); if (d.commander) out.push({ label: "Commander hit", value: 1 }); if (d.copilot) out.push({ label: "Co-pilot hit", value: 1 }); if (d.flight) out.push({ label: "Flight stabilizer", value: 1 });
  if (d.stab?.[w.sys.location]) { const a = { walk: 1, run: 2 }[m.sys.turn.mode] || 0; if (a) out.push({ label: "Stabilizer hit", value: a }); } return out;
}
export const turretFacing = m => (m.facing + (m.sys.dmg.turretJam || m.sys.dmg.turretLock ? m.sys.dmg.lockedAt || 0 : m.sys.turn.turret || 0)) % 6;
export function arcProblem(m, w, to) {
  const loc = w.sys.location, a = firingArc(m.hex, loc === "TU" ? turretFacing(m) : m.facing, to), want = { FR: "forward", TU: "forward", LS: "left", RS: "right", RR: "rear", BD: "forward" }[loc] ?? "forward";
  return a === want ? null : loc === "TU" ? "Out of arc; turn the turret" : `Out of arc (${a === "forward" ? "front" : a})`;
}

/* ------------------------------ Driving rolls ------------------------------ */
export function drivingMods(m) {
  const d = m.sys.dmg, o = []; for (const [k, v, l] of [["m1", 1, "Minor motive damage"], ["m2", 2, "Moderate motive damage"], ["m3", 3, "Heavy motive damage"], ["driver", 2, "Driver hit"], ["pilot", 2, "Pilot hit"], ["commander", 1, "Commander hit"], ["flight", 3, "Flight stabilizer"]]) if (d[k]) o.push({ label: l, value: v }); if (m.sys.turn.erratic) o.push({ label: "Erratic maneuvers", value: 1 }); return o;
}
export function drivingRoll(m, extra, dice, log, why) {
  const tn = [...drivingMods(m), ...extra].reduce((n, x) => n + x.value, m.sys.warrior.piloting), r = dice.roll2(), ok = tn <= 2 || (tn <= 12 && r.total >= tn);
  log.push({ t: "psr", dice: r.dice, ok, text: `Driving roll (${why}): ${r.total} vs ${tn} — ${ok ? "in control" : "FAILS"}` }); return { ok, margin: tn - r.total };
}

/* ------------------------------ Hit locations ------------------------------ */
/** [location, flag]; S is the side struck. m = motive roll, c = critical roll (TW 193, 196). */
const GROUND = {
  front: { 2: "FR c", 3: "FR m", 4: "FR m", 5: "RS m", 6: "FR", 7: "FR", 8: "FR", 9: "LS m", 10: "TU", 11: "TU", 12: "TU c" },
  rear: { 2: "RR c", 3: "RR m", 4: "RR m", 5: "LS m", 6: "RR", 7: "RR", 8: "RR", 9: "RS m", 10: "TU", 11: "TU", 12: "TU c" },
  side: { 2: "S c", 3: "S m", 4: "S m", 5: "FR m", 6: "S", 7: "S", 8: "S c", 9: "RR m", 10: "TU", 11: "TU", 12: "TU c" }
};
const VTOL = {
  front: { 2: "FR c", 3: "RO", 4: "RO", 5: "RS", 6: "FR", 7: "FR", 8: "FR", 9: "LS", 10: "RO", 11: "RO", 12: "RO c" },
  rear: { 2: "RR c", 3: "RO", 4: "RO", 5: "LS", 6: "RR", 7: "RR", 8: "RR", 9: "RS", 10: "RO", 11: "RO", 12: "RO c" },
  side: { 2: "S c", 3: "RO", 4: "RO", 5: "FR", 6: "S", 7: "S", 8: "S c", 9: "RR", 10: "RO", 11: "RO", 12: "RO c" }
};
export function hitLocation(m, zone, total) {
  const side = zone === "left" ? "LS" : "RS", col = zone === "front" || zone === "rear" ? zone : "side", [l, flag] = (m.sys.motive === "vtol" ? VTOL : GROUND)[col][total].split(" ");
  let loc = l === "S" ? side : l; if (loc === "TU" && !(m.sys.loc.TU.isMax > 0)) loc = col === "front" ? "FR" : col === "rear" ? "RR" : side; return { loc, crit: flag === "c", motive: flag === "m" };
}
export function hit(m, dmg, zone, dice, log, { aimed = null, weaponDamage = true, noRiders = false } = {}) {
  let h; if (aimed) h = { loc: aimed }; else { const r = dice.roll2(); h = hitLocation(m, zone, r.total); h.dice = r.dice; }
  log.push({ t: "hit", dice: h.dice, text: `${dmg} damage to ${NAMES[h.loc]}${h.crit ? " (critical chance)" : h.motive ? " (motive check)" : ""}` });
  if (!noRiders) dmg = shieldedByRiders(m, h.loc, dmg, dice, log);
  applyDamage(m, h.loc, dmg, dice, log, { weaponDamage });
  if (h.motive && !m.sys.status.destroyed) motiveRoll(m, zone, dice, log);
  if (h.crit && !m.sys.status.destroyed) critRoll(m, h.loc, dmg, dice, log);
  return h.loc;
}
export function applyDamage(m, loc, dmg, dice, log, { weaponDamage = true, internal = false } = {}) {
  if (dmg <= 0) return; const L = m.sys.loc[loc], rotor = loc === "RO"; if (rotor && weaponDamage) dmg = Math.ceil(dmg / 10);
  let left = dmg; if (!internal) { const a = Math.min(left, L.armor); L.armor -= a; left -= a; m.phase.damage += a; if (a) log.push({ t: "armor", text: `${NAMES[loc]}: ${a} armor, ${L.armor} left` }); }
  if (rotor) { m.phase.queue.push({ mp: 1 }); log.push({ t: "note", text: "Rotor damage: -1 Cruising MP at the end of the phase" }); }
  if (left > 0) {
    const s = Math.min(left, L.is); L.is -= s; m.phase.damage += s; log.push({ t: "structure", text: `${NAMES[loc]}: ${s} internal structure, ${L.is} left` });
    if (L.is <= 0) { if (m.sys.elevation > 0) m.crashedInAir = true; return destroy(m, rotor ? "rotor destroyed" : `${NAMES[loc].toLowerCase()} destroyed`, log); }
    critRoll(m, loc, dmg, dice, log);
  }
}
/** Motive System Damage Table. The effect waits for the end of the phase (TW 193). */
export function motiveRoll(m, zone, dice, log) {
  if (m.sys.motive === "vtol") return; const r = dice.roll2(), t = { wheeled: 2, hover: 3, hydrofoil: 3, wige: 4 }[m.sys.motive] || 0, d = { rear: 1, left: 2, right: 2 }[zone] || 0, n = r.total + t + d;
  const [text, q] = n <= 5 ? ["no effect"] : n <= 7 ? ["minor damage, +1 to driving rolls", { flag: "m1" }] : n <= 9 ? ["moderate damage, -1 Cruising MP", { flag: "m2", mp: 1 }] : n <= 11 ? ["heavy damage, Cruising MP halved", { flag: "m3", half: true }] : ["IMMOBILIZED", { immobile: true }];
  log.push({ t: n >= 10 ? "crit" : "roll", dice: r.dice, text: `Motive system: ${r.total}${t + d ? ` + ${t + d}` : ""} → ${text}` }); if (q) m.phase.queue.push(q);
}

/* ------------------------------- Critical hits ------------------------------ */
const CRITS = {
  FR: ["driver", "malfunction", "stabilizer", "sensors", "commander", "weapon", "crew"], SIDE: ["cargo", "malfunction", "stunned", "stabilizer", "weapon", "engine", "fuel"], RR: ["malfunction", "cargo", "stabilizer", "weapon", "engine", "ammo", "fuel"], TU: ["stabilizer", "jam", "malfunction", "lock", "weapon", "ammo", "blown"]
};
const VCRITS = { FR: ["copilot", "malfunction", "stabilizer", "sensors", "pilot", "weapon", "crew"], SIDE: ["malfunction", "cargo", "stabilizer", "weapon", "engine", "ammo", "fuel"], RR: ["cargo", "malfunction", "stabilizer", "weapon", "sensors", "engine", "fuel"], RO: ["rotor", "rotor", "rotor", "flight", "flight", "rotorsgone", "rotorsgone"] };
const live = (m, loc) => m.items.filter(i => i.type === "mechWeapon" && i.sys.location === loc && !i.sys.destroyed), bins = m => m.items.filter(i => i.type === "ammo" && i.sys.shots > 0);
function applies(m, loc, k) {
  const d = m.sys.dmg; switch (k) {
    case "malfunction": return live(m, loc).some(i => !i.sys.malfunction); case "weapon": return live(m, loc).length > 0; case "stabilizer": return !d.stab?.[loc] && live(m, loc).length > 0; case "cargo": return (m.riders ?? []).some(r => r.sys.status.carriedMode === "inside" && !r.sys.status.destroyed);
    case "sensors": return d.sensors < 4; case "engine": return !d.engine; case "lock": case "jam": return !d.turretLock; case "flight": return !d.flight; case "ammo": return bins(m).length > 0 || live(m, loc).length > 0; case "fuel": return m.sys.ice || !d.engine; default: return true;
  }
}
export function critRoll(m, loc, weaponDmg, dice, log) {
  if (m.sys.status.destroyed) return; const col = (m.sys.motive === "vtol" ? VCRITS : CRITS)[loc === "LS" || loc === "RS" ? "SIDE" : loc]; if (!col) return; const r = dice.roll2();
  if (r.total <= 5) return void log.push({ t: "roll", dice: r.dice, text: `Critical check, ${NAMES[loc]}: ${r.total} → none` });
  let i = r.total - 6, n = 0; while (n < 7 && !applies(m, loc, col[i])) { i = (i + 1) % 7; n++; } if (n === 7) return; crit(m, loc, col[i], weaponDmg, r, dice, log);
}
function stun(m, log) { const d = m.sys.dmg; if (d.commander && d.driver) return killCrew(m, log); m.phase.queue.push({ stun: 1 }); log.push({ t: "crit", text: "Crew stunned: cruising speed at most and no attacks next turn" }); }
function killCrew(m, log) { m.sys.dmg.crewKilled = true; if (m.sys.elevation > 0) m.crashedInAir = true; destroy(m, "crew killed", log); }
function worth(i) { const d = i.sys.damage; return (Array.isArray(d) ? d[0] : d || 0) + (Array.isArray(i.sys.cluster) ? i.sys.cluster[0] : i.sys.cluster || 0) * (i.sys.perHit || 1); }
export function crit(m, loc, k, weaponDmg, r, dice, log) {
  const d = m.sys.dmg, say = text => log.push({ t: "crit", dice: r?.dice, text: `Critical, ${NAMES[loc]}: ${text}` });
  switch (k) {
    case "driver": say("driver hit, +2 to driving rolls"); if (d.driver) stun(m, log); else d.driver = true; break;
    case "commander": say("commander hit, +1 to attacks and driving rolls"); d.commander = true; stun(m, log); break;
    case "copilot": say("co-pilot hit, +1 to attacks"); if (d.copilot) killCrew(m, log); else d.copilot = true; break;
    case "pilot": say("pilot hit, +2 to driving rolls"); if (d.pilot) return killCrew(m, log); d.pilot = true; if (m.sys.elevation > 0 && !drivingRoll(m, [], dice, log, "pilot hit").ok) { m.sys.elevation--; log.push({ t: "note", text: `Drops to elevation ${m.sys.elevation}` }); if (m.sys.elevation <= 0 && !canLand(m)) crash(m, dice, log); } break;
    case "malfunction": { const l = live(m, loc).filter(i => !i.sys.malfunction), w = l[Math.floor(dice.rng() * l.length)]; w.sys.malfunction = true; w.dirty = true; say(`${w.name} malfunctions`); break; }
    case "weapon": { const l = live(m, loc).sort((a, b) => worth(b) - worth(a)), x = dice.d6(), w = x >= 4 ? l[0] : l[l.length - 1]; w.sys.destroyed = true; w.dirty = true; say(`${w.name} destroyed (${x >= 4 ? "attacker" : "defender"} chooses)`); if (w.sys.explosive) { log.push({ t: "explosion", text: `${w.name} EXPLODES` }); explode(m, loc, 2 * (w.sys.slots || 1), dice, log); } break; }
    case "stabilizer": (d.stab ??= {})[loc] = true; say("stabilizer hit, movement penalty doubled for its weapons"); break;
    case "sensors": d.sensors++; say(`sensors hit (${d.sensors} of 4)`); break;
    case "stunned": say("crew shaken"); stun(m, log); break;
    case "crew": say("crew killed"); killCrew(m, log); break;
    case "cargo": { const l = m.riders.filter(x => x.sys.status.carriedMode === "inside" && !x.sys.status.destroyed), p = l[Math.floor(dice.rng() * l.length)]; say(`passengers hit: ${p.name}`); if (isPlatoon(p)) loseTroops(p, weaponDmg, dice, log); else for (const g of groupings(weaponDmg)) hurtTrooper(p, randomTrooper(p, dice), g, log); break; }
    case "engine": say("engine hit"); engineHit(m, dice, log); break;
    case "fuel": if (m.sys.ice) { say("fuel tank explodes"); if (m.sys.elevation > 0) m.crashedInAir = true; for (const p of m.riders ?? []) { p.sys.status.destroyed = true; p.sys.status.reason = "fuel explosion"; } destroy(m, "fuel tank exploded", log); } else { say("engine hit"); engineHit(m, dice, log); } break;
    case "ammo": { const b = bins(m); if (!b.length) return crit(m, loc, "weapon", weaponDmg, r, dice, log); const boom = b.filter(i => i.sys.explosive !== false), n = Math.ceil(boom.reduce((t, i) => t + i.sys.shots * (i.sys.damagePerShot || 0), 0)); for (const i of b) { i.sys.shots = 0; i.dirty = true; } say("ammunition hit"); if (n) { log.push({ t: "explosion", text: `All ammunition EXPLODES: ${n} points` }); explode(m, loc, n, dice, log); } break; }
    case "jam": d.lockedAt = m.sys.turn.turret || 0; if (d.jams) { d.turretLock = true; say("turret locks for good"); } else { d.turretJam = true; d.jams = 1; say("turret jams; spend a turn fixing it"); } break;
    case "lock": if (!d.turretJam) d.lockedAt = m.sys.turn.turret || 0; d.turretLock = true; say("turret locks for good"); break;
    case "blown": say("turret blown off"); destroy(m, "turret blown off", log); break;
    case "rotor": say("rotor damaged, -1 Cruising MP"); m.phase.queue.push({ mp: 1 }); break;
    case "flight": d.flight = true; say("flight stabilizer hit"); break;
    case "rotorsgone": say("rotor destroyed"); m.crashedInAir = m.sys.elevation > 0; destroy(m, "rotor destroyed", log); break;
  }
}
function explode(m, loc, n, dice, log) {
  if (m.sys.case) { const L = m.sys.loc.RR, a = Math.min(L.armor, n); L.armor -= a; log.push({ t: "armor", text: `CASE vents the blast through the rear: ${a} armor lost` }); return stun(m, log); }
  applyDamage(m, loc, n, dice, log, { internal: true, weaponDamage: false });
}
/** Can a flyer set down where it is? (TW 54-55) */
export function canLand(m) { const t = m.map?.at(m.hex) ?? {}; return !(t.woods || t.building || t.rough || t.rubble || t.foliage || t.swamp || ((t.depth || t.water) && m.sys.motive !== "wige")); }
function engineHit(m, dice, log) {
  const d = m.sys.dmg, t = m.map?.at(m.hex) ?? {}; d.engine = true; if (!d.turretJam && !d.turretLock) d.lockedAt = m.sys.turn.turret || 0; if (!flies(m)) d.turretLock = true; if (!(m.sys.elevation > 0)) return;
  // Over anything but clear, paved, rough or building hexes there is no saving it (TW 197, 199).
  if (t.woods || t.depth || t.rubble || t.swamp) { if (m.sys.motive === "vtol") { m.crashedInAir = true; return destroy(m, "lost its engine in flight", log); } return crash(m, dice, log); }
  if (drivingRoll(m, m.sys.motive === "vtol" ? [{ label: "Emergency landing", value: 4 }] : [], dice, log, "emergency landing").ok) { m.sys.elevation = 0; log.push({ t: "note", text: "Makes an emergency landing and cannot move again" }); }
  else if (m.sys.motive === "vtol") { m.crashedInAir = true; destroy(m, "crashed after losing its engine", log); } else crash(m, dice, log);
}
/** VTOL and WiGE crashes (TW 68): hexes moved x tonnage / 10, in 5-point groups. */
export function crash(m, dice, log, zone = "front") {
  const n = Math.ceil((m.sys.turn.hexes || 0) * m.sys.tonnage / 10), before = Object.values(m.sys.loc).reduce((t, L) => t + L.is, 0); m.sys.elevation = 0; m.crashed = true;
  log.push({ t: "fall", text: `${m.name} CRASHES: ${n} damage` }); for (const g of groupings(n)) { if (m.sys.status.destroyed) return; hit(m, g, zone, dice, log, { weaponDamage: false }); }
  if (m.sys.status.destroyed) return; if (m.sys.motive === "vtol" && Object.values(m.sys.loc).reduce((t, L) => t + L.is, 0) < before) return destroy(m, "exploded on impact", log);
  if (!canLand(m)) return destroy(m, "crashed in terrain it cannot land in", log); m.sys.turn.noFire = "Crashed this turn";
}
/** A 'Mech's fist or foot always takes a VTOL's rotor with it (TW 197). */
export function rotorTorn(m, log) { m.crashedInAir = m.sys.elevation > 0; destroy(m, "rotor torn off by a physical attack", log); }

export function endPhase(m, dice, log) {
  const d = m.sys.dmg, q = m.phase?.queue ?? []; if (m.sys.status.destroyed) return; let cruise = Math.max(0, m.sys.walk - (d.mpLost || 0)), moved = false;
  for (const e of q) { if (e.flag) d[e.flag] = true; if (e.mp) { cruise = Math.max(0, cruise - e.mp); moved = true; } if (e.half) { cruise = Math.ceil(cruise / 2); moved = true; } if (e.immobile) d.immobile = true; if (e.stun) d.stunNext = (d.stunNext || 0) + 1; }
  if (moved) { d.mpLost = m.sys.walk - cruise; log.push({ t: "note", text: `Cruising MP is now ${cruise}` }); }
  if (!q.length) return; const depth = m.map?.at(m.hex)?.depth || 0;
  if (d.immobile && m.sys.motive === "hover" && depth >= 1) return destroy(m, "immobilized over water and sank", log);
  if (m.sys.elevation > 0 && (cruise === 0 || d.immobile)) { if (m.sys.motive === "wige") crash(m, dice, log); else if (!d.engine) { log.push({ t: "crit", text: "No MP left in flight" }); engineHit(m, dice, log); } }
}
