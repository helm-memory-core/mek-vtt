/** Movement for vehicles, infantry and ProtoMechs (TW 48-68, 223-228). */
import { wrongPhase } from "../documents/battle.mjs";
import { ID, load, loadActor, save, saveGroup, getMap, moveToken, mechTokens, tokenAt, tokenHex, postLog, dice, sideOf, hexLabel } from "../documents/field.mjs"; import { drawPlan, clearPlan, pickHexes, stopPicking } from "../documents/overlay.mjs";
import * as V from "../rules/movement.mjs"; import * as M from "../rules/unitmove.mjs"; import * as U from "../rules/units.mjs"; import * as INF from "../rules/infantry.mjs"; import * as VEH from "../rules/vehicle.mjs"; import { same, key, distance, directionTo, neighbor } from "../rules/hex.mjs"; import { beginPhase, endPhase } from "../rules/damage.mjs"; import { isImmobile } from "../rules/mech.mjs"; import { MovementPlanner, COLORS } from "./planner.mjs"; import { groundSearch, arrival, fills as reachFills, compass, pips, turnsTo, toward } from "./maneuver.mjs"; import { activate } from "./drag.mjs"; import { announce } from "../documents/fx.mjs";
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api; 
export class UnitPlanner extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = { id: "bt-movement", classes: ["btmw", "bt-tool"], position: { width: 340, height: "auto" }, window: { title: "Movement", icon: "fa-solid fa-shoe-prints" }, actions: { mode: UnitPlanner.#mode, turn: UnitPlanner.#turn, face: UnitPlanner.#face, step: UnitPlanner.#step, reverse: UnitPlanner.#reverse, back: UnitPlanner.#back, climb: UnitPlanner.#climb, undo: UnitPlanner.#undo, still: UnitPlanner.#still, confirm: UnitPlanner.#confirm, charge: UnitPlanner.#charge, erratic: UnitPlanner.#erratic, mount: UnitPlanner.#mount, lift: UnitPlanner.#lift } };
  static PARTS = { main: { template: `systems/${ID}/templates/unit-planner.hbs` } };
  static async open(doc) { if (!doc?.actor?.isOwner) return ui.notifications.warn("You do not control that unit."); const late = wrongPhase("movement"); if (late) return ui.notifications.warn(late); if (doc.actor.system.status.carriedBy) return UnitPlanner.dismount(doc); const a = new this(); a.doc = doc; a.start(); return a.render(true); }
  get title() { return `Movement: ${this.doc?.name ?? ""}`; }
  start() { this.map = getMap(); this.m = load(this.doc, this.map); beginPhase(this.m); this.field = mechTokens().map(t => loadActor(t.actor, t, this.map)); this.kind = isImmobile(this.m) ? null : "ground"; this.reverse = false; this.erratic = false; this.reset(); }
  replan() { this.reset(); }
  /** Past cruising MP it is at flank speed, with everything that brings (TW 48-50). */
  get mode() { return this.kind !== "ground" ? this.kind : this.erratic || this.node.cost + (this.chargeTarget?.cost ?? 0) > this.mv.walk ? "run" : "walk"; }
  get backed() { return this.steps().some(s => s.type === "back"); }
  reset() { const { m, map } = this; this.legs = []; this.past = []; this.landing = null; this.chargeTarget = null; this.tookOff = false; this.node = { hex: m.hex, facing: m.facing, cost: 0, hexes: 0, dir: 0, elev: m.sys.elevation || 0, abs: (map.at(m.hex).level || 0) + (m.sys.elevation || 0) }; this.compute(); }
  get mv() { return U.movement(this.m); }
  get budget() { const mv = this.mv; return !this.kind ? 0 : this.kind === "jump" ? mv.jump : this.erratic || this.backed ? mv.walk : Math.max(mv.walk, mv.run); }
  get swarmed() { return (this.m.riders ?? []).find(r => r.sys.status.swarming === this.m.id); }
  blocked = h => M.stacking(this.ghost(), h, this.field);
  canStop(h) { return !["enter", "full"].includes(this.blocked(h)); }
  /** The unit as it stands at the end of the plan so far. */
  ghost() { const m = this.m; return m.kind === "vehicle" ? { ...m, sys: { ...m.sys, elevation: this.node.elev } } : m; }
  step = (map, m, a, b, o) => M.unitStep(map, this.ghost(), a, b, { ...o, abs: m.kind === "vehicle" && this.node.elev > 0 ? this.node.abs : null });
  compute() {
    this.reach = null; this.search = null; const { m, map, node } = this; if (this.mode && !isImmobile(m)) {
      if (this.mode === "jump") { this.reach = new Map(); const J = this.mv.jump; for (let c = -J; c <= J; c++) for (let r = -J - 1; r <= J + 1; r++) { const h = { col: m.hex.col + c, row: m.hex.row + r }; if (same(h, m.hex) || distance(m.hex, h) > J || !map.has(h) || !M.mayStand(map, m, h) || !this.canStop(h)) continue; const p = V.jumpPath(map, m, m.hex, h, J); if (p) this.reach.set(key(h), { hex: h, cost: distance(m.hex, h), path: p }); } }
      else if (!(this.grounded && VEH.flies(m) && m.sys.motive === "vtol")) this.search = this.find(this.reverse);
    } this.draw();
  }
  find(reverse) { const mv = this.mv; return groundSearch(this.map, this.m, this.node, { walk: mv.walk, run: mv.run, reverse, backed: this.backed, blocked: this.blocked, step: this.step, turn: M.turnCost(this.m), minimumAny: true, asRun: this.erratic }); }
  get grounded() { return VEH.flies(this.m) && !(this.node.elev > 0); }
  draw() {
    const fills = [], c = COLORS.jump; if (this.reach) for (const r of this.reach.values()) fills.push({ hex: r.hex, color: c, label: r.cost }); else if (this.search) fills.push(...reachFills(this.search, this.node, h => this.canStop(h), COLORS));
    const inf = U.isInfantry(this.m), at = this.landing?.hex ?? this.node.hex; drawPlan({ fills, ghost: same(at, this.m.hex) ? null : { doc: this.doc, hex: at, facing: inf ? null : this.landing?.facing ?? this.node.facing }, line: [this.m.hex, ...(this.landing ? this.landing.path : this.steps().filter(s => s.hex).map(s => s.hex))], arrows: inf ? [] : [{ hex: at, facing: this.landing?.facing ?? this.node.facing }] });
  }
  steps() { return this.legs.flat(); }
  /** Plan a move into a hex. Shift-click faces toward it instead. Returns false when it is out of reach. */
  click(h, ev = null) {
    if (ev?.shiftKey && !U.isInfantry(this.m)) { const d = toward(this.landing?.hex ?? this.node.hex, h); return d === null ? false : this.faceTo(d); }
    if (!this.mode) return false; if (this.mode === "jump") { const r = this.reach?.get(key(h)); if (!r) return activate(h, this.doc.id); this.landing = { ...r, facing: this.m.facing }; }
    else { const n = this.search && this.canStop(h) ? arrival(this.search, h) : null; if (!n || same(h, this.node.hex)) return activate(h, this.doc.id); this.go(n); }
    this.chargeTarget = null; this.compute(); this.render(); return true;
  }
  go(n, steps = V.pathTo(n)) {
    this.past.push({ ...this.node }); this.legs.push(steps); const lv = this.map.at(n.hex).level || 0, vtol = this.m.sys.motive === "vtol" && this.node.elev > 0;
    this.node = { hex: n.hex, facing: n.facing, cost: this.node.cost + n.cost, hexes: n.hexes, dir: n.dir, elev: vtol ? this.node.abs - lv : this.node.elev, abs: vtol ? this.node.abs : lv + this.node.elev };
  }
  faceTo(f) {
    if (this.landing) this.landing.facing = f; else if (!this.mode || this.mode === "jump" || (this.grounded && this.m.sys.motive === "vtol")) return false;
    else { const { n, dir } = turnsTo(this.node.facing, f), left = this.budget - this.node.cost; if (!n) return true; if (n > left) { ui.notifications.warn(`That turn costs ${n} MP; ${left} left.`); return false; } this.past.push({ ...this.node }); this.legs.push(Array.from({ length: n }, (_, i) => ({ type: "turn", facing: (this.node.facing + dir * (i + 1) + 6) % 6, cost: 1, psr: [] }))); this.node = { ...this.node, facing: f, cost: this.node.cost + n }; }
    this.chargeTarget = null; this.compute(); this.render(); return true;
  }
  stepNode(dir) { if (!this.search) return null; const h = neighbor(this.node.hex, dir === 1 ? this.node.facing : this.node.facing + 3); if (!this.canStop(h)) return null; return [...this.find(dir === -1).values()].filter(n => same(n.hex, h) && n.facing === this.node.facing && !n.prev?.prev).sort((a, b) => a.cost - b.cost)[0] ?? null; }
  /** Turns that will need a driving roll if the plan goes ahead. */
  checks() { const out = []; let turned = false, hexes = 0, at = this.m.hex; const g = this.ghost(); for (const s of this.steps()) { if (s.type === "turn") { turned = true; continue; } if (!s.hex) continue; if (turned && hexes) { const c = M.needsControl(g, this.mode, this.map, at); if (c) out.push(`${c.why} check after ${hexes} hex${hexes > 1 ? "es" : ""}`); } turned = false; hexes++; at = s.hex; } return out; }
  chargeOption() {
    const { m } = this; if (m.kind !== "vehicle" || VEH.flies(m) || !["walk", "run"].includes(this.mode)) return null; const h = neighbor(this.node.hex, this.node.facing), t = tokenAt(h, this.doc.id); if (!t || sideOf(t) === sideOf(this.doc) || !["mech", "vehicle"].includes(t.actor.type)) return null; const T = load(t, this.map); if (this.backed && this.node.dir === -1) return null; if (U.airborne(T) || T.sys.turn.charge || T.sys.turn.dfa || !(T.sys.turn.actedMove || isImmobile(T))) return null; const st = M.unitStep(this.map, m, this.node.hex, h, { mode: this.mode }); return st && this.node.cost + st.cost <= this.budget ? { t, cost: st.cost } : null;
  }
  carriers() { const m = this.m; if (!U.isInfantry(m) || this.steps().length || this.landing) return []; return mechTokens().filter(t => t.id !== this.doc.id && sideOf(t) === sideOf(this.doc) && same(tokenHex(t), m.hex) && ["mech", "vehicle"].includes(t.actor.type) && !t.actor.system.status.destroyed).map(t => { const c = load(t, this.map), r = INF.rideMode(m, c, this.field), run = U.isMech(c) ? 99 : U.movement(c).run; if (r.reason && r.reason.startsWith("No way")) return null; const reason = r.reason || (!t.actor.system.turn.actedMove ? "Waiting for it to finish moving" : U.airborne(c) ? "It must land first" : c.kind === "vehicle" && c.sys.turn.mpSpent + 1 > Math.max(1, run) ? "It has no MP left to load" : ""); return { id: t.id, name: t.name, mode: r.mode, reason }; }).filter(Boolean); }
  async _prepareContext() {
    const { m } = this, mv = this.mv, L = U.modeLabels(m), mode = this.mode, hexes = this.landing?.cost ?? this.node.hexes, c = this.chargeOption(), vtol = m.sys.motive === "vtol" && m.kind === "vehicle", list = [["walk", L.run ? `${L.walk} / ${L.run.toLowerCase()}` : L.walk, Math.max(mv.walk, mv.run), L.run ? `${mv.walk} / ${mv.run}` : mv.walk, "ground"], ["jump", "Jump", mv.jump, mv.jump, "jump"]].filter(([id, , n]) => id !== "jump" || n > 0), spent = this.landing?.cost ?? this.node.cost, left = this.budget - this.node.cost, stuck = vtol && !(this.node.elev > 0);
    return { m, inf: U.isInfantry(m), immobile: isImmobile(m), mode, modes: list.map(([id, label, n, mp, kind]) => ({ id, label, mp, active: this.kind === kind, disabled: n <= 0 })), spent, left: Math.max(0, this.budget - spent), ground: this.kind === "ground", running: mode === "run", walking: mode === "walk", gait: { walk: L.walk, run: L.run, jump: "Jump" }[mode], pips: this.kind === "ground" ? pips(mv.walk, this.backed || this.erratic ? mv.walk : mv.run, spent) : pips(mv.jump, 0, spent), reverse: this.reverse, backed: this.backed, faces: U.isInfantry(m) ? null : compass(this.landing?.facing ?? this.node.facing, left, { free: !!this.landing, off: !mode || stuck || (mode === "jump" && !this.landing) }), fwd: this.stepNode(1)?.cost, rev: U.isInfantry(m) ? null : this.stepNode(-1)?.cost, budget: this.budget, hexes, tmm: mode ? V.tmmFor(mode, hexes) + (this.node.elev > 0 ? 1 : 0) : 0, amm: U.attackerMove(m, { walk: 1, run: 2, jump: 3 }[mode] || 0), where: hexLabel(this.landing?.hex ?? this.node.hex), flyer: VEH.flies(m) && m.kind === "vehicle", vtol, elev: this.node.elev, lift: m.sys.motive === "wige" && this.grounded && mode && this.budget - this.node.cost >= 5, canUp: vtol && mode && this.budget > this.node.cost, canDown: vtol && mode && this.node.elev > 0 && this.budget > this.node.cost,
      rolls: this.checks(), charge: c?.t.name, chargeOn: !!this.chargeTarget, hasPlan: this.legs.length > 0 || !!this.landing, canTurn: mode && !U.isInfantry(m) && (this.landing || this.budget - this.node.cost >= 1) && !(vtol && !(this.node.elev > 0)), swarmed: this.swarmed?.name, erratic: this.erratic, slow: U.isInfantry(m) && m.sys.walk === 0 && mode === "walk", carriers: this.carriers(), stunned: m.sys.dmg?.stunned };
  }
  async _onFirstRender(c, o) { await super._onFirstRender(c, o); pickHexes({ click: (h, ev) => this.click(h, ev) }); }
  _onClose(o) { super._onClose(o); stopPicking(); clearPlan(); }
  static #mode(_e, el) { this.kind = el.dataset.mode === "jump" ? "jump" : "ground"; this.reverse = false; this.erratic = false; this.reset(); this.render(); }
  static #undo() { this.reset(); this.render(); }
  static #turn(_e, el) { return this.faceTo(((this.landing?.facing ?? this.node.facing) + Number(el.dataset.dir) + 6) % 6); }
  static #face(_e, el) { return this.faceTo(Number(el.dataset.dir)); }
  static #step(_e, el) { const n = this.stepNode(Number(el.dataset.dir)); if (!n) return; this.go(n); this.chargeTarget = null; this.compute(); this.render(); }
  static #reverse() { this.reverse = !this.reverse; this.compute(); this.render(); }
  static #back() { this.chargeTarget = null; if (this.landing) this.landing = null; else if (this.legs.length) { this.legs.pop(); this.node = this.past.pop(); this.tookOff = this.legs.flat().some(s => s.type === "climb" && s.cost === 5); } this.compute(); this.render(); }
  static #climb(_e, el) { const d = Number(el.dataset.dir), n = this.node; if (n.cost + 1 > this.budget || n.elev + d < 0) return; if (n.elev + d === 0) { const g = { ...this.m, hex: n.hex, map: this.map }; if (!VEH.canLand(g)) return ui.notifications.warn("It cannot land in this terrain."); if (!this.canStop(n.hex)) return ui.notifications.warn("There is no room to land here."); } else if (d < 0 && n.abs + d <= M.clearance(this.map.at(n.hex))) return ui.notifications.warn("It would hit the terrain below."); this.past.push({ ...this.node }); this.legs.push([{ type: "climb", d, cost: 1, psr: [] }]); this.node = { ...n, elev: n.elev + d, abs: n.abs + d, cost: n.cost + 1 }; this.compute(); this.render(); }
  static #lift() { this.past.push({ ...this.node }); this.legs.push([{ type: "climb", d: 1, cost: 5, psr: [] }]); this.tookOff = true; const n = this.node; this.node = { ...n, elev: 1, abs: n.abs + 1, cost: n.cost + 5 }; this.compute(); this.render(); }
  static #erratic() { this.erratic = !this.erratic; this.kind = "ground"; this.reset(); this.render(); }
  static #charge() { this.chargeTarget = this.chargeTarget ? null : this.chargeOption(); this.render(); }
  static async #still() { this.kind = null; this.reset(); this.m.sys.turn.mode = "stand"; return this.finish([], []); }
  static async #confirm() { if (this.busy) return; this.busy = true; try { await this.commit(); } finally { this.busy = false; } }
  async commit() {
    const { m, map } = this, t = m.sys.turn, log = [], trail = [], mode = this.mode; t.mode = mode; if (this.backed) t.backed = true; t.erratic = this.erratic; t.tookOff = this.tookOff;
    if ((m.riders ?? []).some(r => r.sys.status.carriedMode === "outside") && VEH.flies(m) && this.node.elev > 0) return ui.notifications.warn("It cannot fly with battle armor clinging to it.");
    if (this.landing) { trail.push(...this.landing.path); m.hex = this.landing.hex; m.facing = this.landing.facing; t.hexes = t.mpSpent = this.landing.cost; log.push({ text: `Jumps ${t.hexes} hex${t.hexes > 1 ? "es" : ""} to ${hexLabel(m.hex)}.` }); }
    else {
      let turned = false, course = m.facing, slid = false; const occupied = h => tokenAt(h, this.doc.id)?.name ?? null, abs = () => (map.at(m.hex).level || 0) + (m.sys.elevation || 0);
      for (const s of this.steps()) {
        if (s.type === "turn") { m.facing = s.facing; t.mpSpent += s.cost; if (s.cost) turned = true; continue; } if (s.type === "climb") { m.sys.elevation += s.d; t.mpSpent += s.cost; continue; }
        if (turned && t.hexes) { const c = M.needsControl(m, mode, map, m.hex); if (c) { const r = M.drivingRoll(m, c.ground ? [{ label: "Speed", value: M.skidMod(t.hexes) }] : [], dice, log, c.why); if (!r.ok) { trail.push(...M.slide(m, map, course, t.hexes, r.margin, !!c.ground, dice, log, occupied)); slid = true; break; } } } turned = false;
        const high = abs(), dir = s.type === "forward" ? 1 : -1; t.hexes = (t.dir && t.dir !== dir ? 0 : t.hexes) + 1; t.dir = dir; t.mpSpent += s.cost; course = directionTo(m.hex, s.hex); m.hex = s.hex; trail.push(s.hex); if (m.kind === "vehicle" && m.sys.motive === "vtol" && m.sys.elevation > 0) M.setElevation(m, map, high);
      }
      if (trail.length) log.unshift({ text: `${t.dir === -1 ? "Backs up" : U.pastMode(m, mode)} ${t.hexes} hex${t.hexes === 1 ? "" : "es"} to ${hexLabel(m.hex)}.` }); if (m.sys.elevation > 0) log.push({ text: `Elevation ${m.sys.elevation}.` });
      const c = this.chargeTarget; if (c && !slid && !m.sys.status.destroyed) { t.mpSpent += c.cost; t.hexes++; t.charge = { target: c.t.id, hexes: t.hexes }; log.push({ text: `Ram declared against ${c.t.name}.` }); }
      if (U.isInfantry(m) && m.sys.walk === 0 && trail.length) t.noFire = "Moved; this platoon cannot move and fire";
    }
    m.depth = U.onSurface(m) ? 0 : map.at(m.hex).depth || 0; return this.finish(trail, log);
  }
  async finish(trail, log) {
    const { m } = this, t = m.sys.turn; if (!t.mode) t.mode = "stand"; M.settle(m, dice, log); const s = this.swarmed;
    if (t.erratic && s && !m.sys.status.destroyed && VEH.drivingRoll(m, [{ label: "Shaking off infantry", value: VEH.flies(m) && m.sys.elevation > 0 ? 1 : 3 }], dice, log, "shake off the swarm").ok) INF.shakeOff(s, m.sys.elevation > 0 ? (s.sys.jump ? 0 : m.sys.elevation) : 1, dice, log, "erratic maneuvers", true);
    endPhase(m, dice, log); if (m.sys.status.destroyed && m.riders?.length) U.carrierLost(m, dice, log); t.tmm = V.tmmFor(t.mode, t.hexes); t.actedMove = true; await saveGroup(m); await moveToken(this.doc, trail, U.isInfantry(m) ? null : m.facing); if (log.length) await announce(m, `${m.name}: movement`, log); return this.close();
  }
  static async #mount(_e, el) { const c = this.carriers().find(x => x.id === el.dataset.id); if (!c || c.reason) return; const { m } = this, t = canvas.scene.tokens.get(c.id); Object.assign(m.sys.status, { carriedBy: c.id, carriedMode: c.mode }); Object.assign(m.sys.turn, { actedMove: true, actedWeapon: true, noFire: "Mounted this turn" }); await save(m); if (t.actor.type === "vehicle" && t.isOwner !== false) await t.actor.update({ system: { turn: { mpSpent: t.actor.system.turn.mpSpent + 1 } } }); await postLog(m.name, [{ lines: [{ text: `${c.mode === "outside" ? "Climbs onto" : "Boards"} ${c.name}.` }] }]); return this.close(); }
  /** Leave a transport at the end of its move (TW 224). */
  static async dismount(doc) {
    const map = getMap(), m = load(doc, map), t = canvas.scene.tokens.get(m.sys.status.carriedBy), c = t && load(t, map), no = s => ui.notifications.warn(s); if (m.sys.turn.actedMove) return no("Already mounted or dismounted this turn."); if (c) { if (!t.actor.system.turn.actedMove) return no(`${t.name} has to finish moving first.`); if (c.sys.turn.charge) return no("Not from a charging carrier."); if (U.airborne(c) && !(m.sys.jump > 0)) return no("Only jump-capable infantry can leave a vehicle in flight."); }
    const at = c?.hex ?? m.hex, list = mechTokens().map(x => loadActor(x.actor, x, map)); if (!M.mayStand(map, m, at)) return no("It cannot dismount into this terrain."); if (list.some(x => x.sys.turn.noFire === "Dismounted this turn" && same(x.hex, at))) return no("Only one unit can dismount into a hex each turn."); if (["enter", "full"].includes(M.stacking({ ...m, sys: { ...m.sys, status: { ...m.sys.status, carriedBy: "" } } }, at, list))) return no("There is no room in this hex.");
    const jumped = c && U.airborne(c); Object.assign(m.sys.status, { carriedBy: "", carriedMode: "" }); Object.assign(m.sys.turn, { actedMove: true, noFire: "Dismounted this turn", mode: jumped ? "jump" : "stand", hexes: 0, tmm: jumped ? 1 : 0 }); await save(m); return postLog(m.name, [{ lines: [{ text: `Dismounts${c ? ` from ${c.name}` : ""}.` }] }]);
  }
}
for (const k of ["vehicle", "infantry", "protomech"]) MovementPlanner.others[k] = UnitPlanner;
