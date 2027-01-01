/** Runs a 'Mech battle: phases, initiative, activation order and simultaneous resolution. */
import { ID, load, save, getMap, postLog, dice, mechTokens, sideOf, SIDE_NAMES, moveToken, isSubmerged, tokenHex, UNIT_TYPES } from "./field.mjs";
import { freshTurn } from "../data/models.mjs";
import { beginPhase, endPhase, fall, pilotingRoll, pilotHit, consciousnessCheck, destroy, checkHelpless } from "../rules/damage.mjs";
import { resolveAttack } from "../rules/attack.mjs";
import { computePhysical, resolvePhysical, dfaMissFall } from "../rules/physical.mjs";
import { resolveHeat } from "../rules/heat.mjs";
import { currentActivation } from "../rules/sequence.mjs";
import { neighbor, directionTo, same, hitZone, distance } from "../rules/hex.mjs";
import { isImmobile, unconscious, lifeSupportOut, weaponStatus } from "../rules/mech.mjs";
import { CONSCIOUSNESS, PUNCH_LOCATION } from "../rules/tables.mjs"; import { groupings, resolveHit } from "../rules/damage.mjs";
import { toSteps, finished } from "./fx.mjs"; import * as U from "../rules/units.mjs"; import * as INF from "../rules/infantry.mjs"; import * as AIR from "../rules/aero.mjs"; import { mayStand } from "../rules/unitmove.mjs";

export const PHASES = ["initiative", "movement", "air", "weapon", "physical", "heat", "end"];
export const PHASE_NAMES = { initiative: "Initiative", movement: "Movement", air: "Air Movement", weapon: "Ranged Attack", physical: "Physical Attack", heat: "Heat", end: "End" };
const ACTED = { movement: "actedMove", air: "actedMove", weapon: "actedWeapon", physical: "actedPhysical" };

export class BTCombat extends foundry.documents.Combat {
  get isMechBattle() { return !!this.getFlag(ID, "state"); }
  get bt() { return this.getFlag(ID, "state") ?? { phase: "initiative", turn: 0, init: null, loser: null, bonus: { friendly: 0, hostile: 0 } }; }
  /** Personal combat: lowest initiative acts first, higher Intuition wins ties (MW 52). */
  _sortCombatants(a, b) {
    const personal = [a, b].some(c => c.actor?.type === "mechwarrior"); if (!personal) return super._sortCombatants(a, b);
    const ia = a.initiative ?? Infinity, ib = b.initiative ?? Infinity;
    return ia - ib || (a.actor?.system.attributes?.itn ?? 0) - (b.actor?.system.attributes?.itn ?? 0) || (a.id > b.id ? 1 : -1);
  }
  /** Battles between units run by phase, so every button in Foundry's own tracker moves the battle along instead of rolling a die. */
  get isUnitCombat() { return this.isMechBattle || [...this.combatants].some(c => UNIT_TYPES.includes(c.actor?.type)); }
  async #drive() { await drive(this); return this; }
  async startCombat() { return this.isUnitCombat ? this.#drive() : super.startCombat(); }
  async rollInitiative(ids, o) { return this.isUnitCombat ? this.#drive() : super.rollInitiative(ids, o); }
  async rollAll(o) { return this.isUnitCombat ? this.#drive() : super.rollAll(o); }
  async rollNPC(o) { return this.isUnitCombat ? this.#drive() : super.rollNPC(o); }
  async nextTurn() { return this.isUnitCombat ? this.#drive() : super.nextTurn(); }
  async nextRound() { return this.isUnitCombat ? this.#drive() : super.nextRound(); }
  /** Foundry's own round counter follows the battle turn. */
  async setState(o) { const s = { ...this.bt, ...o }; await this.setFlag(ID, "state", s); if (this.started && s.turn && this.round !== s.turn) await this.update({ round: s.turn }); }
}
export const currentBattle = () => game.combats.find(c => c.isMechBattle && (c.scene?.id === canvas.scene?.id || !c.scene)) ?? null;
/** Units still in the fight on this scene. */
export function units(combat = currentBattle()) {
  const ids = new Set(combat?.combatants.map(c => c.tokenId)); return mechTokens().filter(t => ids.has(t.id));
}
export function eligible(doc, phase) {
  const s = doc.actor.system, kind = doc.actor.type, air = kind === "aero"; if (phase === "air") return air && !s.status.destroyed && s.flight.airborne; if (air && phase !== "weapon") return false; if (air && !s.flight.attack && (s.flight.offmap || !mechTokens().some(t => t.actor.type === "aero" && sideOf(t) !== sideOf(doc) && !t.actor.system.status.destroyed && t.actor.system.flight.airborne && !t.actor.system.flight.offmap))) return false;
  if (s.status.carriedBy) return false; if (s.status.swarming && phase !== "weapon") return false; if (phase === "weapon" && (s.turn.noFire || s.dmg?.stunned || (air && (s.flight.evading || !s.flight.airborne)))) return false; if (s.status.destroyed || s.status.shutdown || s.warrior.unconscious || s.warrior.dead) return false;
  if (phase === "movement") return s.turn.actedMove || !isImmobile(load(doc));
  // Only units with someone to hit need a physical declaration; charges and leaps are already committed.
  if (phase === "physical" && (kind === "vehicle" || air)) return false;
  if (phase === "physical") { const here = tokenHex(doc), foes = mechTokens().filter(t => !t.actor.system.status.destroyed && t.actor.type !== "aero"), near = n => foes.some(t => sideOf(t) !== sideOf(doc) && !t.actor.system.status.carriedBy && !t.actor.system.status.swarming && distance(tokenHex(t), here) <= n); if (s.turn.actedPhysical) return true; if (kind === "infantry") return s.vibro > 0 && s.type === "battlearmor" && near(0); if (kind === "protomech") return near(0); if (foes.some(t => t.actor.system.status.swarming === doc.id)) return true; if (s.status.prone) return foes.some(t => t.actor.type === "infantry" && sideOf(t) !== sideOf(doc) && distance(tokenHex(t), here) === 0); if (!s.turn.charge && !s.turn.dfa && near(0)) return true; }
  if (phase === "physical") return !s.turn.charge && !s.turn.dfa && !s.status.prone && (s.turn.actedPhysical || mechTokens().some(t => sideOf(t) !== sideOf(doc) && !t.actor.system.status.destroyed && distance(tokenHex(t), tokenHex(doc)) === 1));
  return true;
}
/** Who should act now? */
export function activation(combat = currentBattle()) {
  if (!combat) return null; const st = combat.bt, f = ACTED[st.phase]; if (!f || !st.loser) return null;
  const count = { friendly: [0, 0], hostile: [0, 0] };
  for (const t of units(combat)) if (eligible(t, st.phase)) { const c = count[sideOf(t)]; c[0]++; if (t.actor.system.turn[f]) c[1]++; }
  const w = st.loser === "friendly" ? "hostile" : "friendly", a = currentActivation(count[st.loser][0], count[w][0], count[st.loser][1], count[w][1]);
  return a ? { side: a.side === "loser" ? st.loser : w, left: a.left } : null;
}
export async function startBattle() {
  const toks = mechTokens(); if (toks.length < 2) return ui.notifications.warn("Place at least two units on the scene first.");
  const cls = foundry.utils.getDocumentClass?.("Combat") ?? CONFIG.Combat.documentClass;
  const c = await cls.create({ scene: canvas.scene.id, active: true, flags: { [ID]: { state: { phase: "initiative", turn: 1, init: null, loser: null, bonus: { friendly: 0, hostile: 0 } } } } });
  await c.createEmbeddedDocuments("Combatant", toks.map(t => ({ tokenId: t.id, sceneId: canvas.scene.id, actorId: t.actorId, hidden: t.hidden })));
  for (const t of toks) await t.actor.update({ system: { turn: freshTurn() } });
  await postLog("Battle joined", [{ lines: [{ text: `${toks.length} units on the field.` }] }]); return c;
}
/** Order units with the side that lost initiative first. */
const ordered = (list, st) => [...list].sort((a, b) => (sideOf(a.doc) === st.loser ? 0 : 1) - (sideOf(b.doc) === st.loser ? 0 : 1));
const section = (m, log, head = m.name) => ({ head, lines: log, to: m.id });
/** Post results to chat. The message carries the on-map steps, so every player's screen plays them; wait for ours before moving on. */
async function report(title, out, empty = "") { const steps = toSteps(out); await postLog(title, out.length ? out : [{ lines: [{ text: empty }] }], { flags: steps.length ? { fx: { title, scene: canvas.scene.id, steps } } : null }); await finished(); }

let driving = false;
/** Step the battle on from any button, one press at a time. */
export async function drive(combat = null) {
  if (!game.user.isGM) return ui.notifications.warn("The gamemaster moves the battle to the next phase."); if (driving) return ui.notifications.info("Still showing the last results. Press Skip at the top of the screen to hurry them."); driving = true;
  try { if (combat && !combat.isMechBattle) return await adopt(combat); return await advance(); } catch (err) { console.error(err); ui.notifications.error(`Battle: ${err.message}`); } finally { driving = false; }
}
/** Turn an encounter made in the combat tracker into a battle. Attacks already declared are resolved straight away. */
async function adopt(c) {
  const toks = mechTokens(), have = new Set(c.combatants.map(x => x.tokenId)), declared = toks.filter(t => !t.actor.system.status.destroyed && (t.actor.system.turn.declared.length || t.actor.system.turn.physical.length)), need = new Set(declared.flatMap(t => [t.id, ...t.actor.system.turn.declared.map(d => d.target), ...t.actor.system.turn.physical.map(d => d.target)]));
  if (toks.length < 2) return ui.notifications.warn("Place at least two units on the scene first."); const sides = new Set(toks.filter(t => have.has(t.id)).map(sideOf)), add = toks.filter(t => !have.has(t.id) && (sides.size < 2 || need.has(t.id)));
  if (add.length) await c.createEmbeddedDocuments("Combatant", add.map(t => ({ tokenId: t.id, sceneId: canvas.scene.id, actorId: t.actorId, hidden: t.hidden })));
  const phase = declared.some(t => t.actor.system.turn.declared.length) ? "weapon" : declared.length ? "physical" : "initiative";
  if (phase === "initiative") for (const t of units(c)) await t.actor.update({ system: { turn: freshTurn() } });
  await c.setState({ phase, turn: 1, init: null, loser: phase === "initiative" ? null : "friendly", bonus: { friendly: 0, hostile: 0 } });
  await postLog("Battle joined", [{ lines: [{ text: `${units(c).length} units on the field.` }] }]); return advance();
}
/** Why a unit may not do this now, or nothing if it may. With no battle running, anything goes. */
export function wrongPhase(...phases) { const c = currentBattle(); return c && !phases.includes(c.bt.phase) ? `That belongs to the ${phases.map(p => PHASE_NAMES[p]).join(" or ")} phase. It is now the ${PHASE_NAMES[c.bt.phase]} phase.` : ""; }

export async function advance() {
  if (!game.user.isGM) return; const c = currentBattle(); if (!c) { const made = game.combats.find(x => x.isUnitCombat && (x.scene?.id === canvas.scene?.id || !x.scene)); return made ? adopt(made) : startBattle(); }
  const st = c.bt;
  if (["movement", "air", "weapon", "physical"].includes(st.phase)) {
    const idle = units(c).filter(t => eligible(t, st.phase) && !t.actor.system.turn[ACTED[st.phase]]);
    if (idle.length && ["movement", "air"].includes(st.phase) && !(await foundry.applications.api.DialogV2.confirm({ window: { title: "End phase?" }, content: `<p>${idle.length} unit${idle.length > 1 ? "s have" : " has"} not acted: ${idle.map(t => foundry.utils.escapeHTML(t.name)).join(", ")}. ${st.phase === "air" ? "Aircraft must move first." : "They will stand still."}</p>` }))) return;
  }
  switch (st.phase) {
    case "initiative": return rollInitiative(c);
    case "movement": return c.setState({ phase: units(c).some(t => eligible(t, "air")) ? "air" : "weapon" });
    case "air": return c.setState({ phase: "weapon" });
    case "weapon": await resolveWeapons(c); return c.setState({ phase: "physical" });
    case "physical": await resolvePhysicals(c); return c.setState({ phase: "heat" });
    case "heat": await resolveHeatPhase(c); return c.setState({ phase: "end" });
    case "end": await endTurn(c); return c.setState({ phase: "initiative", turn: st.turn + 1, init: null });
  }
}
async function rollInitiative(c) {
  const st = c.bt, die = game.settings.get(ID, "initiativeDie"), bonus = { friendly: 0, hostile: 0, ...st.bonus }, lines = []; let r;
  do {
    r = {}; for (const s of ["friendly", "hostile"]) { const x = dice.roll2(), b = die ? bonus[s] : 0; r[s] = x.total + b; lines.push({ t: "roll", dice: x.dice, text: `${SIDE_NAMES[s]}: ${x.total}${b ? ` + ${b} (Initiative Die) = ${r[s]}` : ""}` }); }
    if (r.friendly === r.hostile) lines.push({ text: "Tie: both sides reroll" });
  } while (r.friendly === r.hostile);
  const loser = r.friendly < r.hostile ? "friendly" : "hostile", winner = loser === "friendly" ? "hostile" : "friendly";
  bonus[winner] = 0; bonus[loser] = Math.min(6, bonus[loser] + 1);
  await postLog(`Turn ${st.turn}: Initiative`, [{ lines: [...lines, { t: "result", text: `${SIDE_NAMES[winner]} wins. ${SIDE_NAMES[loser]} moves and declares first.` }] }]);
  // Foundry's tracker shows each side's roll too.
  await c.updateEmbeddedDocuments("Combatant", c.combatants.filter(x => x.token?.actor ?? x.actor).map(x => ({ _id: x.id, initiative: r[sideOf(canvas.scene.tokens.get(x.tokenId) ?? x.token ?? { disposition: -1 })] })));
  return c.setState({ phase: "movement", init: r, loser, bonus });
}

function loadAll(c) { const map = getMap(), all = units(c).filter(t => !t.actor.system.status.destroyed).map(t => load(t, map)); for (const m of all) { beginPhase(m); m.riders = all.filter(r => r.sys.status.carriedBy === m.id || r.sys.status.swarming === m.id); } return { map, all, by: new Map(all.map(m => [m.id, m])) }; }
async function saveAll(all) { for (const m of all) await save(m); }
/** Wrecks are marked after the results have played. */
async function markAll(all) { for (const m of all) if (m.sys.status.destroyed) await markDestroyed(m); }
async function markDestroyed(m) {
  const c = currentBattle()?.combatants.find(x => x.tokenId === m.id); if (c && !c.defeated) await c.update({ defeated: true });
  const id = CONFIG.specialStatusEffects.DEFEATED; if (id && !m.actor.statuses?.has(id)) await m.actor.toggleStatusEffect(id, { overlay: true, active: true });
}
const finish = (all, out) => {
  // Passengers share their ride's fate, and a swarm cannot cling to nothing.
  for (const m of all) if (m.sys.status.destroyed && m.riders?.length) { const log = []; U.carrierLost(m, dice, log); m.riders = []; if (log.length) out.push(section(m, log, `${m.name}: passengers`)); }
  for (const m of all) { const log = []; endPhase(m, dice, log); if (log.length) out.push(section(m, log, `${m.name}: end of phase`)); const left = m.items.filter(i => i.type === "mechWeapon" && !weaponStatus(m, i.uid).destroyed).length; const x = []; if (m.items.some(i => i.type === "mechWeapon")) checkHelpless(m, left, x); if (x.length) out.push(section(m, x)); } };

async function resolveWeapons(c) {
  const { all, by } = loadAll(c), out = [];
  const spotters = new Set(all.flatMap(m => m.sys.turn.declared.map(d => d.spotter).filter(Boolean)));
  for (const A of ordered(all, c.bt)) for (const d of A.sys.turn.declared) {
    if (d.bomb) { const log = []; for (const b of d.drops) { if (A.sys.bombs[b.type] <= 0) continue; A.sys.bombs[b.type]--; AIR.dropBomb(A, b.type, b.hex, dice, log, (h, n, from) => blast(all, h, n, from, log)); } out.push({ head: `${A.name}: bombs away`, lines: log, to: A.id }); continue; }
    const T = by.get(d.target); if (!T) continue;
    // Spotting penalties depend on what the spotter finally did (CR 70).
    let tn = d.tn; if (d.spotter && by.get(d.spotter)?.sys.turn.declared.length) tn++; if (spotters.has(A.id) && !A.sys.turn.spotting) tn++;
    const r = resolveAttack(A, T, { ...d, tn }, dice); if (!d.noHeat && U.tracksHeat(A)) A.sys.turn.heatWeapons += r.heat;
    out.push({ from: A.id, to: T.id, head: `${A.name} → ${T.name}: ${r.weapon}`, hit: r.hit, roll: r.roll, tn, lines: r.log });
  }
  for (const m of all) { const x = m.sys.turn.fixing; if (!x) continue; const it = m.items.find(i => i.uid === x), log = []; if (x === "turret" && m.sys.dmg.turretJam && !m.sys.dmg.turretLock) { m.sys.dmg.turretJam = false; log.push({ text: "Turret freed" }); } else if (it) { it.sys.malfunction = false; it.dirty = true; log.push({ text: `${it.name} working again` }); } if (log.length) out.push(section(m, log, `${m.name}: repairs`)); }
  finish(all, out);
  for (const m of all) m.sys.turn.declared = [];
  await saveAll(all);
  await report(`Turn ${c.bt.turn}: Ranged attacks`, out, "No shots fired."); await markAll(all);
}

/** Area damage to everything standing in a hex (TW 113, 246). */
function blast(all, h, n, from, log) {
  for (const T of all) { if (T.sys.status.destroyed || U.aboard(T) || T.kind === "aero" || U.airborne(T) || !same(T.hex, h)) continue; log.push({ t: "note", text: `${T.name} is caught in the blast` }); if (U.isInfantry(T)) { INF.hit(T, n, "front", dice, log, { area: true }); continue; }
    const zone = same(h, from) ? (dice.d6() <= 3 ? "front" : "rear") : hitZone(directionTo(h, from), T.facing); for (const g of groupings(n)) if (!T.sys.status.destroyed) resolveHit(T, g, zone, dice, log, { special: true, weaponDamage: false }); }
}
/** What an aircraft does to whoever it lands on (TW 82). */
export function crashVictims(m, all, log) {
  if (!m.crashDamage) return []; const hit = []; for (const T of all) { if (T.id === m.id || T.sys.status.destroyed || U.aboard(T) || T.kind === "aero" || !same(T.hex, m.hex)) continue; const d = dice.d6(), inf = U.isInfantry(T), ok = d <= (inf ? 3 : 2); log.push({ t: ok ? "note" : "hit", dice: [d], text: `${T.name} ${ok ? "gets clear" : "is hit by the wreck"}` }); if (ok) continue; hit.push(T); const n = Math.ceil(m.crashDamage / 2); if (U.isConventional(T)) { INF.loseTroops(T, m.crashDamage * (INF.inTheOpen(T) ? 2 : 1), dice, log); continue; } for (const g of groupings(n)) if (!T.sys.status.destroyed) resolveHit(T, g, "front", dice, log, { table: PUNCH_LOCATION, special: true, weaponDamage: false }); }
  return hit;
}
/** Shove `m` one hex. Returns log lines; handles prohibited hexes, the map edge, long drops and domino effects (CR 113-114). */
function displace(m, dir, ctx, log, { depth = 0, alternatives = false } = {}) {
  const { map, all } = ctx, tries = alternatives ? [0, 1, -1, 2, -2, 3] : [0];
  for (const k of tries) {
    const to = neighbor(m.hex, dir + k);
    if (!map.has(to)) { if (alternatives && k !== 0) continue; destroy(m, "forced off the battlefield", log); return true; }
    if (map.at(to).impassable) continue; if (!U.isMech(m) && !U.airborne(m) && !mayStand(map, m, to)) { if (alternatives) continue; m.hex = to; m.moved = true; destroy(m, "forced into terrain it cannot enter", log); return true; } const drop = map.ground(m.hex) - map.ground(to); if (drop <= -3) continue;
    const other = all.find(x => x !== m && !x.sys.status.destroyed && U.isMech(x) && U.isMech(m) && same(x.hex, to));
    if (other && depth < 8) {
      if (drop >= 2) { log.push({ t: "note", text: `${m.name} drops onto ${other.name}: resolve an accidental fall from above by hand (CR 116)` }); }
      else { const ok = pilotingRoll(other, [], dice, log, `${other.name}: domino effect`); if (!displace(other, dir + k, ctx, log, { depth: depth + 1 })) continue; if (!ok && !other.sys.status.destroyed) fall(other, dice, log, { why: "domino effect" }); }
    }
    m.hex = to; m.moved = true; m.depth = U.onSurface(m) ? 0 : map.at(to).depth || 0; log.push({ t: "note", text: `${m.name} is displaced` });
    if (drop >= 2 && !U.isMech(m)) { if (U.isInfantry(m)) log.push({ t: "note", text: "Infantry falling damage: resolve by hand (TW 151)" }); else for (const g of groupings(Math.ceil(m.sys.tonnage / 10) * (drop + 1))) if (!m.sys.status.destroyed) resolveHit(m, g, "front", dice, log, { special: true, weaponDamage: false }); return true; }
    if (drop >= 2) { fall(m, dice, log, { levels: drop, why: "forced over a drop" }); m.phase.psr = m.phase.psr.filter(p => p.why !== "pushed"); }
    return true;
  }
  log.push({ t: "note", text: `${m.name} cannot be displaced: no legal hex` }); return false;
}
async function resolvePhysicals(c) {
  const ctx = loadAll(c), { map, all, by } = ctx, out = [], moves = [];
  for (const A of ordered(all, c.bt)) {
    const list = [...A.sys.turn.physical], special = A.sys.turn.charge ? ["charge", A.sys.turn.charge] : A.sys.turn.dfa ? ["dfa", A.sys.turn.dfa] : null;
    if (special) {
      const [type, o] = special, T = by.get(o.target), log = [];
      if (type === "charge" && (!T || T.sys.status.destroyed || (T.sys.status.prone && U.isMech(A)))) { out.push(section(A, [{ text: "Charge cancelled: the target fell or was destroyed." }])); }
      else if (type === "dfa" && (!T || T.sys.status.destroyed)) { out.push(section(A, [{ text: "Target gone: lands in its hex as a normal jump." }])); if (o.hex) { A.hex = o.hex; A.moved = true; } }
      else {
        A.sys.status.prone = type === "dfa" ? false : A.sys.status.prone;
        const p = computePhysical({ map, attacker: { ...A, facing: A.facing }, target: T, type }), failed = type === "dfa" ? (o.failed || unconscious(A)) : (A.sys.status.prone || unconscious(A));
        const tn = failed || p.reason ? 13 : p.tn; if (p.reason && !failed) log.push({ text: p.reason });
        const back = directionTo(A.hex, T.hex);
        const r = resolvePhysical(A, T, { type, tn, zone: p.zone, table: p.table ?? "hit", hexes: o.hexes, backZone: back >= 0 ? hitZone(back, A.facing) : "front" }, dice);
        out.push({ head: `${A.name} → ${T.name}: ${r.weapon}`, hit: r.hit, roll: r.roll, tn, lines: [...log, ...r.log], from: A.id, to: T.id }); if (r.move) moves.push({ ...r.move, A, T });
      }
    } else for (const d of list) {
      const T = by.get(d.target); if (!T) continue; const r = resolvePhysical(A, T, d, dice);
      out.push({ head: `${A.name} → ${T.name}: ${r.weapon}`, hit: r.hit, roll: r.roll, tn: d.tn, lines: r.log, from: A.id, to: T.id }); if (r.move) moves.push({ ...r.move, A, T });
    }
  }
  // Displacement waits until every attack is resolved (CR 76).
  const mutual = m => m.kind === "push" && moves.some(o => o.kind === "push" && o.A === m.T && o.T === m.A);
  for (const mv of moves) {
    const { A, T, kind } = mv, log = [], dir = directionTo(A.hex, T.hex), from = T.hex; if (dir < 0) continue; A.phase.landing = true;
    if (kind === "push" || kind === "charge") {
      if (mutual(mv)) log.push({ text: "Both pushes land: neither 'Mech moves" });
      else if (T.sys.status.destroyed || displace(T, dir, ctx, log)) { if (!A.sys.status.destroyed) { A.hex = from; A.moved = true; A.depth = map.at(from).depth || 0; } }
    } else {
      const ok = T.sys.status.destroyed || displace(T, dir, ctx, log, { alternatives: true });
      if (!ok) destroy(kind === "dfa" ? T : A, "nowhere to land", log);
      if (!A.sys.status.destroyed) { A.hex = from; A.moved = true; A.depth = map.at(from).depth || 0; if (kind === "dfaMiss") dfaMissFall(A, dice, log); }
    }
    if (log.length) out.push(section(A, log, `${A.name}: displacement`));
  }
  for (const m of all) if (m.phase) m.phase.landing = true;
  finish(all, out);
  for (const m of all) { m.sys.turn.physical = []; m.sys.turn.charge = null; m.sys.turn.dfa = null; }
  await saveAll(all);
  for (const m of all) if (m.moved && !m.sys.status.destroyed) await moveToken(m.doc, [m.hex], m.facing);
  await report(`Turn ${c.bt.turn}: Physical attacks`, out, "No physical attacks."); await markAll(all);
}
async function resolveHeatPhase(c) {
  const { all } = loadAll(c), out = [];
  for (const m of all) { const log = []; resolveHeat(m, dice, log); if (log.length) out.push(section(m, log)); }
  finish(all, out);
  await saveAll(all); await report(`Turn ${c.bt.turn}: Heat`, out, "No heat effects."); await markAll(all);
}
async function endTurn(c) {
  const { map, all } = loadAll(c), out = [];
  for (const m of all) {
    const log = [], w = m.sys.warrior;
    if (w.unconscious && !w.knockedOutThisTurn && !w.dead) { const tn = CONSCIOUSNESS[w.hits], r = dice.roll2(), ok = r.total >= tn; if (ok) w.unconscious = false; log.push({ t: "roll", dice: r.dice, ok, text: `Wake up: ${r.total} vs ${tn}+ — ${ok ? "conscious again" : "still out"}` }); }
    w.knockedOutThisTurn = false;
    if (U.isMech(m) && lifeSupportOut(m) && isSubmerged(map, m)) { pilotHit(m, 1, log, "drowning"); consciousnessCheck(m, dice, log); }
    if (m.kind === "aero") { AIR.endTurn(m, dice, log); if (m.crashDamage) { crashVictims(m, all, log); } }
    if (m.kind === "vehicle") { const d = m.sys.dmg; d.stunned = Math.max(0, (d.stunned || 0) - 1) + (d.stunNext || 0); d.stunNext = 0; }
    m.sys.turn = freshTurn(); if (log.length) out.push(section(m, log));
  }
  finish(all, out); await saveAll(all); if (out.length) await report(`Turn ${c.bt.turn}: End phase`, out); await markAll(all);
}
