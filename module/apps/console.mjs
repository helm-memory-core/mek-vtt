/** Battle console: phase, whose turn, every unit's state, and the buttons each player needs. */
import { ID, sideOf, SIDE_NAMES, load, isHexScene, writeTerrain, readTerrain, toRelative, mechTokens } from "../documents/field.mjs";
import { currentBattle, activation, advance, units, eligible, PHASES, PHASE_NAMES, startBattle, drive } from "../documents/battle.mjs";
import { MovementPlanner } from "./planner.mjs"; import { WeaponAttackApp, PhysicalAttackApp } from "./weapons.mjs";
import { movement } from "../rules/mech.mjs"; import * as U from "../rules/units.mjs"; import { UnitPlanner } from "./unit-planner.mjs"; import { weightClass } from "../rules/tables.mjs"; import { key } from "../rules/hex.mjs";
import { drawTerrain, pickHexes, stopPicking, createMapsheet, randomTerrain } from "../documents/overlay.mjs";
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const NEXT = { initiative: "Roll initiative", movement: "End movement phase", air: "End air movement", weapon: "Resolve ranged attacks", physical: "Resolve physical attacks", heat: "Resolve heat", end: "End turn" };

/** Phase, next step and a console button inside Foundry's own combat tracker. */
export function decorateTracker(app, el) {
  el = el instanceof HTMLElement ? el : el?.[0]; if (!el) return; el.querySelectorAll(".bt-track").forEach(x => x.remove()); const c = app.viewed ?? game.combats?.viewed, on = !!c?.isUnitCombat; el.classList.toggle("bt-battle", on); if (!on) return;
  const st = c.bt, row = document.createElement("div"); row.className = "bt-track"; const p = document.createElement("p"), b = document.createElement("button"), o = document.createElement("button"); p.textContent = c.isMechBattle ? `Turn ${st.turn}: ${PHASE_NAMES[st.phase]}` : "Battle not started"; row.append(p);
  const waiting = c.isMechBattle ? 0 : mechTokens().filter(t => t.actor.system.turn.declared.length).length; b.type = o.type = "button"; b.className = "bt-go"; b.textContent = c.isMechBattle ? NEXT[st.phase] : waiting ? "Resolve declared attacks" : "Start battle and roll initiative"; b.addEventListener("click", async () => { b.disabled = true; try { await drive(c); } finally { b.disabled = false; } }); if (game.user.isGM) row.append(b);
  o.textContent = "Open battle console"; o.addEventListener("click", () => BattleConsole.open()); row.append(o); const head = el.querySelector(".combat-tracker-header"); if (head) head.after(row); else el.prepend(row);
}
export class BattleConsole extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = { id: "bt-console", classes: ["btmw", "bt-tool"], position: { width: 420, height: "auto" }, window: { title: "Battle console", icon: "fa-solid fa-robot", resizable: true }, actions: { next: BattleConsole.#next, act: BattleConsole.#act, sheet: BattleConsole.#sheet, focus: BattleConsole.#focus, withdraw: BattleConsole.#withdraw, dismount: BattleConsole.#dismount, end: BattleConsole.#end } };
  static PARTS = { main: { template: `systems/${ID}/templates/console.hbs`, scrollable: [".bt-units"] } };
  static #inst = null;
  static open() { this.#inst ??= new this(); return this.#inst.render(true); }
  static refresh = foundry.utils.debounce(() => { if (BattleConsole.#inst?.rendered) BattleConsole.#inst.render(); }, 80);
  async _prepareContext() {
    const c = currentBattle(), gm = game.user.isGM; if (!c) return { none: true, gm, hex: isHexScene() };
    const st = c.bt, act = activation(c), list = units(c).map(t => {
      const s = t.actor.system, m = load(t), mv = movement(m, m.depth), kind = t.actor.type, ride = s.status.carriedBy ? canvas.scene.tokens.get(s.status.carriedBy) : null, done = { movement: s.turn.actedMove, air: s.turn.actedMove, weapon: s.turn.actedWeapon, physical: s.turn.actedPhysical }[st.phase], can = eligible(t, st.phase) && ["movement", "air", "weapon", "physical"].includes(st.phase);
      return { dismount: !!ride && t.actor.isOwner && st.phase === "movement" && !s.turn.actedMove && ride.actor.system.turn.actedMove, cool: !U.tracksHeat(m), id: t.id, name: t.name, side: sideOf(t), own: t.actor.isOwner, img: t.texture.src, dead: s.status.destroyed, reason: s.status.reason, done, can: can && t.actor.isOwner && !done, acted: can && done, up: act && act.side === sideOf(t) && can && !done, declared: s.turn.declared.length + s.turn.physical.length > 0 && t.actor.isOwner, heat: s.heat.value, hot: s.heat.value >= 14, mv: kind === "infantry" ? `${mv.walk}${mv.jump ? `/${mv.jump} jump` : ""}` : kind === "aero" ? `${mv.walk}/${mv.run} thrust` : kind === "vehicle" ? `${mv.walk}/${mv.run}` : `${mv.walk}/${mv.run}/${mv.jump}`, armor: Math.round(100 * s.armorBar.value / Math.max(1, s.armorBar.max)), structure: Math.round(100 * s.structureBar.value / Math.max(1, s.structureBar.max)), pilot: kind === "infantry" ? `${s.strength} trooper${s.strength === 1 ? "" : "s"} · Gunnery ${m.sys.warrior.gunnery}` : `${m.sys.warrior.name || { vehicle: "Crew" }[kind] || "Pilot"} ${m.sys.warrior.gunnery}${kind === "protomech" ? "" : `/${m.sys.warrior.piloting}`}`, hits: m.sys.warrior.hits, cls: weightClass(s.tonnage), tags: [kind === "vehicle" && s.elevation > 0 && `elevation ${s.elevation}`, kind === "aero" && s.flight.airborne && `velocity ${s.flight.velocity}, altitude ${s.flight.altitude}`, kind === "aero" && s.flight.offmap && "off map", kind === "aero" && s.flight.out && "out of control", ride && `riding ${ride.name}`, s.status.swarming && `swarming ${canvas.scene.tokens.get(s.status.swarming)?.name ?? ""}`, s.dmg?.stunned && "stunned", kind === "vehicle" && m.immobileNow && "immobile", s.status.prone && "prone", s.status.shutdown && "shut down", s.warrior.unconscious && "pilot out", s.turn.charge && "charging", s.turn.dfa && "in the air"].filter(Boolean) };
    });
    return { gm, turn: st.turn, phase: st.phase, phases: PHASES.map(p => ({ id: p, name: PHASE_NAMES[p], on: p === st.phase, past: PHASES.indexOf(p) < PHASES.indexOf(st.phase) })), init: st.init, next: NEXT[st.phase], verb: { movement: "Move", air: "Fly", weapon: "Declare fire", physical: "Attack" }[st.phase], up: act ? `${SIDE_NAMES[act.side]}: ${act.left} unit${act.left > 1 ? "s" : ""} to go` : ["movement", "air", "weapon"].includes(st.phase) ? "Everyone has acted" : st.phase === "physical" ? "No more physical attacks to declare" : null, sides: ["friendly", "hostile"].map(s => ({ name: SIDE_NAMES[s], roll: st.init?.[s], loser: st.loser === s && st.phase !== "initiative", units: list.filter(u => u.side === s) })) };
  }
  static async #next(_e, el) { if (this.busy) return; this.busy = true; el.disabled = true; try { await drive(); } finally { this.busy = false; if (this.rendered) this.render(); } }
  static #tok(el) { return canvas.scene.tokens.get(el.closest("[data-token]").dataset.token); }
  static #act(_e, el) { const t = BattleConsole.#tok(el), p = currentBattle()?.bt.phase; t?.object?.control({ releaseOthers: true }); return p === "movement" || p === "air" ? MovementPlanner.open(t) : p === "weapon" ? WeaponAttackApp.open(t) : PhysicalAttackApp.open(t); }
  static async #dismount(_e, el) { await UnitPlanner.dismount(BattleConsole.#tok(el)); return this.render(); }
  static #sheet(_e, el) { BattleConsole.#tok(el)?.actor.sheet.render(true); }
  static #focus(_e, el) { const o = BattleConsole.#tok(el)?.object; if (o) { canvas.animatePan(o.center); o.control({ releaseOthers: true }); } }
  static #withdraw(_e, el) { return WeaponAttackApp.withdraw(BattleConsole.#tok(el)); }
  static async #end() { const c = currentBattle(); if (c && await foundry.applications.api.DialogV2.confirm({ window: { title: "End battle?" }, content: "<p>This removes the battle tracker. Damage on record sheets is kept.</p>" })) { await c.delete(); this.render(); } }
}

const BRUSH = { level: "Level", woods: "Woods", depth: "Water depth", rough: "Rough", rubble: "Rubble", road: "Road", building: "Building", swamp: "Swamp", foliage: "Foliage", impassable: "Impassable", clear: "Clear hex" };
export class TerrainPainter extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = { id: "bt-terrain", tag: "form", classes: ["btmw", "bt-tool"], position: { width: 300, height: "auto" }, window: { title: "Terrain painter", icon: "fa-solid fa-mountain" }, actions: { brush: TerrainPainter.#brush, random: TerrainPainter.#random, wipe: TerrainPainter.#wipe } };
  static PARTS = { main: { template: `systems/${ID}/templates/terrain.hbs` } };
  brush = "level"; value = 1;
  static open() { if (!isHexScene()) return ui.notifications.warn("The terrain painter needs a scene on a \"Hexagonal Columns - Odd\" grid. Use New Mapsheet to make one."); return new this().render(true); }
  async _prepareContext() { return { brushes: Object.entries(BRUSH).map(([id, label]) => ({ id, label, on: id === this.brush })), scaled: ["level", "woods", "depth", "building"].includes(this.brush), value: this.value, min: this.brush === "level" ? -3 : 0, max: { woods: 2, depth: 4, level: 9, building: 9 }[this.brush], drawMap: canvas.scene.getFlag(ID, "drawMap") === true, hint: this.brush === "woods" ? "1 light, 2 heavy" : this.brush === "building" ? "Height in levels" : "" }; }
  async _onFirstRender(c, o) { await super._onFirstRender(c, o); this.cells = readTerrain(); pickHexes({ click: h => this.paint(h), drag: h => this.paint(h), release: () => this.commit() }); }
  #change = ev => { if (ev.target.name === "value") { this.value = Number(ev.target.value); this.render(); } if (ev.target.name === "drawMap") canvas.scene.setFlag(ID, "drawMap", ev.target.checked); };
  _onRender(c, o) { super._onRender(c, o); this.element.addEventListener("change", this.#change); }
  _onClose(o) { super._onClose(o); stopPicking(); }
  paint(h) {
    const r = toRelative(h), k = key(r); if (r.col < 0 || r.row < 0 || this.last === `${k}${this.brush}${this.value}`) return; this.last = `${k}${this.brush}${this.value}`; const c = this.cells[k] ??= { level: 0 };
    if (this.brush === "clear") delete this.cells[k]; else if (["level", "woods", "depth", "building"].includes(this.brush)) { c[this.brush] = this.value; if (this.brush === "depth" && this.value) c.woods = 0; } else { c[this.brush] = 1; if (this.brush === "road") delete c.exits; } this.dirty = true; drawTerrain(this.cells);
  }
  async commit() { this.last = null; if (this.dirty) { this.dirty = false; await writeTerrain(this.cells); } }
  static #brush(_e, el) { this.brush = el.dataset.brush; this.value = ["woods", "depth", "level", "building"].includes(this.brush) ? 1 : 0; this.render(); }
  static async #random() { const s = canvas.scene, d = { cols: s.getFlag(ID, "cols") || 15, rows: s.getFlag(ID, "rows") || 17 }; if (!(await foundry.applications.api.DialogV2.confirm({ window: { title: "Replace terrain?" }, content: "<p>This replaces all terrain on this scene.</p>" }))) return; this.cells = randomTerrain(d.cols, d.rows); await writeTerrain(this.cells); }
  static async #wipe() { if (!(await foundry.applications.api.DialogV2.confirm({ window: { title: "Clear terrain?" }, content: "<p>This removes all terrain on this scene.</p>" }))) return; this.cells = {}; await writeTerrain(this.cells); }
}
export async function newMapsheetDialog() {
  const data = await foundry.applications.api.DialogV2.prompt({ window: { title: "New mapsheet" }, content: `<div class="btmw"><div class="form-group"><label>Name</label><input name="name" value="Mapsheet"></div><div class="form-group"><label>Hexes wide</label><input type="number" name="cols" value="15" min="5" max="60"></div><div class="form-group"><label>Hexes tall</label><input type="number" name="rows" value="17" min="5" max="60"></div><div class="form-group"><label>Terrain</label><select name="terrain"><option value="random">Random hills, woods and water</option><option value="clear">Clear</option></select></div><div class="form-group"><label>Kind of map</label><select name="air"><option value="">Ground battle</option><option value="low">Low altitude, for dogfights</option><option value="space">Space</option></select></div></div>`, ok: { label: "Create", callback: (_e, b) => new foundry.applications.ux.FormDataExtended(b.form).object }, rejectClose: false });
  if (!data) return; const s = await createMapsheet({ name: data.name, cols: Number(data.cols), rows: Number(data.rows), terrain: data.air ? "clear" : data.terrain, air: data.air }); return s.view();
}
export { startBattle };
