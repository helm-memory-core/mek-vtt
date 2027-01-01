import fs from "node:fs";
import { parseMTF } from "../module/rules/mtf.mjs";
import { beginPhase } from "../module/rules/damage.mjs";
export const LIB = JSON.parse(fs.readFileSync(new URL("./fixtures/library.json", import.meta.url), "utf8"));
export function newTurn() { return { mode: "stand", hexes: 0, tmm: 0, mpSpent: 0, twist: 0, flip: false, declared: [], fired: [], heatMove: 0, heatWeapons: 0, heatOutside: 0, spotting: "", propArm: "LA", charge: null, dfa: null, acted: {} }; }
export function toMech(r, over = {}) {
  const sys = structuredClone(r.system);
  sys.warrior = { name: "", gunnery: 4, piloting: 5, hits: 0, unconscious: false, dead: false };
  sys.status = { prone: false, shutdown: false, destroyed: false, reason: "", club: "" }; sys.turn = newTurn();
  const m = { id: r.name, name: r.name, sys, items: r.items.map(i => ({ uid: i.system.uid, name: i.name, type: i.type, sys: structuredClone(i.system) })), hex: { col: 5, row: 5 }, facing: 0, depth: 0 };
  Object.assign(m, over.top || {}); Object.assign(sys.warrior, over.warrior || {}); Object.assign(sys.turn, over.turn || {}); Object.assign(sys.status, over.status || {});
  return beginPhase(m);
}
export const mtf = f => parseMTF(fs.readFileSync(new URL(`./fixtures/${f}.mtf`, import.meta.url), "utf8"), LIB);
export const mech = (f, over) => toMech(mtf(f), over);
/* ---- Total Warfare units ---- */
import { parseBLK, platoons } from "../module/rules/blk.mjs"; import { virtualItems } from "../module/rules/infantry.mjs";
const SPOTS = { vehicle: ["FR", "RS", "LS", "RR", "TU", "RO"], protomech: ["HD", "TO", "RA", "LA", "LG", "MG"], aero: ["NO", "RW", "LW", "AF"] };
/** Fill in what the Foundry data models would default, then build a working unit. */
export function toUnit(r, { top = {}, ...over } = {}) {
  const s = structuredClone(r.system), k = r.type; for (const l of SPOTS[k] ?? []) s.loc[l] = { armor: 0, armorMax: 0, ...(k === "aero" ? {} : { is: 0, isMax: 0 }), ...s.loc[l] };
  Object.assign(s, { status: { prone: false, shutdown: false, destroyed: false, reason: "", club: "", carriedBy: "", carriedMode: "", swarming: "" }, turn: { ...newTurn(), turret: 0, dir: 0, skid: false, erratic: false, noFire: "", physical: [], fixing: "" }, warrior: { name: "", gunnery: 4, piloting: 5, hits: 0, unconscious: false, dead: false, ...over.warrior } }); s.heat = { value: 0, sinks: 10, double: false, off: 0, ...s.heat };
  if (k === "vehicle") { s.elevation = 0; s.dmg = { mpLost: 0, sensors: 0, stunned: 0, stunNext: 0, jams: 0, lockedAt: 0, stab: {} }; } if (k === "protomech") s.hits = Object.fromEntries(SPOTS[k].map(l => [l, 0]));
  if (k === "aero") { s.dmg = { avionics: 0, engine: 0, fcs: 0, sensors: 0, thrusterL: 0, thrusterR: 0 }; s.bombs = { he: 0, cluster: 0, lg: 0 }; s.flight = { airborne: true, scale: "ground", velocity: 3, altitude: 5, straight: 0, offmap: false, out: false, evading: false, rolled: false, damage: 0, causes: [], path: [], attack: null, ...over.flight }; }
  if (k === "infantry") Object.assign(s, { antiMech: 8, spill: 0, troopers: [], men: 0, menMax: 0, stealth: "", ...s }); Object.assign(s.turn, over.turn); Object.assign(s.status, over.status); Object.assign(s, over.sys);
  const m = { id: top.id ?? r.name, name: r.name, kind: k, sys: s, items: r.items.map(i => ({ uid: i.system.uid, name: i.name, type: i.type, sys: structuredClone(i.system) })), hex: { col: 5, row: 5 }, facing: 0, depth: 0, riders: [], ...top }; if (k === "infantry") m.items.push(...virtualItems(s)); return beginPhase(m);
}
export const blk = f => parseBLK(fs.readFileSync(new URL(`./fixtures/${f}.blk`, import.meta.url), "utf8"), LIB);
export const unit = (f, over) => toUnit(blk(f), over);
export const PLATOONS = platoons(); export const platoon = (name, over) => toUnit(PLATOONS.find(p => p.name === name), over);
