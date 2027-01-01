/** Movement planner: pick a mode, click hexes, see the MP cost and rolls before committing (CR 42-53). */
import { wrongPhase } from "../documents/battle.mjs";
import { ID, load, getMap, moveToken, tokenAt, tokenHex, postLog, dice, sideOf, hexLabel } from "../documents/field.mjs";
import { drawPlan, clearPlan, pickHexes, stopPicking } from "../documents/overlay.mjs";
import * as V from "../rules/movement.mjs";
import { same, key, distance, directionTo, neighbor, fromKey } from "../rules/hex.mjs";
import { beginPhase, endPhase, fall, pilotingRoll } from "../rules/damage.mjs";
import { movement, canStand, isImmobile, gyroDestroyed, movement as allowance } from "../rules/mech.mjs";
import { movementHeat } from "../rules/heat.mjs";
import * as U from "../rules/units.mjs"; import * as INF from "../rules/infantry.mjs"; import { stacking } from "../rules/unitmove.mjs"; import { mechTokens, saveGroup, loadActor } from "../documents/field.mjs";
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const COLORS = { walk: 0xd9e2dc, run: 0x6f8f9f, jump: 0xc8402f };

export class MovementPlanner extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "bt-movement", classes: ["btmw", "bt-tool"], position: { width: 330, height: "auto" }, window: { title: "Movement", icon: "fa-solid fa-shoe-prints" },
    actions: { mode: MovementPlanner.#mode, turn: MovementPlanner.#turn, undo: MovementPlanner.#undo, confirm: MovementPlanner.#confirm, stand: MovementPlanner.#standUp, prone: MovementPlanner.#dropProne, still: MovementPlanner.#still, finish: MovementPlanner.#finishClick, charge: MovementPlanner.#charge, leap: MovementPlanner.#leap }
  };
  static PARTS = { main: { template: `systems/${ID}/templates/planner.hbs` } };
  static #open = null;
  /** Other kinds of unit register their own planner here. */
  static others = {};
  static async open(doc) { const late = wrongPhase("movement", "air"); if (late) return ui.notifications.warn(late);
    const other = this.others[doc?.actor?.type]; if (other) { await this.#open?.close(); return this.#open = await other.open(doc); }
    if (!doc?.actor?.isOwner) return ui.notifications.warn("You do not control that 'Mech."); await this.#open?.close(); const a = new this(); a.doc = doc; this.#open = a; a.reload(); return a.render(true);
  }
  get title() { return `Movement: ${this.doc?.name ?? ""}`; }
  reload() {
    this.map = getMap(); this.m = load(this.doc, this.map); this.field = mechTokens().map(t => loadActor(t.actor, t, this.map)); beginPhase(this.m); const t = this.m.sys.turn;
    this.mode = ["walk", "run", "jump"].includes(t.mode) ? t.mode : null; this.locked = !!this.mode && t.mpSpent > 0; this.freeTurn = this.freeTurn && this.locked; this.reset();
  }
  reset() { const t = this.m.sys.turn; this.legs = []; this.node = { hex: this.m.hex, facing: this.m.facing, cost: 0, hexes: t.hexes, dir: t.dir, prev: null }; this.pending = null; this.landing = null; this.compute(); }
  get budget() { const mv = allowance(this.m, this.m.depth); return Math.max(0, (this.mode ? mv[this.mode] : 0) - this.m.sys.turn.mpSpent); }
  get spent() { return this.landing ? this.landing.cost : this.node.cost; }
  blocked = h => stacking(this.m, h, this.field);
  canStop(h) { return !["enter", "full"].includes(this.blocked(h)); }
  compute() {
    this.reach = null; const { m, map } = this; if (!this.mode || isImmobile(m)) return this.draw();
    if (this.mode === "jump") { if (this.locked) return this.draw(); this.reach = new Map(); const J = allowance(m, m.depth).jump; for (let dc = -J; dc <= J; dc++) for (let dr = -J - 1; dr <= J + 1; dr++) { const h = { col: m.hex.col + dc, row: m.hex.row + dr }; if (distance(m.hex, h) > J || !map.has(h)) continue; let t = same(h, m.hex) || this.canStop(h) ? null : tokenAt(h, this.doc.id); if (map.at(h).building) continue; if (!t && !same(h, m.hex) && !this.canStop(h)) continue; const p = V.jumpPath(map, m, m.hex, h, J); if (p && (!t || this.canDFA(t, h, J))) { const o = t || same(h, m.hex) ? null : tokenAt(h, this.doc.id); this.reach.set(key(h), { hex: h, cost: Math.max(1, distance(m.hex, h)), path: p, target: t, maybe: o && o.actor.type !== "mech" && this.canDFA(o, h, J) ? o : null }); } } }
    else if (!m.sys.status.prone) this.search = V.reachable(map, m, this.node, this.budget - this.node.cost, { mode: this.mode, blocked: this.blocked, first: m.sys.turn.mpSpent === 0 && this.node.cost === 0 });
    this.draw();
  }
  canDFA(t, h, J) { const T = load(t, this.map); if (T.kind === "aero" || U.aboard(T)) return false; if (!U.isMech(T)) return sideOf(t) !== sideOf(this.doc) && t.actor.system.turn.actedMove && this.map.ground(h) + (T.sys.elevation || 0) + 1 <= this.map.ground(this.m.hex) + J && this.m.depth < 2; return sideOf(t) !== sideOf(this.doc) && (t.actor.system.turn.actedMove || isImmobile(T)) && !T.sys.turn.dfa && !T.sys.turn.charge && this.map.ground(h) + (T.sys.status.prone ? 1 : 2) <= this.map.ground(this.m.hex) + J && this.m.depth < 2; }
  draw() {
    const fills = [], c = COLORS[this.mode] ?? 0xffffff;
    if (this.mode === "jump" && this.reach) for (const r of this.reach.values()) fills.push({ hex: r.hex, color: r.target ? 0xffc93c : c, label: r.target ? "DFA" : r.cost });
    else if (this.search && this.mode) { const seen = new Map(); for (const n of this.search.values()) { const k = key(n.hex); if (!seen.has(k) || n.cost < seen.get(k).cost) seen.set(k, n); } for (const n of seen.values()) if (!same(n.hex, this.node.hex) && this.canStop(n.hex)) fills.push({ hex: n.hex, color: c, label: n.cost + this.node.cost }); }
    const line = this.landing ? [this.m.hex, ...this.landing.path] : [this.m.hex, ...this.steps().filter(s => s.hex).map(s => s.hex)], at = this.landing ? this.landing.hex : this.node.hex;
    drawPlan({ fills, line, arrows: [{ hex: at, facing: this.landing ? this.landing.facing : this.node.facing }] });
  }
  steps() { return this.legs.flat(); }
  click(h) {
    if (!this.mode) return ui.notifications.info("Choose walk, run or jump first.");
    if (this.mode === "jump") { const r = this.reach?.get(key(h)); if (!r) return; this.landing = { ...r, facing: this.m.facing }; if (r.target) { const last = r.path.length > 1 ? r.path[r.path.length - 2] : this.m.hex; this.landing.facing = directionTo(last, h); this.landing.launch = last; } }
    else {
      if (this.m.sys.status.prone || !this.search || !this.canStop(h)) return; const n = V.bestArrival(this.search, h); if (!n || same(h, this.node.hex)) return;
      this.legs.push(V.pathTo(n)); this.node = { hex: n.hex, facing: n.facing, cost: this.node.cost + n.cost, hexes: n.hexes, dir: n.dir, prev: null };
    }
    this.chargeTarget = null; this.compute(); this.render();
  }
  chargeOption() {
    if (!["walk", "run"].includes(this.mode) || this.m.sys.status.prone) return null; const h = neighbor(this.node.hex, this.node.facing), t = tokenAt(h, this.doc.id);
    if (!t || t.actor.type !== "mech" || sideOf(t) === sideOf(this.doc)) return null; const T = load(t, this.map); if (T.sys.status.prone || T.sys.turn.charge || T.sys.turn.dfa || !(t.actor.system.turn.actedMove || isImmobile(T))) return null;
    const st = V.stepCost(this.map, this.m, this.node.hex, h, { mode: this.mode }); return st && this.node.cost + st.cost <= this.budget ? { t, cost: st.cost } : null;
  }
  async _prepareContext() {
    const { m } = this, mv = allowance(m, m.depth), t = m.sys.turn, base = t.mode === "jump" || this.mode === "jump", hexes = this.landing ? (same(this.landing.hex, m.hex) ? 0 : this.landing.cost) : this.node.hexes, mode = this.mode;
    const rolls = this.landing ? (this.landing.target ? [] : this.map.at(this.landing.hex).depth ? ["jumped into water"] : []) : this.steps().flatMap(s => s.psr.map(p => p.why));
    const ends = mode ? V.endOfMovePSR(m, mode, hexes).map(p => p.why) : [];
    return {
      m, mv, mode, locked: this.locked, prone: m.sys.status.prone, immobile: isImmobile(m), acted: t.actedMove, budget: this.budget, spent: this.spent, total: mode ? mv[mode] : 0, used: t.mpSpent, hexes, tmm: mode ? V.tmmFor(mode, hexes) : 0, amm: { walk: 1, run: 2, jump: 3 }[mode] || 0, heat: mode ? movementHeat(m, mode, base ? hexes : 0) : movementHeat(m, "stand"),
      modes: [["walk", "Walk", mv.walk], ["run", "Run", mv.run], ["jump", "Jump", mv.jump]].map(([id, label, mp]) => ({ id, label, mp, active: mode === id, disabled: (this.locked && mode !== id) || mp <= 0 || (id === "jump" && m.sys.status.prone) })),
      canStand: m.sys.status.prone && mode && mode !== "jump" && canStand(m) && (this.budget >= 2 || (this.budget === 1 && t.mpSpent === 0)), canProne: !m.sys.status.prone && mode && mode !== "jump" && this.budget - this.node.cost >= 1, rolls: [...rolls, ...ends], where: hexLabel(this.landing?.hex ?? this.node.hex),
      charge: this.chargeOption()?.t.name, chargeOn: !!this.chargeTarget, dfa: this.landing?.target?.name, leap: this.landing?.maybe?.name, leaping: !!this.landing?.leaping, hasPlan: this.legs.length > 0 || !!this.landing, freeTurn: this.freeTurn, canTurn: mode && (this.landing ? !this.landing.target : this.freeTurn || this.budget - this.node.cost >= 1)
    };
  }
  async _onFirstRender(c, o) { await super._onFirstRender(c, o); pickHexes({ click: h => this.click(h) }); }
  _onClose(o) { super._onClose(o); stopPicking(); clearPlan(); }
  static #mode(_e, el) { if (this.locked) return; const m = el.dataset.mode; this.mode = m; this.freeTurn = false; this.chargeTarget = null; this.search = null; this.reset(); this.render(); }
  static #turn(_e, el) {
    const d = Number(el.dataset.dir);
    if (this.landing) { this.landing.facing = (this.landing.facing + d + 6) % 6; }
    else if (this.freeTurn && this.legs.length === 0) { this.node.facing = (this.node.facing + d + 6) % 6; this.m.facing = this.node.facing; }
    else { if (this.budget - this.node.cost < 1) return; if (gyroDestroyed(this.m) && (this.legs.length || this.m.sys.turn.mpSpent)) return ui.notifications.warn("A 'Mech with a destroyed gyro gets one facing change per turn."); const f = (this.node.facing + d + 6) % 6; this.legs.push([{ type: "turn", facing: f, cost: 1, psr: [] }]); this.node = { ...this.node, facing: f, cost: this.node.cost + 1 }; }
    this.chargeTarget = null; this.compute(); this.render();
  }
  static #undo() { this.chargeTarget = null; this.reset(); this.render(); }
  static #charge() { const c = this.chargeOption(); this.chargeTarget = this.chargeTarget ? null : c; this.render(); }
  /** Turn a landing beside a vehicle, ProtoMech or infantry into a death from above attack on it. */
  static #leap() { const L = this.landing; if (!L?.maybe && !L?.leaping) return; if (L.leaping) { L.maybe = L.target; L.target = null; L.leaping = false; } else { const last = L.path.length > 1 ? L.path[L.path.length - 2] : this.m.hex; Object.assign(L, { target: L.maybe, maybe: null, leaping: true, launch: last, facing: directionTo(last, L.hex) }); } this.draw(); this.render(); }
  static async #standUp() {
    const { m } = this, log = [], cost = Math.min(2, this.budget); m.sys.turn.mode = this.mode; m.sys.turn.mpSpent += cost;
    if (pilotingRoll(m, [{ label: "Standing up", value: -1 }], dice, log, "stand up")) { m.sys.status.prone = false; this.freeTurn = true; log.push({ text: `${m.name} is on its feet and may face any direction for free.` }); }
    else { fall(m, dice, log, { why: "failed to stand" }); endPhase(m, dice, log); }
    await saveGroup(m); await postLog(`${m.name}: stand up`, [{ lines: log }]); this.reload(); this.render();
  }
  static async #dropProne() { await this.commit(); if (this.m.sys.status.prone || this.m.sys.status.destroyed) return; const { m } = this; m.sys.turn.mode = this.mode; m.sys.turn.mpSpent += 1; m.sys.status.prone = true; await saveGroup(m); await postLog(`${m.name}`, [{ lines: [{ text: "Drops prone." }] }]); return this.finish(); }
  static async #still() { this.mode = null; this.reset(); this.m.sys.turn.mode = "stand"; return this.finish(); }
  static #finishClick() { return this.finish(); }
  static async #confirm() { if (this.busy) return; this.busy = true; try { await this.commit(); if (!this.m.sys.status.prone || this.m.sys.status.destroyed || this.mode === "jump" || this.budget < 2) await this.finish(); else { ui.notifications.info(`${this.m.name} fell. Stand up with the remaining MP or end the move.`); this.render(); } } finally { this.busy = false; } }

  /** Walk the planned path, rolling each check as its hex is entered. */
  async commit() {
    const { m, map } = this, t = m.sys.turn, log = [], trail = []; if (!this.mode) return; t.mode = this.mode;
    if (this.landing) {
      const L = this.landing, d = L.target ? L.launch : L.hex; trail.push(...(L.target ? L.path.slice(0, -1) : same(L.hex, m.hex) ? [] : L.path)); m.hex = d; m.facing = L.facing; m.depth = L.target ? 0 : map.at(d).depth || 0; t.mpSpent = L.cost; t.hexes = same(L.hex, tokenHex(this.doc)) ? 0 : L.cost; t.tmm = V.tmmFor("jump", t.hexes);
      if (L.target) { t.dfa = { target: L.target.id, hexes: L.cost, hex: L.hex, failed: false }; log.push({ text: `Leaps at ${L.target.name}: death from above declared.` }); }
      else { log.push({ text: `Jumps ${t.hexes} hex${t.hexes === 1 ? "" : "es"} to ${hexLabel(d)}.` }); if (m.depth >= 1 && !pilotingRoll(m, [], dice, log, "jumped into water")) fall(m, dice, log, { levels: m.depth, why: "jumped into water" }); }
    } else {
      let hexes = 0;
      for (const s of this.steps()) {
        t.mpSpent += s.cost; if (s.type === "turn") { m.facing = s.facing; continue; }
        const dir = s.type === "forward" ? 1 : -1; t.hexes = (t.dir && t.dir !== dir ? 0 : t.hexes) + 1; t.dir = dir; hexes++;
        const levels = 0, from = m.hex; m.hex = s.hex; m.depth = map.at(s.hex).depth || 0; trail.push(s.hex); let down = false;
        for (const p of s.psr) if (!pilotingRoll(m, p.value ? [{ label: p.why, value: p.value }] : [], dice, log, p.why)) {
          if (dir === -1 && map.ground(s.hex) > map.ground(from)) { m.hex = from; m.depth = map.at(from).depth || 0; trail.push(from); }
          fall(m, dice, log, { levels, why: p.why, multiplier: map.at(m.hex).unstable ? 2 : 1 }); down = true; break;
        }
        if (down) break;
      }
      if (hexes) log.unshift({ text: `${this.mode === "run" ? "Runs" : "Walks"} ${hexes} hex${hexes > 1 ? "es" : ""} to ${hexLabel(m.hex)}.` });
      const c = this.chargeTarget; if (c && !m.sys.status.prone) { t.mpSpent += c.cost; t.hexes = (t.dir === -1 ? 0 : t.hexes) + 1; t.charge = { target: c.t.id, hexes: t.hexes }; log.push({ text: `Charge declared against ${c.t.name}.` }); }
      t.tmm = V.tmmFor(this.mode, t.hexes);
    }
    endPhase(m, dice, log); await saveGroup(m); await moveToken(this.doc, trail, m.facing); if (log.length) await postLog(`${m.name}: movement`, [{ lines: log }]);
    this.doc = canvas.scene.tokens.get(this.doc.id) ?? this.doc; this.chargeTarget = null; this.reload();
  }
  async finish() {
    const { m } = this, t = m.sys.turn, log = []; if (!t.mode) t.mode = "stand"; beginPhase(m);
    if (!t.dfa && !t.charge && !m.sys.status.prone) for (const p of V.endOfMovePSR(m, t.mode, t.hexes)) if (!pilotingRoll(m, p.value ? [{ label: p.why, value: p.value }] : [], dice, log, p.why)) { fall(m, dice, log, { why: p.why }); break; }
    // Swarming infantry can be shaken loose by a jump (TW 222).
    if (t.mode === "jump" && !m.sys.status.prone) for (const r of m.riders ?? []) if (r.sys.status.swarming === m.id && pilotingRoll(m, [{ label: "Shaking off a swarm", value: 4 }], dice, log, "shake off the swarm")) INF.shakeOff(r, Math.max(1, t.hexes), dice, log, "jump", true);
    endPhase(m, dice, log); t.tmm = V.tmmFor(t.mode, t.hexes); t.heatMove = movementHeat(m, t.mode, t.hexes); t.actedMove = true; await saveGroup(m);
    await moveToken(this.doc, [], m.facing); if (log.length) await postLog(`${m.name}: end of movement`, [{ lines: log }]); return this.close();
  }
}
export { fromKey, movement };
