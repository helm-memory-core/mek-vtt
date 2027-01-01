/** Token dragging and selection during a battle: both lead to the movement planner, so MP, facing and heat always count. */
import { ID, UNIT_TYPES, centerOf, tokenArt, tokenRotation, hexAt, mechTokens, tokenHex } from "../documents/field.mjs"; import { same as sameHex } from "../rules/hex.mjs"; import { currentBattle, units, eligible, PHASE_NAMES } from "../documents/battle.mjs"; import { MovementPlanner } from "./planner.mjs";

const moving = c => ["movement", "air"].includes(c?.bt.phase);
/** May this unit still move this phase, for this user? */
export function mayMove(doc, c = currentBattle()) { return !!(moving(c) && doc?.actor?.isOwner && UNIT_TYPES.includes(doc.actor.type) && !doc.actor.system.turn.actedMove && units(c).some(t => t.id === doc.id) && eligible(doc, c.bt.phase)); }
/** A click on another of your units that has yet to move switches to it. Returns false either way: nothing was planned. */
export function activate(h, except) { const t = mechTokens().find(x => x.id !== except && sameHex(tokenHex(x), h) && mayMove(x)); if (t) { t.object?.control({ releaseOthers: true }); MovementPlanner.for(t); } return false; }
/** preMoveToken: returning false keeps the token where it is. Moves made by the system itself use the "api" method and pass. */
export function onPreMove(doc, move) {
  if (!["dragging", "keyboard"].includes(move?.method) || !UNIT_TYPES.includes(doc.actor?.type) || !game.settings.get(ID, "limitMoves")) return; const c = currentBattle(); if (!c || !units(c).some(t => t.id === doc.id)) return;
  const { phase, turn } = c.bt; if (phase === "initiative" && turn === 1) return; // Still deploying.
  if (!moving(c)) { ui.notifications.warn(`${doc.name} can only move in the Movement phase. It is now the ${PHASE_NAMES[phase]} phase.`); return false; }
  if (!mayMove(doc, c)) { ui.notifications.warn(doc.actor.system.turn.actedMove ? `${doc.name} has already moved this turn.` : `${doc.name} cannot move now.`); return false; }
  const d = move.destination ?? move.pending?.waypoints?.at(-1); planTo(doc, d); return false;
}
async function planTo(doc, d) {
  const p = await MovementPlanner.for(doc); if (!p?.click || !d || !Number.isFinite(d.x)) return; const now = doc.getCenterPoint(), h = hexAt({ x: now.x + d.x - doc.x, y: now.y + d.y - doc.y }); if (sameHex(h, tokenHex(doc))) return;
  p.replan?.(); if (!p.click(h)) ui.notifications.warn(`${doc.name} cannot reach that hex with ${p.budget} MP.`);
}
/** controlToken: selecting a unit that has yet to move opens its movement window. */
export function onControl(token, on) { const d = token.document; if (!on || !game.settings.get(ID, "autoPlanner") || !mayMove(d) || MovementPlanner.current?.doc?.id === d.id) return; setTimeout(() => { if (token.controlled && canvas.tokens.controlled.length === 1 && MovementPlanner.current?.doc?.id !== d.id) MovementPlanner.for(d); }, 60); }

/** The picture and the triangle always agree. In battle only the movement window turns a unit; otherwise turning the token turns the unit, one hexside at a time. */
export function onRotate(doc, ch) {
  if (ch.rotation === undefined || !UNIT_TYPES.includes(doc.actor?.type) || doc.actor.type === "infantry") return; const now = tokenRotation(doc.actor.system.facing); if (ch.rotation === now) return; const c = currentBattle();
  if (c && game.settings.get(ID, "limitMoves") && units(c).some(t => t.id === doc.id) && !(c.bt.phase === "initiative" && c.bt.turn === 1)) { ch.rotation = now; return; }
  const turn = ((ch.rotation - now) % 360 + 540) % 360 - 180, step = Math.abs(turn) < 30 ? Math.sign(turn) : Math.round(turn / 60), f = (doc.actor.system.facing + step + 6) % 6; ch.rotation = tokenRotation(f); doc.actor.update({ system: { facing: f } });
}
/** Put a unit in the exact middle of its hex, turned the way it faces, with a picture every browser draws the same. */
export async function centre(doc) {
  if (!canvas.ready || !canvas.grid.isHexagonal || !UNIT_TYPES.includes(doc.actor?.type)) return; const c = doc.getCenterPoint(), m = centerOf(hexAt(c)), dx = m.x - c.x, dy = m.y - c.y, to = {}; if (Math.hypot(dx, dy) >= 1.5) Object.assign(to, { x: Math.round(doc.x + dx), y: Math.round(doc.y + dy) });
  const src = doc.texture?.src, art = tokenArt(src), rot = doc.actor.type === "infantry" ? doc.rotation : tokenRotation(doc.actor.system.facing); if (art !== src) to["texture.src"] = art; if (rot !== doc.rotation) to.rotation = rot;
  if (Object.keys(to).length) await doc.update(to, { animate: false, animation: { duration: 0 } });
}
