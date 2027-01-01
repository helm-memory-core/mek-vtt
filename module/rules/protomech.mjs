/** ProtoMechs (TW 184-187). They use the Core Rulebook's 'Mech rules unless Total Warfare says otherwise. */
import { firingArc } from "./hex.mjs"; import { destroy, pilotHit, consciousnessCheck } from "./damage.mjs";
export const NAMES = { HD: "Head", TO: "Torso", RA: "Right Arm", LA: "Left Arm", LG: "Legs", MG: "Main Gun" };
const TABLE = { 2: "MG", 3: null, 4: "RA", 5: "LG", 6: "TO", 7: "TO", 8: "TO", 9: "LG", 10: "LA", 11: null, 12: "HD" };
const SPECIAL = { 2: "MG", 3: "LG", 4: "LG", 5: "RA", 6: "TO", 7: "TO", 8: "TO", 9: "LA", 10: "LG", 11: "LG", 12: "HD" };
const MAX = { HD: 2, RA: 2, LA: 2, LG: 3, TO: 3, MG: 0 };
export const structure = t => { const h = t <= 5 ? 1 : 2; return { HD: h, TO: t, RA: h, LA: h, LG: t <= 3 ? 2 : t <= 5 ? 3 : t <= 7 ? 4 : 5, MG: 1 }; };
export const locationLost = (m, l) => !!m.sys.loc[l] && m.sys.loc[l].isMax > 0 && m.sys.loc[l].is <= 0;
export function movement(m) {
  const h = m.sys.hits, s = m.sys; let w = s.walk; if (h.LG >= 1) w -= 1; if (h.LG >= 2) w = Math.ceil(w / 2); let j = s.jump || 0; if (h.TO >= 1) j -= 1; if (h.TO >= 2) j = Math.ceil(j / 2); const legs = locationLost(m, "LG") || h.LG >= 3; if (legs) { w = 0; j = 0; } if ((m.depth || 0) >= 1) j = 0;
  w = Math.max(0, w); return { walk: w, run: Math.ceil(w * 1.5), jump: Math.max(0, j), damagedWalk: w };
}
export const immobile = m => locationLost(m, "LG") && locationLost(m, "LA") && locationLost(m, "RA");
export function weaponBlocked(m, w) { if (w.sys.location === "MG" && locationLost(m, "LA") && locationLost(m, "RA")) return "Both arms destroyed"; return null; }
export function attackMods(m, w) {
  const h = m.sys.hits, l = w.sys.location, out = [], head = locationLost(m, "HD") || h.HD >= 2; if (head) out.push({ label: "Head destroyed", value: 2 }); else if (h.HD) out.push({ label: "Sensor hit", value: 1 });
  for (const a of ["LA", "RA"]) { const gone = locationLost(m, a); if (l === "MG" && gone) out.push({ label: `${NAMES[a]} destroyed`, value: 2 }); else if ((l === a || l === "MG") && h[a]) out.push({ label: `${NAMES[a]} hit`, value: 1 }); } return out;
}
export const noLongRange = m => locationLost(m, "HD") || m.sys.hits.HD >= 2;
export function arcProblem(m, w, to) { const l = w.sys.location, a = firingArc(m.hex, m.facing, to, locationLost(m, "LG") ? 0 : m.sys.turn.twist || 0), ok = l === "MG" ? a !== "rear" : l === "LA" ? ["forward", "left"].includes(a) : l === "RA" ? ["forward", "right"].includes(a) : a === "forward"; return ok ? null : `Out of arc (${a})`; }

export function hit(m, dmg, zone, dice, log, { special = false } = {}) {
  const r = dice.roll2(); let loc = (special ? SPECIAL : TABLE)[r.total]; if (loc === null) { log.push({ t: "miss", dice: r.dice, text: `${dmg} damage: near miss` }); return null; }
  if (loc === "MG" && !(m.sys.loc.MG.isMax > 0)) loc = "TO"; log.push({ t: "hit", dice: r.dice, text: `${dmg} damage to ${NAMES[loc]}` }); applyDamage(m, loc, dmg, dice, log); return loc;
}
export function applyDamage(m, loc, dmg, dice, log) {
  let left = dmg, at = loc; while (left > 0 && at && !m.sys.status.destroyed) {
    const L = m.sys.loc[at]; if (locationLost(m, at)) { at = at === "TO" ? null : "TO"; continue; }
    const a = Math.min(left, L.armor); L.armor -= a; left -= a; m.phase.damage += a; if (a) log.push({ t: "armor", text: `${NAMES[at]}: ${a} armor, ${L.armor} left` });
    if (left > 0) { const s = Math.min(left, L.is); L.is -= s; left -= s; m.phase.damage += s; log.push({ t: "structure", text: `${NAMES[at]}: ${s} structure, ${L.is} left` }); if (L.is > 0) crits(m, at, dice, log); else lose(m, at, log); }
    if (left > 0) at = at === "TO" ? null : "TO";
  }
}
function lose(m, loc, log) { const marked = m.sys.hits[loc] || 0; m.sys.hits[loc] = MAX[loc]; log.push({ t: "structure", text: `${NAMES[loc]} destroyed` }); if (loc === "TO") return destroy(m, "torso destroyed", log); if (MAX[loc] > marked) pilotHit(m, 1, log, "location destroyed"); }
function crits(m, loc, dice, log) {
  if (loc === "MG") return; const r = dice.roll2(), n = r.total <= 7 ? 0 : r.total <= 9 ? 1 : r.total <= 11 ? 2 : 3; log.push({ t: "roll", dice: r.dice, text: `Critical check, ${NAMES[loc]}: ${r.total} → ${n || "none"}` }); if (!n) return; const before = m.sys.hits[loc];
  for (let i = 0; i < n && m.sys.hits[loc] < MAX[loc]; i++) {
    m.sys.hits[loc]++; log.push({ t: "crit", text: `Critical: ${NAMES[loc]} (${m.sys.hits[loc]} of ${MAX[loc]})` });
    if (loc === "TO") { if (m.sys.hits.TO >= 3) { m.sys.warrior.dead = true; return destroy(m, "engine destroyed", log); } const d = dice.d6(), w = m.items.filter(i => i.type === "mechWeapon" && i.sys.location === "TO")[d <= 2 ? 0 : d <= 4 ? 1 : 9]; if (w && !w.sys.destroyed) { w.sys.destroyed = true; w.dirty = true; log.push({ t: "crit", dice: [d], text: `${w.name} destroyed` }); } }
    else if (m.sys.hits[loc] >= MAX[loc]) { m.sys.loc[loc].is = 0; log.push({ t: "structure", text: `${NAMES[loc]} destroyed` }); }
  }
  if (m.sys.hits[loc] > before) pilotHit(m, 1, log, "critical damage");
}
export function endPhase(m, dice, log) { consciousnessCheck(m, dice, log); }
/** Frenzy damage (TW 187). */
export const frenzyDamage = m => m.sys.tonnage >= 6 ? 2 : 1;
