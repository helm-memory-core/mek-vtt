/** Heat Phase (CR 100-107). */
import { HEAT_SHUTDOWN, HEAT_AMMO, heatStep, LEGS, LOCATIONS } from "./tables.mjs";
import { engineHits, brokenItems, itemsIn, unconscious, lifeSupportOut, ammoStatus, eachSlot, actuator } from "./mech.mjs";
import { isMech } from "./units.mjs"; import * as AIR from "./aero.mjs";
import { explode, pilotHit, endPhase } from "./damage.mjs";

/** Movement heat, CR 102. */
export function movementHeat(m, mode, hexes = 0) {
  const xxl = /xxl/i.test(m.sys.engine.type || ""), improved = m.sys.jumpType === "Improved";
  if (mode === "jump") {
    if (improved && xxl) return Math.max(3, hexes);
    if (improved) return Math.max(3, Math.ceil(hexes / 2));
    return xxl ? Math.max(6, hexes * 2) : Math.max(3, hexes);
  }
  const base = { walk: 1, run: 2 }[mode] || 0;
  if (m.sys.myomer === "SCM") return 0;
  return xxl ? { 0: 2, 1: 4, 2: 6 }[base] : base;
}
export function dissipation(m) {
  const s = m.sys.heat, each = s.double ? 2 : 1, down = brokenItems(m, "heatsink").size;
  const active = Math.max(0, s.sinks - down - (s.off || 0));
  const d = m.depth || 0, prone = m.sys.status.prone;
  let wet = 0;
  if (d >= 2 || (d >= 1 && prone)) wet = active;
  else if (d === 1) wet = Math.max(0, itemsIn(m, "heatsink", LEGS).size - brokenItems(m, "heatsink", LEGS).size);
  return { active, base: active * each, water: Math.min(6, wet * each), total: active * each + Math.min(6, wet * each) };
}
export function heatForecast(m) {
  const t = m.sys.turn, engine = m.sys.status.shutdown ? 0 : Math.min(2, engineHits(m)) * 5;
  const outside = Math.min(15, t.heatOutside || 0), gen = (t.heatMove || 0) + (t.heatWeapons || 0) + engine + outside, d = dissipation(m);
  return { move: t.heatMove || 0, weapons: t.heatWeapons || 0, engine, outside, generated: gen, dissipation: d, end: Math.max(0, m.sys.heat.value + gen - d.total) };
}
/** Which bin cooks off: most damage per shot, then most shots left (CR 107). */
export function pickExplodingBin(m) {
  const bins = [];
  eachSlot(m, (s, loc) => {
    if (s.type !== "ammo" || s.hit) return;
    const it = m.items.find(i => i.uid === s.uid);
    if (it && it.sys.explosive !== false && it.sys.shots > 0 && ammoStatus(m, s.uid)) bins.push({ s, loc, dmg: it.sys.damagePerShot || 0, shots: it.sys.shots });
  });
  return bins.sort((a, b) => b.dmg - a.dmg || b.shots - a.shots)[0] ?? null;
}
/** Run the whole Heat Phase for one 'Mech, including the falls and rolls it causes. beginPhase must have been called. */
export function resolveHeat(m, dice, log) {
  if (m.sys.status.destroyed) return log;
  if (m.kind === "aero") { AIR.resolveHeat(m, dice, log); return log; } if (!isMech(m)) return log; // Vehicles, infantry and ProtoMechs track no heat (TW 158).
  const f = heatForecast(m), before = m.sys.heat.value;
  m.sys.heat.value = f.end;
  const parts = [`move ${f.move}`, `weapons ${f.weapons}`]; if (f.engine) parts.push(`engine ${f.engine}`); if (f.outside) parts.push(`outside ${f.outside}`);
  log.push({ t: "heat", text: `Heat ${before} + ${f.generated} (${parts.join(", ")}) − ${f.dissipation.total} = ${f.end}` });
  const h = f.end, avoid = heatStep(HEAT_SHUTDOWN, h); let shut = false;
  if (m.sys.status.shutdown) {
    if (m.sys.status.voluntaryShutdown) { /* restarts only in the End Phase */ }
    else if (h < 14) { m.sys.status.shutdown = false; log.push({ t: "heat", text: "Reactor restarts" }); }
    else if (h < 30 && !unconscious(m)) {
      const r = dice.roll2(), ok = r.total >= avoid; if (ok) m.sys.status.shutdown = false;
      log.push({ t: "roll", dice: r.dice, ok, text: `Restart: ${r.total} vs ${avoid}+ — ${ok ? "restarts" : "stays shut down"}` });
    }
  } else if (h >= 14) {
    let ok = false;
    if (h < 30 && !unconscious(m)) { const r = dice.roll2(); ok = r.total >= avoid; log.push({ t: "roll", dice: r.dice, ok, text: `Avoid shutdown: ${r.total} vs ${avoid}+ — ${ok ? "overridden" : "SHUTS DOWN"}` }); }
    else log.push({ t: "heat", text: "Automatic SHUTDOWN" });
    shut = !ok;
  }
  const ax = heatStep(HEAT_AMMO, h);
  if (ax) {
    const bin = pickExplodingBin(m);
    if (bin) {
      const r = dice.roll2(), ok = r.total >= ax;
      log.push({ t: "roll", dice: r.dice, ok, text: `Avoid ammunition explosion: ${r.total} vs ${ax}+ — ${ok ? "safe" : "EXPLOSION"}` });
      if (!ok) { bin.s.hit = true; explode(m, bin.loc, bin.s, dice, log); }
    }
  }
  if (lifeSupportOut(m) && h >= 10 && !m.sys.status.destroyed) pilotHit(m, h >= 20 ? 2 : 1, log, "life support failure");
  // Explosions can force a piloting roll now; the shutdown itself only bites from the next turn (CR 103).
  endPhase(m, dice, log);
  if (shut) m.sys.status.shutdown = true;
  return log;
}
