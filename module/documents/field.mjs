/**
 * The battlefield adapter: converts between Foundry documents/pixels and the plain objects the rules engine uses.
 */
import { HexMap } from "../rules/terrain.mjs";
import { key, fromKey, same, label } from "../rules/hex.mjs";
import { skillTarget, applyWound, condition } from "../rules/character.mjs";
import { Dice } from "../rules/dice.mjs";
import { submerged } from "../rules/terrain.mjs"; import * as U from "../rules/units.mjs"; import { virtualItems } from "../rules/infantry.mjs"; import { isImmobile } from "../rules/mech.mjs";
export const ID = "mek-vtt";
export const dice = new Dice(() => CONFIG.Dice.randomUniform ? CONFIG.Dice.randomUniform() : Math.random());

/* ------------------------------- Terrain storage ------------------------------- */
/** Hex of the scene's top-left corner, so terrain survives changes to scene padding. */
function origin() { const d = canvas.dimensions, g = canvas.grid, o = g.getOffset({ x: d.sceneX + g.sizeX / 2, y: d.sceneY + g.sizeY / 2 }); return { col: o.j, row: o.i }; }
export const originColumn = () => origin().col;
export function readTerrain(scene = canvas.scene) { try { return JSON.parse(scene?.getFlag(ID, "terrain") || "{}"); } catch { return {}; } }
export async function writeTerrain(cells, scene = canvas.scene) {
  const clean = {};
  for (const [k, t] of Object.entries(cells)) { const c = Object.fromEntries(Object.entries(t).filter(([, v]) => v)); if (Object.keys(c).length) clean[k] = c; }
  return scene.setFlag(ID, "terrain", JSON.stringify(clean));
}
export function mapSize(scene = canvas.scene) {
  const g = canvas.grid, d = canvas.dimensions;
  return { cols: scene.getFlag(ID, "cols") || Math.floor((d.sceneWidth - g.sizeX / 4) / (g.sizeX * 0.75) + 0.01), rows: scene.getFlag(ID, "rows") || Math.floor(d.sceneHeight / g.sizeY + 0.01) };
}
export const isHexScene = () => !!canvas?.ready && canvas.grid.isHexagonal && canvas.grid.columns === true && !canvas.grid.even;
class SceneMap extends HexMap { constructor(o, off) { super(o); this.off = off; } has(h) { const c = h.col - this.off.col, r = h.row - this.off.row; return c >= 0 && r >= 0 && c < this.cols && r < this.rows; } }
export function getMap() {
  const off = origin(), cells = {}, rel = readTerrain();
  for (const [k, v] of Object.entries(rel)) { const h = fromKey(k); cells[key({ col: h.col + off.col, row: h.row + off.row })] = { level: 0, ...v }; }
  return new SceneMap({ ...mapSize(), cells }, off);
}
export const toRelative = h => { const o = origin(); return { col: h.col - o.col, row: h.row - o.row }; };
export const hexLabel = h => label(toRelative(h));

/* ------------------------------- Pixels and tokens ------------------------------- */
export function hexAt(p) { const o = canvas.grid.getOffset(p); return { col: o.j, row: o.i }; }
export const centerOf = h => canvas.grid.getCenterPoint({ i: h.row, j: h.col });
export const verticesOf = h => canvas.grid.getVertices({ i: h.row, j: h.col });
export function tokenHex(doc) { return hexAt(doc.getCenterPoint(doc._source ?? doc)); }
export const UNIT_TYPES = ["mech", "vehicle", "infantry", "protomech", "aero"];
export const mechTokens = (scene = canvas.scene) => (scene?.tokens?.contents ?? []).filter(t => UNIT_TYPES.includes(t.actor?.type)); // Every combat unit, whatever its kind.
export const sideOf = doc => doc.disposition === CONST.TOKEN_DISPOSITIONS.FRIENDLY ? "friendly" : "hostile";
export const SIDE_NAMES = { friendly: "Friendly", hostile: "Hostile" };
/** The unit in a hex, 'Mechs first. Aircraft and passengers do not count. */
export function tokenAt(hex, except = null) { return mechTokens().sort((a, b) => (b.actor.type === "mech") - (a.actor.type === "mech")).find(t => t.actor.type !== "aero" && !t.actor.system.status.carriedBy && !t.actor.system.status.swarming && t.id !== except && !t.actor.system.status.destroyed && same(tokenHex(t), hex)) ?? null; }
/** Units riding on or swarming this one. */
export const riderTokens = (doc, scene = canvas.scene) => mechTokens(scene).filter(t => !t.actor.system.status.destroyed && (t.actor.system.status.carriedBy === doc.id || t.actor.system.status.swarming === doc.id));
/** Where a token of any size has to sit for its middle to be the middle of a hex. */
function topLeftFor(doc, h) { const at = centerOf(h), now = doc.getCenterPoint(), s = doc._source ?? doc; return { x: Math.round(s.x + at.x - now.x), y: Math.round(s.y + at.y - now.y) }; }
export async function moveToken(doc, hexes, facing) {
  const pts = hexes.map(h => topLeftFor(doc, h));
  const opts = { autoRotate: false, showRuler: false, constrainOptions: { ignoreWalls: true, ignoreCost: true } };
  if (pts.length) await doc.move(pts, opts);
  if (facing !== undefined && facing !== null) await doc.update({ rotation: tokenRotation(facing) });
  if (pts.length) for (const r of riderTokens(doc)) if (r.isOwner !== false) await r.move([topLeftFor(r, hexes.at(-1))], opts);
}
/** The bundled unit pictures as fixed-size images. SVG files without a size are drawn small and off center on the canvas in some browsers. */
const TOKEN = new RegExp(`^systems/${ID}/assets/((?:mech|vehicle|fighter)-[a-z]+|protomech|infantry|battle-armor)\\.svg$`);
export const tokenArt = src => typeof src === "string" ? src.replace(TOKEN, `systems/${ID}/assets/tokens/$1.webp`) : src;
export const tokenRotation = facing => (facing * 60 + (game.settings.get(ID, "artFacesDown") ? 180 : 0)) % 360;

/* ------------------------------- Rules-engine mechs ------------------------------- */
/** MechWarrior 2nd Edition skills that crew each kind of unit. */
function crewSkills(a) { const s = a.system; return { mech: ["Gunnery/'Mech", "Piloting/'Mech"], vehicle: ["Gunnery/Vehicular", s.motive === "vtol" ? "Piloting/VTOL" : "Drive"], aero: ["Gunnery/Aerospace", "Piloting/Aerospace"], infantry: s.type === "battlearmor" ? ["Gunnery/Battle Armor", "Piloting/Battle Armor"] : null }[a.type]; }
export function pilotSkills(actor) {
  const p = actor.system.pilotUuid ? fromUuidSync(actor.system.pilotUuid) : null, S = crewSkills(actor);
  if (p?.type !== "mechwarrior" || !S) return null;
  const lv = n => p.items.find(i => i.type === "skill" && i.name === n)?.system.level ?? 0;
  return { actor: p, name: p.name, gunnery: skillTarget(p.system.attributes, S[0], lv(S[0])), piloting: skillTarget(p.system.attributes, S[1], lv(S[1])) };
}
/** Working copy of a 'Mech. Nothing is saved until `save` is called. */
export function loadActor(actor, doc = null, map = null) {
  const src = actor.system.toObject ? actor.system.toObject() : foundry.utils.deepClone(actor.system), p = pilotSkills(actor);
  if (p) Object.assign(src.warrior, { name: p.name, gunnery: p.gunnery, piloting: p.piloting });
  if (doc) src.facing = actor.system.facing;
  const m = { kind: actor.type, id: doc?.id ?? actor.id, name: doc?.name ?? actor.name, actor, doc, sys: src, facing: actor.system.facing, hex: doc ? tokenHex(doc) : null, depth: 0, hitsBefore: src.warrior.hits,
    items: actor.items.filter(i => ["mechWeapon", "ammo", "mechEquipment"].includes(i.type)).map(i => ({ id: i.id, uid: i.system.uid || i.id, name: i.name, type: i.type, sys: i.system.toObject ? i.system.toObject() : foundry.utils.deepClone(i.system) })) };
  if (m.kind === "infantry") m.items.push(...virtualItems(src)); if (doc) m.side = sideOf(doc); m.immobileNow = isImmobile(m);
  if (map) m.map = map; if (doc && map) m.depth = U.onSurface(m) ? 0 : map.at(m.hex).depth || 0; if (m.kind === "vehicle" && doc) m.clampLoad = riderTokens(doc).some(t => t.actor.system.status.carriedMode === "outside") && !src.omni;
  return m;
}
/** Load a token's unit along with anything riding on it. */
export function load(doc, map = getMap()) { const m = loadActor(doc.actor, doc, map); m.riders = riderTokens(doc).map(t => loadActor(t.actor, t, map)); return m; }
/** Fields that change in play, by kind. */
const LIVE = { mech: ["loc", "crits", "heat"], vehicle: ["loc", "dmg", "elevation"], infantry: ["men", "spill", "troopers"], protomech: ["loc", "hits"], aero: ["loc", "dmg", "si", "bombs", "flight", "heat"] };
/** Save a unit and everything riding on it. */
export async function saveGroup(m) { await save(m); for (const r of m.riders ?? []) await save(r); }
export async function save(m) {
  const { status, turn, warrior } = m.sys, live = Object.fromEntries(LIVE[m.kind || "mech"].map(k => [k, m.sys[k]]));
  await m.actor.update({ system: { ...live, status, turn, facing: m.facing, warrior: { hits: warrior.hits, unconscious: warrior.unconscious, dead: warrior.dead, knockedOutThisTurn: !!warrior.knockedOutThisTurn } } });
  const dirty = m.items.filter(i => i.dirty && i.id).map(i => ({ _id: i.id, system: i.type === "ammo" ? { shots: i.sys.shots } : { jammed: !!i.sys.jammed, expended: !!i.sys.expended, malfunction: !!i.sys.malfunction, destroyed: !!i.sys.destroyed } }));
  if (dirty.length) await m.actor.updateEmbeddedDocuments("Item", dirty);
  for (const i of m.items) i.dirty = false;
  const gained = warrior.hits - m.hitsBefore; m.hitsBefore = warrior.hits;
  if (gained > 0) await woundPilot(m, gained);
}
/** Each 'Mech-scale hit marks one full row of Bruise Damage on the pilot's Condition Monitor (MW 5). */
async function woundPilot(m, hits) {
  const p = pilotSkills(m.actor)?.actor; if (!p?.isOwner) return;
  const bld = p.system.attributes.bld, w = applyWound(bld, p.system.wounds, hits * 2 * bld, true), dead = m.sys.warrior.dead && m.sys.warrior.hits >= 6;
  if (dead) { w.lethal = 6 * bld; w.bruise = 0; }
  const c = condition(bld, w.lethal, w.bruise);
  await p.update({ system: { wounds: { lethal: w.lethal, bruise: w.bruise, unconscious: m.sys.warrior.unconscious || c.out } } });
}
export const isSubmerged = (map, m) => submerged(map, U.losUnit(m));

/* ------------------------------- Chat ------------------------------- */
export async function postLog(title, sections, { subtitle = "", speaker = null, whisper = null, flags = null } = {}) {
  const content = await foundry.applications.handlebars.renderTemplate(`systems/${ID}/templates/chat-log.hbs`, { title, subtitle, sections });
  const data = { content, speaker: speaker ?? ChatMessage.getSpeaker({ alias: title }) }; if (whisper) data.whisper = whisper; if (flags) data.flags = { [ID]: flags };
  return ChatMessage.create(data);
}
