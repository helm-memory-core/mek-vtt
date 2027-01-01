/**
 * Damage, critical hits, explosions, falls and end-of-phase resolution (CR 84-99, 110-117).
 *
 * Application and resolution are separate steps in the rules. `applyDamage` marks everything off at once, while
 * falls, Piloting Skill Rolls and consciousness wait in `m.phase` until `endPhase` is called.
 */
import { HIT_LOCATION, TRANSFER, TORSOS, ARMS, LEGS, LOCATION_NAMES, CONSCIOUSNESS, LOCATIONS } from "./tables.mjs";
import * as INF from "./infantry.mjs";
import * as U from "./units.mjs";
import { INERT, slots, locGone, locDown, engineHits, gyroDestroyed, psrModifiers, unconscious, piloting, isImmobile, heavyGyro, eachSlot } from "./mech.mjs";

const applicable = s => !s.hit && !INERT.has(s.type);
/** Start tracking a phase. Must be called before any damage is applied in that phase. */
export function beginPhase(m) {
  if (!U.isMech(m)) return U.beginPhase(m);
  m.phase = { damage: 0, pilotHits: 0, psr: [], start: {}, gyro: 0, legCrits: {}, legLost: [], gyroWasDown: gyroDestroyed(m), fired: m.phase?.fired ?? [] };
  for (const l of LOCATIONS) m.phase.start[l] = !locGone(m, l) && slots(m, l).some(applicable);
  return m;
}
export function pilotHit(m, n, log, why) {
  if (m.sys.warrior.dead) return;
  m.sys.warrior.hits = Math.min(6, m.sys.warrior.hits + n); m.phase.pilotHits += n;
  log.push({ t: "pilot", text: `MechWarrior takes ${n} hit${n > 1 ? "s" : ""} (${why}); ${m.sys.warrior.hits}/6` });
  if (m.sys.warrior.hits >= 6) { m.sys.warrior.dead = true; destroy(m, "MechWarrior killed", log); }
}
export function destroy(m, reason, log) {
  if (m.sys.status.destroyed) return;
  m.sys.status.destroyed = true; m.sys.status.reason = reason;
  log.push({ t: "destroyed", text: `${m.name} is DESTROYED: ${reason}` });
}
function checkEngine(m, log) { if (engineHits(m) >= 3) destroy(m, "three engine hits", log); }

function afterLocationLost(m, loc, dice, log) {
  if (loc === "HD") { if (!m.sys.warrior.dead) { m.sys.warrior.dead = true; m.sys.warrior.hits = 6; } destroy(m, "head destroyed", log); }
  if (loc === "CT") destroy(m, "center torso destroyed", log);
  if (loc === "LT" || loc === "RT") {
    const arm = loc === "LT" ? "LA" : "RA";
    if (!locGone(m, arm)) { m.sys.loc[arm].gone = true; log.push({ t: "crit", text: `${LOCATION_NAMES[arm]} falls off with the torso` }); }
  }
  if (LEGS.includes(loc)) m.phase.legLost.push(loc);
  checkEngine(m, log);
}
/** Explosive and still loaded? */
function explosive(m, s) {
  const it = m.items.find(i => i.uid === s.uid);
  if (s.type === "ammo") return !!it && it.sys.explosive !== false && (it.sys.shots ?? 0) > 0;
  if (s.type === "weapon") return !!it?.sys.explosive;
  return false;
}

/**
 * Apply one hit to one location (steps 1-6, CR 87).
 * @param {object} o  rear: strikes rear armor; internal: explosion damage that ignores armor
 */
export function applyDamage(m, loc, dmg, dice, log, { rear = false, tac = false, critMod = 0, head = true } = {}) {
  if (dmg <= 0) return;
  if (loc === "HD" && head && !locGone(m, "HD")) pilotHit(m, 1, log, "head hit");
  let left = dmg, at = loc;
  const first = at;
  while (left > 0 && at) {
    const L = m.sys.loc[at];
    if (locGone(m, at)) { at = TRANSFER[at]; continue; }
    const f = rear && TORSOS.includes(at) ? "rear" : "armor";
    const a = Math.min(left, L[f]); L[f] -= a; left -= a; m.phase.damage += a;
    if (a) log.push({ t: "armor", text: `${LOCATION_NAMES[at]}${f === "rear" ? " (rear)" : ""}: ${a} armor, ${L[f]} left` });
    if (left > 0) left = structureDamage(m, at, left, dice, log, critMod);
    hullBreach(m, at, dice, log);
    if (left > 0) at = TRANSFER[at];
  }
  if (tac) {
    let t = first; while (t && locGone(m, t)) t = TRANSFER[t];
    if (t) { log.push({ t: "crit", text: `Through-armor critical chance: ${LOCATION_NAMES[t]}` }); critCheck(m, t, dice, log); }
  }
}
function structureDamage(m, loc, dmg, dice, log, critMod = 0) {
  const L = m.sys.loc[loc], a = Math.min(dmg, L.is);
  L.is -= a; m.phase.damage += a;
  log.push({ t: "structure", text: `${LOCATION_NAMES[loc]}: ${a} internal structure, ${L.is} left` });
  if (L.is > 0) critCheck(m, loc, dice, log, critMod);
  else {
    log.push({ t: "structure", text: `${LOCATION_NAMES[loc]} destroyed` });
    const live = slots(m, loc).filter(applicable);
    if (live.some(s => explosive(m, s))) {
      const n = critNumber(dice, log, critMod, loc, true);
      for (let i = 0; i < n; i++) {
        const s = pickSlot(m, loc, dice); if (!s) break;
        s.hit = true;
        if (explosive(m, s)) { log.push({ t: "crit", text: `Critical in destroyed ${LOCATION_NAMES[loc]}: ${s.name}` }); explode(m, loc, s, dice, log); }
      }
    }
    afterLocationLost(m, loc, dice, log);
  }
  return dmg - a;
}
function critNumber(dice, log, mod, loc, destroyed = false) {
  const r = dice.roll2(), total = Math.min(12, r.total + mod);
  const n = total <= 7 ? 0 : total <= 9 ? 1 : total <= 11 ? 2 : 3;
  log.push({ t: "roll", dice: r.dice, text: `Critical check, ${LOCATION_NAMES[loc]}: ${r.total}${mod ? ` ${mod > 0 ? "+" : "−"} ${Math.abs(mod)}` : ""} → ${n === 3 && !TORSOS.includes(loc) && !destroyed ? "blown off" : n ? `${n} critical${n > 1 ? "s" : ""}` : "none"}` });
  return n;
}
/** Roll on the Determining Critical Hits Table (CR 91) and apply the result. */
export function critCheck(m, loc, dice, log, mod = 0) {
  const n = critNumber(dice, log, mod, loc);
  if (n === 3 && !TORSOS.includes(loc)) {
    m.sys.loc[loc].gone = true;
    log.push({ t: "crit", text: `${LOCATION_NAMES[loc]} BLOWN OFF` });
    afterLocationLost(m, loc, dice, log); return;
  }
  for (let i = 0; i < n; i++) applyCrit(m, loc, dice, log);
}
/** Assign one critical hit, transferring inward only if the location started the phase with nothing to hit (CR 95). */
function applyCrit(m, loc, dice, log) {
  let at = loc;
  while (at) {
    if (!locGone(m, at)) {
      const s = pickSlot(m, at, dice);
      if (s) { critSlot(m, at, s, dice, log); return; }
      if (m.phase.start[at]) { log.push({ t: "crit", text: `Critical in ${LOCATION_NAMES[at]} has nothing left to hit` }); return; }
    }
    if (at === "CT" || at === "HD") return;
    at = TRANSFER[at];
  }
}
function pickSlot(m, loc, dice) {
  const S = slots(m, loc); if (!S.some(applicable)) return null;
  if (S.length <= 6) { for (;;) { const s = S[dice.d6() - 1]; if (s && applicable(s)) return s; } }
  const top = S.slice(0, 6), bot = S.slice(6, 12), t = top.some(applicable), b = bot.some(applicable);
  for (;;) {
    const block = t && b ? (dice.d6() <= 3 ? top : bot) : t ? top : bot, s = block[dice.d6() - 1];
    if (s && applicable(s)) return s;
  }
}
/** Mark a slot and apply what it does. */
export function critSlot(m, loc, s, dice, log) {
  const it = m.items.find(i => i.uid === s.uid);
  // Autocannons shrug off the first critical; a one-slot autocannon's only slot can be hit twice (CR 183).
  if (s.type === "weapon" && it?.sys.autocannon && slots(m, loc).filter(x => x.uid === s.uid).length === 1 && !(s.hits > 0)) {
    s.hits = 1; log.push({ t: "crit", text: `Critical: ${s.name} (${loc}) damaged but still working` }); return;
  }
  const already = slotsOf(m, s.uid).filter(x => x.hit).length;
  s.hit = true;
  log.push({ t: "crit", text: `Critical: ${s.name} (${loc})` });
  switch (s.type) {
    case "cockpit": m.sys.warrior.dead = true; m.sys.warrior.hits = 6; destroy(m, "cockpit hit, MechWarrior killed", log); break;
    case "engine": checkEngine(m, log); break;
    case "gyro": m.phase.gyro++; break;
    case "hip": case "upperleg": case "lowerleg": (m.phase.legCrits[loc] ??= []).push(s.type); break;
    case "ammo": if (explosive(m, s)) explode(m, loc, s, dice, log); break;
    case "weapon": if (!already && explosive(m, s)) explode(m, loc, s, dice, log);
      else if (it?.sys.autocannon && already === 0) log.push({ t: "crit", text: `${s.name} still works; a second critical will disable it` });
      break;
  }
}
const slotsOf = (m, uid) => { const o = []; if (uid) eachSlot(m, s => { if (s.uid === uid) o.push(s); }); return o; };

/** Base damage of an exploding slot (CR 95-96). */
export function explosionBase(m, s) {
  const it = m.items.find(i => i.uid === s.uid); if (!it) return 0;
  if (s.type === "ammo") return Math.ceil((it.sys.shots || 0) * (it.sys.damagePerShot || 0));
  return 2 * slotsOf(m, s.uid).length;
}
/** Internal explosion with the damage caps for no CASE / CASE / CASE II (CR 96-97). */
export function explode(m, loc, s, dice, log) {
  const base = explosionBase(m, s), it = m.items.find(i => i.uid === s.uid);
  if (base <= 0) return;
  if (s.type === "ammo") { it.sys.shots = 0; it.dirty = true; }
  log.push({ t: "explosion", text: `${s.name} EXPLODES in the ${LOCATION_NAMES[loc]} (${base} points before the cap)` });
  pilotHit(m, 1, log, "explosion feedback");
  explosionDamage(m, loc, base, dice, log);
}
function explosionDamage(m, loc, base, dice, log) {
  let left = Math.min(20, base), at = loc, last = null;
  while (at && left > 0) {
    const L = m.sys.loc[at], c = L.case || 0;
    if (c) {
      const raw = at === loc ? base : left, cap = c === 2 ? 1 : 10, dealt = Math.min(cap, raw);
      if (!locGone(m, at)) {
        const over = structureDamage(m, at, dealt, dice, log, c === 2 ? -1 : 0);
        if (!locGone(m, at) && over <= 0 && raw > cap) {
          const f = TORSOS.includes(at) ? "rear" : "armor", v = Math.min(10, raw - cap, L[f]);
          L[f] -= v; m.phase.damage += v; if (v) log.push({ t: "armor", text: `CASE${c === 2 ? " II" : ""} vents the blast: ${LOCATION_NAMES[at]} loses ${v} ${f === "rear" ? "rear " : ""}armor` });
        }
      }
      log.push({ t: "structure", text: `CASE${c === 2 ? " II" : ""} contains the explosion` });
      return;
    }
    if (!locGone(m, at)) { left = structureDamage(m, at, left, dice, log); last = at; }
    if (left > 0) at = TRANSFER[at];
  }
  if (base > 20 && last && !locGone(m, last)) {
    const f = TORSOS.includes(last) ? "rear" : "armor", v = m.sys.loc[last][f];
    if (v) { m.sys.loc[last][f] = 0; m.phase.damage += v; log.push({ t: "armor", text: `Blast strips the remaining ${v} ${f === "rear" ? "rear " : ""}armor from the ${LOCATION_NAMES[last]}` }); }
  }
}
/** Underwater locations that take damage may flood (CR 88, 127). */
export function submergedLocations(m) {
  const d = m.depth || 0; if (d >= 2 || (d >= 1 && m.sys.status.prone)) return LOCATIONS; return d === 1 ? LEGS : [];
}
function hullBreach(m, loc, dice, log) {
  if (!submergedLocations(m).includes(loc) || locDown(m, loc)) return;
  const r = dice.roll2();
  if (r.total > 4) return;
  m.sys.loc[loc].breached = true; log.push({ t: "crit", dice: r.dice, text: `HULL BREACH: ${LOCATION_NAMES[loc]} floods` });
  if (loc === "LT") m.sys.loc.LA.breached = true; if (loc === "RT") m.sys.loc.RA.breached = true;
  if (LEGS.includes(loc)) m.phase.legLost.push(loc);
  if (loc === "HD") { m.sys.warrior.dead = true; destroy(m, "cockpit flooded", log); }
  checkEngine(m, log);
}

/** Roll a hit location and apply one damage grouping. */
export function resolveHit(m, dmg, zone, dice, log, { table = HIT_LOCATION, cover = null, aimed = null, tac = true, noLegs = false, ...rest } = {}) {
  if (!U.isMech(m)) return U.resolveHit(m, dmg, zone, dice, log, { aimed, ...rest });
  let loc, dieRoll = null, isTac = false;
  if (aimed) loc = aimed;
  else if (table === HIT_LOCATION) { do { dieRoll = dice.roll2(); loc = table[zone][dieRoll.total]; } while (noLegs && LEGS.includes(loc)); isTac = tac && dieRoll.total === 2; }
  else { const d = dice.d6(); dieRoll = { dice: [d], total: d }; loc = table[zone][d - 1]; }
  if (cover && LEGS.includes(loc)) { log.push({ t: "miss", dice: dieRoll?.dice, text: `${dmg} to ${LOCATION_NAMES[loc]}: stopped by partial cover` }); return null; }
  log.push({ t: "hit", dice: dieRoll?.dice, text: `${dmg} damage to ${LOCATION_NAMES[loc]}${zone === "rear" ? " (rear)" : ""}${isTac ? " (possible through-armor critical)" : ""}` });
  if (!rest.noRiders) dmg = U.shieldedByRiders(m, loc, dmg, dice, log);
  applyDamage(m, loc, dmg, dice, log, { rear: zone === "rear", tac: isTac });
  return loc;
}
export function groupings(total, size = 5) { const g = []; for (let n = total; n > 0; n -= size) g.push(Math.min(n, size)); return g; }

/** A Piloting Skill Roll to avoid falling. `extra` holds event modifiers. Returns true on success. */
export function pilotingRoll(m, extra, dice, log, why, { ignoreDamage = false } = {}) {
  if (!U.isMech(m)) return true; // Only 'Mechs fall.
  if (isImmobile(m)) { log.push({ t: "psr", text: `PSR (${why}): automatic failure` }); return false; }
  const mods = [...(ignoreDamage ? [] : psrModifiers(m)), ...extra], tn = mods.reduce((n, x) => n + x.value, piloting(m)), r = dice.roll2();
  const ok = tn <= 2 || (tn <= 12 && r.total >= tn);
  log.push({ t: "psr", dice: r.dice, ok, text: `PSR (${why}): ${r.total} vs ${tn} — ${ok ? "holds" : "FAILS"}`, mods });
  return ok;
}
/** Fall damage, facing and seatbelt check (CR 115-117). */
export function fall(m, dice, log, { levels = 0, why = "", rear = null, multiplier = 1 } = {}) {
  if (m.sys.status.destroyed || !U.isMech(m)) return;
  m.sys.status.prone = true;
  const side = rear ?? dice.d6() === 1, water = (m.depth || 0) >= 1;
  let dmg = Math.ceil(m.sys.tonnage / 10) * (levels + 1) * multiplier;
  if (water) dmg = Math.floor(dmg / 2);
  log.push({ t: "fall", text: `${m.name} FALLS${why ? ` (${why})` : ""}${levels ? ` ${levels} levels` : ""}, landing on its ${side ? "back" : "front"}: ${dmg} damage` });
  for (const r of [...(m.riders ?? [])]) if (!r.sys.status.destroyed && U.aboard(r)) INF.shakeOff(r, dice.roll2().total, dice, log, "the 'Mech fell"); // TW 222
  for (const g of groupings(dmg)) resolveHit(m, g, side ? "rear" : "front", dice, log);
  if (m.sys.status.destroyed) return;
  // Seatbelt check: base Piloting Skill, +1 per level fallen, no other modifiers.
  const tn = piloting(m) + levels;
  if (isImmobile(m) || tn > 12) return pilotHit(m, 1, log, "fall");
  const r = dice.roll2(), ok = r.total >= tn;
  log.push({ t: "psr", dice: r.dice, ok, text: `Seatbelt check: ${r.total} vs ${tn} — ${ok ? "secure" : "FAILS"}` });
  if (!ok) pilotHit(m, 1, log, "fall");
}
export function consciousnessCheck(m, dice, log) {
  if (!m.phase.pilotHits || m.sys.warrior.dead || unconscious(m) || m.sys.status.destroyed) return;
  const tn = CONSCIOUSNESS[m.sys.warrior.hits], r = dice.roll2(), ok = r.total >= tn;
  log.push({ t: "roll", dice: r.dice, ok, text: `Consciousness: ${r.total} vs ${tn}+ — ${ok ? "stays awake" : "KNOCKED OUT"}` });
  if (!ok) { m.sys.warrior.unconscious = true; m.sys.warrior.knockedOutThisTurn = true; }
  m.phase.pilotHits = 0;
}
/**
 * Resolve everything that waited for the end of the phase: automatic falls, PSRs, then one consciousness roll.
 * Extra PSR causes are queued by callers in m.phase.psr as {why, value}.
 */
export function endPhase(m, dice, log) {
  if (!U.isMech(m)) return U.endPhase(m, dice, log);
  const p = m.phase; if (!p) return log;
  if (!m.sys.status.destroyed && !m.sys.status.prone) {
    const causes = [], ev = [];
    if (p.damage >= 20) { causes.push("20+ damage"); ev.push({ label: "20+ damage this phase", value: 1 }); }
    if (p.gyro && !heavyGyro(m)) causes.push("gyro hit");
    for (const l of Object.keys(p.legCrits)) if (!locDown(m, l)) causes.push(`${LOCATION_NAMES[l]} actuator hit`);
    for (const q of p.psr) { causes.push(q.why); if (q.value) ev.push({ label: q.why, value: q.value }); }
    const auto = p.legLost.length ? "leg destroyed" : gyroDestroyed(m) && !p.gyroWasDown ? "gyro destroyed" : null;
    // A 'Mech in mid-leap cannot fall until it lands; its death from above attack fails instead (CR 79).
    const drop = why => { if (m.sys.turn?.dfa && !p.landing) { m.sys.turn.dfa.failed = true; log.push({ t: "fall", text: `${m.name} loses control in the air (${why}): its death from above attack will miss` }); } else fall(m, dice, log, { why }); };
    if (auto) drop(auto);
    else for (const why of causes) if (!pilotingRoll(m, ev, dice, log, why)) { drop(why); break; }
  }
  consciousnessCheck(m, dice, log);
  m.phase = { ...p, damage: 0, psr: [], gyro: 0, legCrits: {}, legLost: [], pilotHits: 0, gyroWasDown: gyroDestroyed(m) };
  return log;
}
/** A weapon-carrying 'Mech with no guns left that cannot move is out of the fight (CR 99). */
export function checkHelpless(m, weaponsLeft, log) { if (U.isMech(m) && !weaponsLeft && isImmobile(m) && !unconscious(m) && !m.sys.status.shutdown) destroy(m, "immobile with no weapons left", log); }
