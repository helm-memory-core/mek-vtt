/** Declaring ranged and physical attacks. Nothing is rolled here; the phase is resolved together (CR 56-83). */
import { ID, load, save, getMap, sideOf, mechTokens, postLog } from "../documents/field.mjs";
import { computeAttack, ammoFor, weaponBlocked, attackHeat, profile } from "../rules/attack.mjs";
import { computePhysical, physicalDamage, clubSource, PHYSICAL, MELEE, meleeWeapons } from "../rules/physical.mjs";
import { OTHER } from "../rules/physunits.mjs"; import { frenzyDamage } from "../rules/protomech.mjs";
import { chance2d6 } from "../rules/dice.mjs";
import { weaponStatus, canFlipArms, movement } from "../rules/mech.mjs";
import { heatForecast } from "../rules/heat.mjs";
import { firingArc, distance } from "../rules/hex.mjs";
import { lineOfSight } from "../rules/terrain.mjs"; import { wrongPhase, currentBattle } from "../documents/battle.mjs"; import * as U from "../rules/units.mjs"; import * as AIR from "../rules/aero.mjs"; 
import { LOCATION_NAMES, LOCATIONS, HEAT_SHUTDOWN, HEAT_AMMO, HEAT_FIRE, HEAT_MP, heatStep } from "../rules/tables.mjs";
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const pct = tn => Math.round(chance2d6(tn) * 100);

export class WeaponAttackApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "bt-weapons", tag: "form", classes: ["btmw", "bt-tool"], position: { width: 760, height: "auto" }, window: { title: "Declare fire", icon: "fa-solid fa-crosshairs", resizable: true }, form: { submitOnChange: false, closeOnSubmit: false },
    actions: { declare: WeaponAttackApp.#declare, hold: WeaponAttackApp.#hold, all: WeaponAttackApp.#all, club: WeaponAttackApp.#club, twist: WeaponAttackApp.#twist, turret: WeaponAttackApp.#turret, fix: WeaponAttackApp.#fix, dropoff: WeaponAttackApp.#dropOff }
  };
  static PARTS = { main: { template: `systems/${ID}/templates/weapons.hbs`, scrollable: [".bt-scroll"] } };
  static async open(doc) {
    if (!doc?.actor?.isOwner) return ui.notifications.warn("You do not control that unit."); const late = wrongPhase("weapon"); if (late) return ui.notifications.warn(late); const s = doc.actor.system; if (doc.actor.type === "aero" && s.flight.attack) return this.airAttack(doc);
    if (s.status.destroyed || s.status.shutdown || s.warrior.unconscious) return ui.notifications.warn("That unit cannot act."); const a = new this(); a.doc = doc; a.rows = {}; a.map = getMap(); a.m = load(doc, a.map);
    if (a.m.sys.turn.declared.length) return ui.notifications.warn("Attacks are already declared. Withdraw them first from the battle console.");
    a.enemies = mechTokens().filter(t => t.id !== doc.id && !t.actor.system.status.destroyed && sideOf(t) !== sideOf(doc)).map(t => load(t, a.map)).sort((x, y) => distance(a.m.hex, x.hex) - distance(a.m.hex, y.hex));
    if (doc.actor.type === "aero") a.enemies = a.enemies.filter(e => e.kind === "aero"); else a.enemies = a.enemies.filter(e => !U.aboard(e) || e.sys.status.swarming === doc.id);
    if (!a.enemies.length) return ui.notifications.warn(doc.actor.type === "aero" ? "No enemy aircraft here. Attacks on ground units are planned with the flight path." : "No enemy units on this scene.");
    const chosen = [...game.user.targets].map(t => t.id); a.primary = a.enemies.find(e => s.status.swarming === e.id)?.id ?? a.enemies.find(e => chosen.includes(e.id))?.id ?? a.enemies.find(e => !lineOfSight(a.map, a.m2(a.m), a.m2(e)).blocked)?.id ?? a.enemies[0].id; a.extra = 0; return a.render(true);
  }
  m2(x) { return U.losUnit(x); }
  /** Aircraft on an attack run use their own window. */
  static airAttack = null;
  get title() { return `Declare fire: ${this.doc?.name ?? ""}`; }
  foe(id) { return this.enemies.find(e => e.id === id); }
  /** Best spotter: a friendly with line of sight that has not charged; least movement first (CR 62, 70). */
  spotters(T) { return mechTokens().filter(t => t.id !== this.doc.id && sideOf(t) === sideOf(this.doc)).map(t => load(t, this.map)).filter(s => s.kind !== "aero" && !U.aboard(s) && !s.sys.status.destroyed && !s.sys.status.shutdown && !s.sys.warrior.unconscious && !s.sys.turn.charge && !s.sys.turn.dfa && !lineOfSight(this.map, this.m2(s), this.m2(T)).blocked).sort((a, b) => U.attackerMove(a, { walk: 1, run: 2, jump: 3 }[a.sys.turn.mode] || 0) - U.attackerMove(b, { walk: 1, run: 2, jump: 3 }[b.sys.turn.mode] || 0)); }
  compute(w) {
    const r = this.rows[w.uid] ??= { on: false, target: "", mode: (w.sys.modes?.find(x => !w.sys.ammoKey || ammoFor(this.m, w, x.label)?.length) ?? w.sys.modes?.[0])?.label ?? "", shots: w.sys.rapid || 1, aimed: "" }, id = r.target || this.primary, T = this.foe(id), p = profile(w.sys, r.mode), ctx = { map: this.map, attacker: this.m, target: T, weapon: w, mode: r.mode, shots: r.shots, secondary: id !== this.primary, aimed: r.aimed || null, extra: this.extra, side: this.side || null };
    let a = computeAttack(ctx), spotter = null; if (a.reason === "No line of sight" && p.indirect) { spotter = this.spotters(T)[0] ?? null; a = computeAttack({ ...ctx, aimed: null, indirect: { spotter } }); }
    return { r, T, p, a, spotter, heat: attackHeat(p, r.shots) };
  }
  async _prepareContext() {
    const { m } = this, arc = id => firingArc(m.hex, m.facing, this.foe(id).hex, m.sys.status.prone ? 0 : m.sys.turn.twist); let heat = 0;
    const weapons = m.items.filter(i => i.type === "mechWeapon" && !i.sys.ams).map(w => {
      const { r, T, p, a, spotter, heat: h } = this.compute(w), dead = weaponBlocked(m, w), ok = !a.reason && a.tn <= 12, on = r.on && !a.reason; if (on) heat += h; const bins = ammoFor(m, w, r.mode), st = weaponStatus(m, w.uid);
      return { uid: w.uid, name: w.name, loc: w.sys.location, r, on, dead, reason: a.reason, damaged: st.damaged, tn: a.reason ? "—" : a.tn, ok, chance: a.reason ? "" : pct(a.tn), bracket: a.bracket, parts: a.parts, breakdown: a.parts.map(x => `${x.value >= 0 && x.step !== "G" ? "+" : ""}${x.value} ${x.label}`).join("\n"), heat: h, dmg: m.kind === "aero" ? AIR.attackValue({ ...w.sys, name: w.name }, a.bracket || "short", r.mode) : p.cluster ? `${p.perHit}/hit ×${Array.isArray(p.cluster) ? p.cluster.join("/") : p.cluster}` : Array.isArray(p.damage) ? p.damage.join("/") : p.damage, ammo: bins ? bins.reduce((n, b) => n + b.sys.shots, 0) : null, modes: (m.kind === "aero" && /^LB/.test(w.name) ? [] : w.sys.modes || []).map(x => ({ label: x.label, sel: x.label === r.mode })), shots: w.sys.rapid ? Array.from({ length: w.sys.rapid }, (_, i) => ({ n: i + 1, sel: r.shots === i + 1 })) : null, targets: this.enemies.map(e => ({ id: e.id, name: e.name, sel: (r.target || this.primary) === e.id })), aims: T && !a.reason ? (U.isMech(T) ? LOCATIONS : U.aimPoints(T)).map(l => ({ id: l, sel: r.aimed === l })) : null, canAim: !U.isMech(T) ? a.immobile && T.kind === "vehicle" : a.immobile || !!r.aimed || m.items.some(i => i.sys.kind === "targetingcomputer"), spotter: spotter?.name, zone: a.zone };
    });
    const hot = U.tracksHeat(m), f = m.kind === "aero" ? { end: Math.max(0, m.sys.heat.value + heat + 2 * m.sys.dmg.engine - Math.max(0, m.sys.heat.sinks - m.sys.heat.off) * (m.sys.heat.double ? 2 : 1)) } : !hot ? { end: 0 } : heatForecast({ ...m, sys: { ...m.sys, turn: { ...m.sys.turn, heatWeapons: heat } } }), warn = [], push = (tb, fn) => { const v = heatStep(tb, f.end); if (v) warn.push(fn(v)); };
    push(HEAT_FIRE, v => `+${v} to fire`); if (m.kind !== "aero") push(HEAT_MP, v => `−${v} MP`); push(HEAT_SHUTDOWN, v => v === Infinity ? "automatic shutdown" : `shutdown unless ${v}+`); if (m.items.some(i => i.type === "ammo" && i.sys.shots > 0 && i.sys.explosive)) push(HEAT_AMMO, v => `ammo explosion unless ${v}+`);
    const T = this.foe(this.primary), los = T.kind === "aero" || m.kind === "aero" ? { ...computeAttack({ map: this.map, attacker: m, target: T, weapon: m.items.find(i => i.type === "mechWeapon") ?? { uid: "", sys: { types: [] }, name: "" } }).los, list: [] } : lineOfSight(this.map, this.m2(m), this.m2(T), this.side);
    return { mech: U.isMech(m), hot, turrets: m.kind === "vehicle" && m.sys.loc.TU.isMax > 0 ? { stuck: m.sys.dmg.turretLock || m.sys.dmg.turretJam, list: ["Forward", "Front right", "Rear right", "Rear", "Rear left", "Front left"].map((n, i) => ({ i, n, sel: i === (m.sys.turn.turret || 0) })) } : null, fixes: [...(m.sys.dmg?.turretJam && !m.sys.dmg.turretLock ? [{ id: "turret", n: "turret" }] : []), ...m.items.filter(i => i.sys.malfunction && !i.sys.destroyed).map(i => ({ id: i.uid, n: i.name }))], swarming: !!m.sys.status.swarming, m, weapons, heat, forecast: f, warn, heatNow: m.sys.heat.value, pctNow: Math.min(100, m.sys.heat.value / 30 * 100), pctEnd: Math.min(100, f.end / 30 * 100), enemies: this.enemies.map(e => ({ id: e.id, name: e.name, range: m.kind === "aero" || e.kind === "aero" ? computeAttack({ map: this.map, attacker: m, target: e, weapon: { uid: "", sys: { types: [], modes: [], location: "" }, name: "" } }).range : distance(m.hex, e.hex), arc: arc(e.id), sel: e.id === this.primary })), los: { range: los.range, arc: arc(this.primary), blocked: los.blocked, cover: los.cover, split: los.split, zone: computeAttack({ map: this.map, attacker: m, target: T, weapon: m.items.find(i => i.type === "mechWeapon") ?? { uid: "", sys: { types: [] }, name: "" } }).zone, list: los.list.map(e => e.kind).join(", ") }, twist: m.sys.turn.twist, canTwist: (U.isMech(m) || m.kind === "protomech") && !m.sys.status.prone && !m.sys.turn.flip, twists: U.isMech(m) || m.kind === "protomech", canFlip: canFlipArms(m) && !m.sys.turn.twist, flip: m.sys.turn.flip, prone: m.sys.status.prone, propArm: m.sys.turn.propArm, extra: this.extra, side: this.side || "", club: U.isMech(m) ? clubSource(m, this.map.at(m.hex)) : null };
  }
  _onRender(c, o) { super._onRender(c, o); this.element.addEventListener("change", this.#onChange); }
  #onChange = ev => {
    const el = ev.target, id = el.closest("[data-uid]")?.dataset.uid, n = el.name;
    if (id) { const r = this.rows[id]; if (n === "on") r.on = el.checked; else r[n] = n === "shots" ? Number(el.value) : el.value; }
    else if (n === "primary") this.primary = el.value; else if (n === "flip") this.m.sys.turn.flip = el.checked; else if (n === "propArm") this.m.sys.turn.propArm = el.value; else if (n === "extra") this.extra = Number(el.value) || 0; else if (n === "side") this.side = el.value || null;
    this.render();
  };
  static #twist(_e, el) { this.m.sys.turn.twist = Number(el.dataset.dir); this.render(); }
  static #turret(_e, el) { this.m.sys.turn.turret = Number(el.dataset.dir); this.render(); }
  /** Spend the phase freeing a jammed turret or clearing one weapon (TW 195). */
  static async #fix(_e, el) { const m = load(this.doc, this.map); m.sys.turn.fixing = el.dataset.id; m.sys.turn.actedWeapon = true; await save(m); await postLog(m.name, [{ lines: [{ text: "The crew holds fire to make repairs." }] }]); return this.close(); }
  static async #dropOff() { const m = load(this.doc, this.map); m.sys.status.swarming = ""; m.sys.turn.actedWeapon = true; await save(m); await postLog(m.name, [{ lines: [{ text: "Breaks off its swarm attack." }] }]); return this.close(); }
  static #all() { for (const w of this.m.items.filter(i => i.type === "mechWeapon" && !i.sys.ams && (!i.sys.special || i.sys.special === "swarmhit"))) { const { a } = this.compute(w); this.rows[w.uid].on = !a.reason && a.tn <= 12; } this.render(); }
  static async #hold() { const m = load(this.doc, this.map); m.sys.turn.twist = this.m.sys.turn.twist; m.sys.turn.flip = this.m.sys.turn.flip; m.sys.turn.actedWeapon = true; await save(m); return this.close(); }
  static async #club() { const m = load(this.doc, this.map), s = clubSource(m, this.map.at(m.hex)); if (!s) return; m.sys.status.club = s; m.sys.turn.actedWeapon = true; await save(m); await postLog(m.name, [{ lines: [{ text: s === "tree" ? "Uproots a tree to use as a club." : "Pulls a girder from the rubble to use as a club." }] }]); return this.close(); }
  static async #declare() {
    const list = []; let forward = false; const m = load(this.doc, this.map); Object.assign(m.sys.turn, { turret: this.m.sys.turn.turret, twist: this.m.sys.turn.twist, flip: this.m.sys.turn.flip, propArm: this.m.sys.turn.propArm });
    for (const w of this.m.items.filter(i => i.type === "mechWeapon")) {
      if (!this.rows[w.uid]?.on) continue; const { r, T, p, a, spotter, heat } = this.compute(w); if (a.reason) continue; forward ||= U.isMech(m) && firingArc(m.hex, m.facing, T.hex, m.sys.turn.twist) === "forward";
      let ammoUid = ""; const need = p.rapid ? r.shots : 1;
      if (p.ammoKey) { const bins = ammoFor(m, m.items.find(i => i.uid === w.uid), r.mode).sort((x, y) => x.sys.shots - y.sys.shots); let left = need; if (bins.reduce((n, b) => n + b.sys.shots, 0) < need) { ui.notifications.warn(`${w.name}: not enough ammunition for ${need} shots.`); return; } ammoUid = bins[0].uid; if (!p.streak) for (const b of bins) { const u = Math.min(left, b.sys.shots); b.sys.shots -= u; b.dirty = true; left -= u; if (!left) break; } }
      list.push({ uid: w.uid, name: w.name, mode: r.mode, shots: r.shots, tn: a.tn, bracket: a.bracket, zone: a.zone, cover: a.cover, aimed: r.aimed || null, indirect: !!spotter, spotter: spotter?.id ?? "", above: !!a.above, target: T.id, targetName: T.name, ammoUid, used: p.streak ? 0 : need, heat, loc: a.loc });
    }
    const special = list.filter(d => ["leg", "swarm"].includes(d.uid)); if (special.length && list.length > 1) return ui.notifications.warn("A leg or swarm attack replaces all other attacks."); if (m.kind === "infantry" && m.sys.type !== "battlearmor" && list.length > 1) return ui.notifications.warn("A platoon makes one attack each turn.");
    if (m.kind === "protomech" && list.some(d => d.loc === "MG") && list.some(d => ["LA", "RA"].includes(d.loc))) return ui.notifications.warn("A ProtoMech cannot fire its main gun and arm weapons in the same turn."); const up = d => this.foe(d.target).kind === "aero"; if (m.kind !== "aero" && list.some(up) && (list.some(d => !up(d)) || new Set(list.map(d => d.target)).size > 1)) return ui.notifications.warn("A unit firing at an aircraft can fire at nothing else this turn.");
    if (!list.length) return ui.notifications.warn("Tick at least one weapon that can fire, or hold fire.");
    if (forward && firingArc(m.hex, m.facing, this.foe(this.primary).hex, m.sys.turn.twist) !== "forward" && new Set(list.map(d => d.target)).size > 1) return ui.notifications.warn("With several targets, the primary target must be one in the forward arc.");
    m.sys.turn.declared = list; m.sys.turn.fired = [...new Set(list.map(d => d.loc))]; m.sys.turn.actedWeapon = true; await save(m);
    await postLog(`${m.name}: fire declared`, [{ lines: list.map(d => ({ text: `${d.name}${d.shots > 1 ? ` ×${d.shots}` : ""} at ${d.targetName}, ${d.tn}+${d.indirect ? " (indirect)" : ""}` })) }]); if (!currentBattle()) ui.notifications.info("Attack declared. Press the button in the combat tracker or Battle console to start the battle and resolve it."); return this.close();
  }
  /** Take a declaration back and return its ammunition. */
  static async withdraw(doc) {
    const m = load(doc); for (const d of m.sys.turn.declared) { if (!d.used) continue; const b = m.items.find(i => i.uid === d.ammoUid); if (b) { b.sys.shots = Math.min(b.sys.shotsMax, b.sys.shots + d.used); b.dirty = true; } }
    Object.assign(m.sys.turn, { declared: [], fired: [], physical: [], actedWeapon: false, actedPhysical: false }); return save(m);
  }
}

export class PhysicalAttackApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = { id: "bt-physical", tag: "form", classes: ["btmw", "bt-tool"], position: { width: 520, height: "auto" }, window: { title: "Physical attack", icon: "fa-solid fa-hand-fist" }, actions: { pick: PhysicalAttackApp.#pick, declare: PhysicalAttackApp.#declare, hold: PhysicalAttackApp.#hold, twist: PhysicalAttackApp.#twist } };
  static PARTS = { main: { template: `systems/${ID}/templates/physical.hbs` } };
  static async open(doc) {
    if (!doc?.actor?.isOwner) return ui.notifications.warn("You do not control that unit."); const late = wrongPhase("physical"); if (late) return ui.notifications.warn(late); const a = new this(); a.doc = doc; a.map = getMap(); a.m = load(doc, a.map); a.twistLocked = !!(a.m.sys.turn.twist || a.m.sys.turn.flip); a.chosen = new Set();
    if (a.m.sys.turn.charge || a.m.sys.turn.dfa) return ui.notifications.info("This 'Mech has already committed to a charge or death from above.");
    a.enemies = mechTokens().filter(t => !t.actor.system.status.destroyed && sideOf(t) !== sideOf(doc)).map(t => load(t, a.map)).filter(e => e.kind !== "aero" && distance(e.hex, a.m.hex) <= 1 && (!U.aboard(e) || e.sys.status.swarming === a.m.id)); if (!a.enemies.length) return ui.notifications.warn("No enemy is within reach."); return a.render(true);
  }
  options2() {
    const out = []; const kinds = this.m.kind === "protomech" ? [["frenzy", [null]]] : this.m.kind === "infantry" ? [["claws", [null]]] : [["punch", ["LA", "RA"]], ["kick", ["LL", "RL"]], ["push", [null]], ["club", [null]], ["weapon", meleeWeapons(this.m)], ["brush", ["LA", "RA"]], ["thrash", [null]]]; for (const T of this.enemies) for (const [type, limbs] of kinds) for (const L of limbs) {
      const limb = L?.limb ?? L, kind = L?.kind ?? null, a = computePhysical({ map: this.map, attacker: this.m, target: T, type, limb, kind }); if (type === "club" && a.reason === "Not holding a club") continue; if (["brush", "thrash"].includes(type) && a.reason) continue; if (T.sys.status.swarming && type !== "brush") continue; if (!U.isMech(T) && type === "push") continue;
      out.push({ id: `${type}|${limb ?? ""}|${T.id}`, type, limb, kind, T, a, label: (kind ? MELEE[kind] : OTHER[type] ?? PHYSICAL[type]).label + (limb ? `, ${LOCATION_NAMES[limb].toLowerCase()}` : ""), target: T.name, reason: a.reason, tn: a.reason ? "—" : a.tn, chance: a.reason ? "" : pct(a.tn), dmg: type === "push" ? "moves target" : type === "frenzy" ? frenzyDamage(this.m) : type === "claws" ? `${this.m.sys.vibro}/hit` : type === "thrash" ? Math.round(this.m.sys.tonnage / 3) : type === "brush" ? physicalDamage(this.m, "punch", limb) : physicalDamage(this.m, type, limb, { kind }), breakdown: a.parts.map(x => `${x.value >= 0 ? "+" : ""}${x.value} ${x.label}`).join("\n"), on: this.chosen.has(`${type}|${limb ?? ""}|${T.id}`) });
    } return out;
  }
  async _prepareContext() { return { m: this.m, opts: this.options2(), twist: this.m.sys.turn.twist, twists: U.isMech(this.m), canTwist: !this.twistLocked && !this.m.sys.status.prone, any: this.chosen.size }; }
  static #pick(_e, el) { const id = el.dataset.id, o = this.options2().find(x => x.id === id); if (!o || o.reason) return; if (this.chosen.has(id)) this.chosen.delete(id); else { for (const c of [...this.chosen]) if (!(["punch", "brush"].includes(o.type) && c.startsWith(`${o.type}|`) && !c.startsWith(`${o.type}|${o.limb}`))) this.chosen.delete(c); this.chosen.add(id); } this.render(); }
  static #twist(_e, el) { this.m.sys.turn.twist = Number(el.dataset.dir); this.chosen.clear(); this.render(); }
  static async #hold() { const m = load(this.doc, this.map); m.sys.turn.actedPhysical = true; await save(m); return this.close(); }
  static async #declare() {
    const list = this.options2().filter(o => o.on).map(o => ({ type: o.type, limb: o.limb, kind: o.kind, tn: o.a.tn, zone: o.a.zone, table: o.a.table, cover: o.a.cover ?? null, target: o.T.id, targetName: o.T.name })); if (!list.length) return; const m = load(this.doc, this.map);
    m.sys.turn.twist = this.m.sys.turn.twist; m.sys.turn.physical = list; m.sys.turn.actedPhysical = true; await save(m); await postLog(`${m.name}: physical attack declared`, [{ lines: list.map(d => ({ text: `${(d.kind ? MELEE[d.kind] : OTHER[d.type] ?? PHYSICAL[d.type]).label}${d.limb ? ` (${d.limb})` : ""} at ${d.targetName}, ${d.tn}+` })) }]); if (!currentBattle()) ui.notifications.info("Attack declared. Press the button in the combat tracker or Battle console to start the battle and resolve it."); return this.close();
  }
}
export { movement };
