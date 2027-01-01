/** Movement planner: pick a mode, click hexes, see the MP cost and rolls before committing (CR 42-53). */
import { wrongPhase } from "../documents/battle.mjs";
import { ID, load, getMap, moveToken, tokenAt, tokenHex, postLog, dice, sideOf, hexLabel } from "../documents/field.mjs";
import { drawPlan, clearPlan, pickHexes, stopPicking } from "../documents/overlay.mjs";
import * as V from "../rules/movement.mjs";
import { same, key, distance, directionTo, neighbor, fromKey } from "../rules/hex.mjs";
import { beginPhase, endPhase, fall, pilotingRoll } from "../rules/damage.mjs";
import { movement, canStand, isImmobile, gyroDestroyed, movement as allowance } from "../rules/mech.mjs";
import { announce } from "../documents/fx.mjs"; import { movementHeat } from "../rules/heat.mjs";
import * as U from "../rules/units.mjs"; import * as INF from "../rules/infantry.mjs"; import { stacking } from "../rules/unitmove.mjs"; import { mechTokens, saveGroup, loadActor } from "../documents/field.mjs";
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
import { groundSearch, arrival, fills as reachFills, compass, pips, turnsTo, toward } from "./maneuver.mjs"; import { activate } from "./drag.mjs";
export const COLORS = { walk: 0xe8efe8, run: 0xf0a030, jump: 0xc8402f };

export class MovementPlanner extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "bt-movement", classes: ["btmw", "bt-tool"], position: { width: 350, height: "auto" }, window: { title: "Movement", icon: "fa-solid fa-shoe-prints" },
    actions: { mode: MovementPlanner.#mode, turn: MovementPlanner.#turn, face: MovementPlanner.#face, step: MovementPlanner.#step, reverse: MovementPlanner.#reverse, back: MovementPlanner.#back, undo: MovementPlanner.#undo, confirm: MovementPlanner.#confirm, stand: MovementPlanner.#standUp, prone: MovementPlanner.#dropProne, still: MovementPlanner.#still, finish: MovementPlanner.#finishClick, charge: MovementPlanner.#charge, leap: MovementPlanner.#leap }
  };
  static PARTS = { main: { template: `systems/${ID}/templates/planner.hbs` } };
  static #open = null;
  /** Other kinds of unit register their own planner here. */
  static others = {};
  static async open(doc) { const late = wrongPhase("movement", "air"); if (late) return ui.notifications.warn(late);
    const other = this.others[doc?.actor?.type]; if (other) { await this.#open?.close(); return this.#open = await other.open(doc); }
    if (!doc?.actor?.isOwner) return ui.notifications.warn("You do not control that 'Mech."); await this.#open?.close(); const a = new this(); a.doc = doc; this.#open = a; a.reload(); return a.render(true);
  }
  /** The planner on screen, and the one for a unit, opening it if need be. */
  static get current() { return this.#open?.rendered ? this.#open : null; }
  static async for(doc) { return this.current?.doc?.id === doc.id ? this.current : (await this.open(doc), this.current ?? (this.#open?.doc?.id === doc.id ? this.#open : null)); }
  get title() { return `Movement: ${this.doc?.name ?? ""}`; }
  reload() {
    this.map = getMap(); this.m = load(this.doc, this.map); this.field = mechTokens().map(t => loadActor(t.actor, t, this.map)); beginPhase(this.m); const t = this.m.sys.turn;
    this.locked = ["walk", "run", "jump"].includes(t.mode) && t.mpSpent > 0; this.kind = this.locked && t.mode === "jump" ? "jump" : isImmobile(this.m) ? null : "ground"; this.reverse = false; this.freeTurn = this.freeTurn && this.locked; this.reset();
  }
  /** On foot the mode follows from the MP spent: past walking MP it is running, with everything that brings (CR 42, 63, 68, 102). */
  get mode() { if (this.kind !== "ground") return this.kind; const t = this.m.sys.turn; return t.mode === "run" && t.mpSpent > 0 || t.mpSpent + this.node.cost + (this.chargeTarget?.cost ?? 0) > allowance(this.m, this.m.depth).walk ? "run" : "walk"; }
  /** Start over from where the unit stands, for a fresh drag. */
  replan() { this.reset(); }
  /** True once any part of this move went backward; such a move cannot become a run. */
  get backed() { return this.m.sys.turn.backed || this.m.sys.turn.dir === -1 || this.steps().some(s => s.type === "back"); }
  reset() { const t = this.m.sys.turn; this.legs = []; this.past = []; this.chargeTarget = null; this.node = { hex: this.m.hex, facing: this.m.facing, cost: 0, hexes: t.hexes, dir: t.dir, prev: null }; this.pending = null; this.landing = null; this.compute(); }
  get cap() { const mv = allowance(this.m, this.m.depth); return !this.kind ? 0 : this.kind === "jump" ? mv.jump : this.backed ? mv.walk : Math.max(mv.walk, mv.run); }
  get budget() { return Math.max(0, this.cap - this.m.sys.turn.mpSpent); }
  get spent() { return this.landing ? this.landing.cost : this.node.cost; }
  blocked = h => stacking(this.m, h, this.field);
  canStop(h) { return !["enter", "full"].includes(this.blocked(h)); }
  compute() {
    this.reach = null; this.search = null; const { m, map } = this; if (!this.mode || isImmobile(m)) return this.draw();
    if (this.mode === "jump") { if (this.locked) return this.draw(); this.reach = new Map(); const J = allowance(m, m.depth).jump; for (let dc = -J; dc <= J; dc++) for (let dr = -J - 1; dr <= J + 1; dr++) { const h = { col: m.hex.col + dc, row: m.hex.row + dr }; if (distance(m.hex, h) > J || !map.has(h)) continue; let t = same(h, m.hex) || this.canStop(h) ? null : tokenAt(h, this.doc.id); if (map.at(h).building) continue; if (!t && !same(h, m.hex) && !this.canStop(h)) continue; const p = V.jumpPath(map, m, m.hex, h, J); if (p && (!t || this.canDFA(t, h, J))) { const o = t || same(h, m.hex) ? null : tokenAt(h, this.doc.id); this.reach.set(key(h), { hex: h, cost: Math.max(1, distance(m.hex, h)), path: p, target: t, maybe: o && o.actor.type !== "mech" && this.canDFA(o, h, J) ? o : null }); } } }
    else if (!m.sys.status.prone) { const mv = allowance(m, m.depth); this.search = groundSearch(map, m, this.node, { walk: mv.walk, run: m.sys.turn.mode === "run" && m.sys.turn.mpSpent ? Math.max(mv.run, mv.walk) : mv.run, spent: m.sys.turn.mpSpent, reverse: this.reverse, backed: this.backed, blocked: this.blocked }); }
    this.draw();
  }
  canDFA(t, h, J) { const T = load(t, this.map); if (T.kind === "aero" || U.aboard(T)) return false; if (!U.isMech(T)) return sideOf(t) !== sideOf(this.doc) && t.actor.system.turn.actedMove && this.map.ground(h) + (T.sys.elevation || 0) + 1 <= this.map.ground(this.m.hex) + J && this.m.depth < 2; return sideOf(t) !== sideOf(this.doc) && (t.actor.system.turn.actedMove || isImmobile(T)) && !T.sys.turn.dfa && !T.sys.turn.charge && this.map.ground(h) + (T.sys.status.prone ? 1 : 2) <= this.map.ground(this.m.hex) + J && this.m.depth < 2; }
  draw() {
    const fills = [], c = COLORS.jump;
    if (this.mode === "jump" && this.reach) for (const r of this.reach.values()) fills.push({ hex: r.hex, color: r.target ? 0xffc93c : c, label: r.target ? "DFA" : r.cost });
    else if (this.search) fills.push(...reachFills(this.search, this.node, h => this.canStop(h), COLORS));
    const line = this.landing ? [this.m.hex, ...this.landing.path] : [this.m.hex, ...this.steps().filter(s => s.hex).map(s => s.hex)], at = this.landing ? this.landing.hex : this.node.hex;
    const facing = this.landing ? this.landing.facing : this.node.facing; drawPlan({ fills, line, ghost: same(at, this.m.hex) ? null : { doc: this.doc, hex: at, facing }, arrows: [{ hex: at, facing }] });
  }
  steps() { return this.legs.flat(); }
  /** Plan a move into a hex. Shift-click faces toward it instead. Returns false when it is out of reach. */
  click(h, ev = null) {
    if (ev?.shiftKey) { const d = toward(this.landing?.hex ?? this.node.hex, h); return d === null ? false : this.faceTo(d); }
    if (!this.mode) return false; let ok = true;
    if (this.mode === "jump") { const r = this.reach?.get(key(h)); if (!r) return activate(h, this.doc.id); this.landing = { ...r, facing: this.m.facing }; if (r.target) { const last = r.path.length > 1 ? r.path[r.path.length - 2] : this.m.hex; this.landing.facing = directionTo(last, h); this.landing.launch = last; } }
    else { const n = this.search && this.canStop(h) ? arrival(this.search, h) : null; if (!n || same(h, this.node.hex)) return activate(h, this.doc.id); ok = this.go(n); }
    this.chargeTarget = null; this.compute(); this.render(); return ok;
  }
  /** Add a leg to the plan, keeping the state before it for Undo. */
  go(n, steps = V.pathTo(n)) { this.past.push({ ...this.node }); this.legs.push(steps); this.node = { hex: n.hex, facing: n.facing, cost: this.node.cost + n.cost, hexes: n.hexes, dir: n.dir, prev: null }; this.freeTurn = false; return true; }
  /** Turn to a facing the short way round, paying 1 MP a hexside unless turning is free right now. */
  faceTo(f) {
    if (this.landing) { if (this.landing.target) return false; this.landing.facing = f; } else if (!this.mode || this.mode === "jump") return false;
    else if (this.freeTurn && !this.legs.length) { this.node.facing = f; this.m.facing = f; }
    else {
      const { n, dir } = turnsTo(this.node.facing, f); if (!n) return true; if (n > this.budget - this.node.cost) { ui.notifications.warn(`That turn costs ${n} MP; ${this.budget - this.node.cost} left.`); return false; }
      if (gyroDestroyed(this.m) && (n > 1 || this.legs.length || this.m.sys.turn.mpSpent)) { ui.notifications.warn("A 'Mech with a destroyed gyro gets one facing change per turn."); return false; }
      this.go({ ...this.node, facing: f, cost: n }, Array.from({ length: n }, (_, i) => ({ type: "turn", facing: (this.node.facing + dir * (i + 1) + 6) % 6, cost: 1, psr: [] })));
    }
    this.chargeTarget = null; this.compute(); this.render(); return true;
  }
  /** One hex straight ahead or straight back. */
  stepNode(dir) { if (!this.mode || this.mode === "jump" || !this.search) return null; const mv = allowance(this.m, this.m.depth), h = neighbor(this.node.hex, dir === 1 ? this.node.facing : this.node.facing + 3); if (!this.canStop(h)) return null; const S = groundSearch(this.map, this.m, this.node, { walk: mv.walk, run: mv.run, spent: this.m.sys.turn.mpSpent, reverse: dir === -1, backed: this.backed, blocked: this.blocked }); return [...S.values()].filter(n => same(n.hex, h) && n.facing === this.node.facing && !n.prev?.prev).sort((a, b) => a.cost - b.cost)[0] ?? null; }
  /** Planned steps with their piloting checks worked out for the speed the whole move ends up at. */
  checked() { const mode = this.mode; let at = this.m.hex; return this.steps().map(s => { if (!s.hex) return s; const c = V.stepCost(this.map, this.m, at, s.hex, { back: s.type === "back", mode }); at = s.hex; return c ? { ...s, psr: c.psr } : s; }); }
  chargeOption() {
    if (!["walk", "run"].includes(this.mode) || this.m.sys.status.prone) return null; const h = neighbor(this.node.hex, this.node.facing), t = tokenAt(h, this.doc.id);
    if (!t || t.actor.type !== "mech" || sideOf(t) === sideOf(this.doc)) return null; const T = load(t, this.map); if (T.sys.status.prone || T.sys.turn.charge || T.sys.turn.dfa || !(t.actor.system.turn.actedMove || isImmobile(T))) return null;
    if (this.backed && this.node.dir === -1) return null; const st = V.stepCost(this.map, this.m, this.node.hex, h, { mode: this.mode }); return st && this.node.cost + st.cost <= this.budget ? { t, cost: st.cost } : null;
  }
  async _prepareContext() {
    const { m } = this, mv = allowance(m, m.depth), t = m.sys.turn, base = t.mode === "jump" || this.mode === "jump", hexes = this.landing ? (same(this.landing.hex, m.hex) ? 0 : this.landing.cost) : this.node.hexes, mode = this.mode;
    const rolls = this.landing ? (this.landing.target ? [] : this.map.at(this.landing.hex).depth ? ["jumped into water"] : []) : this.checked().flatMap(s => s.psr.map(p => p.why));
    const ends = mode ? V.endOfMovePSR(m, mode, hexes).map(p => p.why) : [];
    return {
      m, mv, mode, locked: this.locked, prone: m.sys.status.prone, immobile: isImmobile(m), acted: t.actedMove, budget: this.budget, spent: this.spent, total: this.cap, pips: this.kind === "ground" ? pips(mv.walk, this.backed ? mv.walk : mv.run, t.mpSpent + this.spent) : pips(mv.jump, 0, this.spent), ground: this.kind === "ground", running: mode === "run", walking: mode === "walk", reverse: this.reverse, backed: this.backed, left: Math.max(0, this.budget - this.spent), faces: compass(this.landing?.facing ?? this.node.facing, this.budget - this.node.cost, { free: !!this.landing || (this.freeTurn && !this.legs.length), off: !mode || (this.landing ? !!this.landing.target : mode === "jump") }), fwd: this.stepNode(1)?.cost, rev: this.stepNode(-1)?.cost, used: t.mpSpent, hexes, tmm: mode ? V.tmmFor(mode, hexes) : 0, amm: { walk: 1, run: 2, jump: 3 }[mode] || 0, heat: mode ? movementHeat(m, mode, base ? hexes : 0) : movementHeat(m, "stand"),
      modes: [["walk", "Walk / run", Math.max(mv.walk, mv.run), `${mv.walk} / ${mv.run}`, "ground"], ["jump", "Jump", mv.jump, mv.jump, "jump"]].map(([id, label, n, mp, kind]) => ({ id, label, mp, active: this.kind === kind, disabled: (this.locked && this.kind !== kind) || n <= 0 || (id === "jump" && m.sys.status.prone) })),
      canStand: m.sys.status.prone && this.kind === "ground" && canStand(m) && this.standCost() > 0, canProne: !m.sys.status.prone && mode && mode !== "jump" && this.budget - this.node.cost >= 1, rolls: [...rolls, ...ends], where: hexLabel(this.landing?.hex ?? this.node.hex),
      charge: this.chargeOption()?.t.name, chargeOn: !!this.chargeTarget, dfa: this.landing?.target?.name, leap: this.landing?.maybe?.name, leaping: !!this.landing?.leaping, hasPlan: this.legs.length > 0 || !!this.landing, freeTurn: this.freeTurn, canTurn: mode && (this.landing ? !this.landing.target : this.freeTurn || this.budget - this.node.cost >= 1)
    };
  }
  async _onFirstRender(c, o) { await super._onFirstRender(c, o); pickHexes({ click: (h, ev) => this.click(h, ev) }); }
  _onClose(o) { super._onClose(o); stopPicking(); clearPlan(); }
  static #mode(_e, el) { if (this.locked) return; this.kind = el.dataset.mode === "jump" ? "jump" : "ground"; this.reverse = false; this.freeTurn = false; this.chargeTarget = null; this.search = null; this.reset(); this.render(); }
  static #turn(_e, el) { const f = this.landing?.facing ?? this.node.facing; return this.faceTo((f + Number(el.dataset.dir) + 6) % 6); }
  static #face(_e, el) { return this.faceTo(Number(el.dataset.dir)); }
  static #step(_e, el) { const n = this.stepNode(Number(el.dataset.dir)); if (!n) return; this.go(n); this.chargeTarget = null; this.compute(); this.render(); }
  static #reverse() { this.reverse = !this.reverse; this.compute(); this.render(); }
  /** Take back the last leg only. */
  static #back() { this.chargeTarget = null; if (this.landing) this.landing = null; else if (this.legs.length) { this.legs.pop(); this.node = this.past.pop(); } this.compute(); this.render(); }
  static #undo() { this.reset(); this.render(); }
  /** MP needed to stand: 2, or the 'Mech's only MP. Paid out of walking MP if possible. */
  standCost() { const mv = allowance(this.m, this.m.depth), used = this.m.sys.turn.mpSpent, left = this.budget; return left >= 2 ? 2 : left === 1 && used === 0 && Math.max(mv.walk, mv.run) === 1 ? 1 : 0; }
  static #charge() { const c = this.chargeOption(); this.chargeTarget = this.chargeTarget ? null : c; this.render(); }
  /** Turn a landing beside a vehicle, ProtoMech or infantry into a death from above attack on it. */
  static #leap() { const L = this.landing; if (!L?.maybe && !L?.leaping) return; if (L.leaping) { L.maybe = L.target; L.target = null; L.leaping = false; } else { const last = L.path.length > 1 ? L.path[L.path.length - 2] : this.m.hex; Object.assign(L, { target: L.maybe, maybe: null, leaping: true, launch: last, facing: directionTo(last, L.hex) }); } this.draw(); this.render(); }
  static async #standUp() {
    const { m } = this, log = [], cost = this.standCost(); if (!cost) return; m.sys.turn.mpSpent += cost; m.sys.turn.mode = this.mode;
    if (pilotingRoll(m, [{ label: "Standing up", value: -1 }], dice, log, "stand up")) { m.sys.status.prone = false; this.freeTurn = true; log.push({ text: `${m.name} is on its feet and may face any direction for free.` }); }
    else { fall(m, dice, log, { why: "failed to stand" }); endPhase(m, dice, log); }
    await saveGroup(m); await announce(m, `${m.name}: stand up`, log); this.reload(); this.render();
  }
  static async #dropProne() { await this.commit(); if (this.m.sys.status.prone || this.m.sys.status.destroyed) return; const { m } = this; m.sys.turn.mpSpent += 1; m.sys.turn.mode = this.mode; m.sys.status.prone = true; await saveGroup(m); await postLog(`${m.name}`, [{ lines: [{ text: "Drops prone." }] }]); return this.finish(); }
  static async #still() { this.kind = null; this.reset(); this.m.sys.turn.mode = "stand"; return this.finish(); }
  static #finishClick() { return this.finish(); }
  static async #confirm() { if (this.busy) return; this.busy = true; try { await this.commit(); if (!this.m.sys.status.prone || this.m.sys.status.destroyed || this.mode === "jump" || this.budget < 2) await this.finish(); else { ui.notifications.info(`${this.m.name} fell. Stand up with the remaining MP or end the move.`); this.render(); } } finally { this.busy = false; } }

  /** Walk the planned path, rolling each check as its hex is entered. */
  async commit() {
    const { m, map } = this, t = m.sys.turn, log = [], trail = [], mode = this.mode, plan = this.checked(); if (!mode) return; t.mode = mode; if (this.backed) t.backed = true;
    if (this.landing) {
      const L = this.landing, d = L.target ? L.launch : L.hex; trail.push(...(L.target ? L.path.slice(0, -1) : same(L.hex, m.hex) ? [] : L.path)); m.hex = d; m.facing = L.facing; m.depth = L.target ? 0 : map.at(d).depth || 0; t.mpSpent = L.cost; t.hexes = same(L.hex, tokenHex(this.doc)) ? 0 : L.cost; t.tmm = V.tmmFor("jump", t.hexes);
      if (L.target) { t.dfa = { target: L.target.id, hexes: L.cost, hex: L.hex, failed: false }; log.push({ text: `Leaps at ${L.target.name}: death from above declared.` }); }
      else { log.push({ text: `Jumps ${t.hexes} hex${t.hexes === 1 ? "" : "es"} to ${hexLabel(d)}.` }); if (m.depth >= 1 && !pilotingRoll(m, [], dice, log, "jumped into water")) fall(m, dice, log, { levels: m.depth, why: "jumped into water" }); }
    } else {
      let hexes = 0;
      for (const s of plan) {
        t.mpSpent += s.cost; if (s.type === "turn") { m.facing = s.facing; continue; }
        const dir = s.type === "forward" ? 1 : -1; t.hexes = (t.dir && t.dir !== dir ? 0 : t.hexes) + 1; t.dir = dir; hexes++;
        const levels = 0, from = m.hex; m.hex = s.hex; m.depth = map.at(s.hex).depth || 0; trail.push(s.hex); let down = false;
        for (const p of s.psr) if (!pilotingRoll(m, p.value ? [{ label: p.why, value: p.value }] : [], dice, log, p.why)) {
          if (dir === -1 && map.ground(s.hex) > map.ground(from)) { m.hex = from; m.depth = map.at(from).depth || 0; trail.push(from); }
          fall(m, dice, log, { levels, why: p.why, multiplier: map.at(m.hex).unstable ? 2 : 1 }); down = true; break;
        }
        if (down) break;
      }
      if (hexes) log.unshift({ text: `${t.dir === -1 ? "Backs up" : mode === "run" ? "Runs" : "Walks"} ${hexes} hex${hexes > 1 ? "es" : ""} to ${hexLabel(m.hex)}.` });
      const c = this.chargeTarget; if (c && !m.sys.status.prone) { t.mpSpent += c.cost; t.hexes = (t.dir === -1 ? 0 : t.hexes) + 1; t.charge = { target: c.t.id, hexes: t.hexes }; log.push({ text: `Charge declared against ${c.t.name}.` }); }
      t.tmm = V.tmmFor(mode, t.hexes);
    }
    endPhase(m, dice, log); await saveGroup(m); await moveToken(this.doc, trail, m.facing); if (log.length) await announce(m, `${m.name}: movement`, log);
    this.doc = canvas.scene.tokens.get(this.doc.id) ?? this.doc; this.chargeTarget = null; this.reload();
  }
  async finish() {
    const { m } = this, t = m.sys.turn, log = []; if (!t.mode) t.mode = "stand"; beginPhase(m);
    if (!t.dfa && !t.charge && !m.sys.status.prone) for (const p of V.endOfMovePSR(m, t.mode, t.hexes)) if (!pilotingRoll(m, p.value ? [{ label: p.why, value: p.value }] : [], dice, log, p.why)) { fall(m, dice, log, { why: p.why }); break; }
    // Swarming infantry can be shaken loose by a jump (TW 222).
    if (t.mode === "jump" && !m.sys.status.prone) for (const r of m.riders ?? []) if (r.sys.status.swarming === m.id && pilotingRoll(m, [{ label: "Shaking off a swarm", value: 4 }], dice, log, "shake off the swarm")) INF.shakeOff(r, Math.max(1, t.hexes), dice, log, "jump", true);
    endPhase(m, dice, log); t.tmm = V.tmmFor(t.mode, t.hexes); t.heatMove = movementHeat(m, t.mode, t.hexes); t.actedMove = true; await saveGroup(m);
    await moveToken(this.doc, [], m.facing); if (log.length) await announce(m, `${m.name}: end of movement`, log); return this.close();
  }
}
export { fromKey, movement };
