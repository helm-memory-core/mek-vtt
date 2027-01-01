/** Canvas drawing: terrain under tokens, movement dice and facing on tokens, planning highlights, and hex clicks. */
import { tokenRotation, UNIT_TYPES, ID, readTerrain, getMap, verticesOf, centerOf, hexAt, isHexScene, hexLabel, mapSize, toRelative } from "./field.mjs";
import { fromKey, key } from "../rules/hex.mjs";

const PAL = { sky: { low: 0x86a9c4, space: 0x1b2230 }, ground: [0x8f9a66, 0xa39a68, 0xb39b6b, 0xbf9f74, 0xcaa986, 0xd6b79b], pit: 0x6d6a4a, water: [0x7fb0bf, 0x4f8fae, 0x2f6d93, 0x1f4f74], woods: [0, 0x4e7a3a, 0x2c5528], rough: 0x7a6a52, road: 0x9a9a98, building: 0x6a7078 };
let terrainLayer = null, plan = null, picker = null;
const text = (s, size, fill, o = {}) => { const T = new PIXI.Text(s, { fontFamily: "Signika, sans-serif", fontSize: size, fill, fontWeight: "bold", stroke: 0x10151a, strokeThickness: Math.max(2, size / 8), ...o }); T.anchor.set(0.5); T.resolution = 2; return T; };
const poly = h => verticesOf(h).flatMap(p => [p.x, p.y]);
/** Repeatable per-hex scatter so trees and rocks do not jump on redraw. */
function scatter(h, n, r) { let s = (h.col * 73856093) ^ (h.row * 19349663); const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff; const c = centerOf(h); return Array.from({ length: n }, () => { const a = rnd() * 6.283, d = Math.sqrt(rnd()) * r; return { x: c.x + Math.cos(a) * d, y: c.y + Math.sin(a) * d, k: 0.75 + rnd() * 0.5 }; }); }

export function drawTerrain(cells = null) {
  if (terrainLayer && !terrainLayer.destroyed) terrainLayer.destroy({ children: true }); terrainLayer = null;
  if (!isHexScene()) return; const rel = cells ?? readTerrain(), full = canvas.scene.getFlag(ID, "drawMap") === true;
  if (!full && !game.settings.get(ID, "showTerrain")) return;
  const map = getMap(), size = canvas.grid.sizeY, g = new PIXI.Graphics(), labels = new PIXI.Container(), { cols, rows } = mapSize(), off = map.off;
  const numbers = cols * rows <= 1600; // Thousands of text labels would swamp the canvas.
  const list = full ? Array.from({ length: cols * rows }, (_, i) => ({ col: i % cols, row: Math.floor(i / cols) })) : Object.keys(rel).map(fromKey);
  for (const r of list) {
    const t = { level: 0, ...(rel[key(r)] || {}) }, h = { col: r.col + off.col, row: r.row + off.row }, P = poly(h), c = centerOf(h), a = full ? 1 : 0.45;
    const sky = PAL.sky[canvas.scene.getFlag(ID, "airScale")]; const base = sky && !t.level ? sky : t.water || t.depth ? PAL.water[Math.min(3, t.depth || 0)] : t.level < 0 ? PAL.pit : PAL.ground[Math.min(5, t.level)];
    if (full || t.level || t.depth || t.water) g.beginFill(base, a).drawPolygon(P).endFill();
    if (t.level > 0) g.lineStyle(size * 0.03, 0x4b3f2a, 0.55).drawPolygon(P).lineStyle(0);
    if (t.road && t.exits) { g.lineStyle(size * 0.26, PAL.road, a); for (let d = 0; d < 6; d++) if (t.exits >> d & 1) { const x = d * Math.PI / 3; g.moveTo(c.x, c.y).lineTo(c.x + Math.sin(x) * size / 2, c.y - Math.cos(x) * size / 2); } g.lineStyle(0).beginFill(PAL.road, a).drawCircle(c.x, c.y, size * 0.13).endFill(); }
    else if (t.road) g.beginFill(PAL.road, a * 0.85).drawPolygon(P).endFill();
    if (t.rough || t.rubble) for (const p of scatter(h, t.rubble ? 9 : 6, size * 0.34)) g.beginFill(t.rubble ? 0x8d8377 : PAL.rough, 0.9).drawRect(p.x - size * 0.045 * p.k, p.y - size * 0.03 * p.k, size * 0.09 * p.k, size * 0.06 * p.k).endFill();
    if (t.swamp) for (const p of scatter(h, 5, size * 0.33)) g.beginFill(0x4c6048, 0.8).drawEllipse(p.x, p.y, size * 0.1, size * 0.04).endFill();
    if (t.woods) for (const p of scatter(h, t.woods === 2 ? 11 : 6, size * 0.35)) { g.beginFill(0x1d2f1a, 0.55).drawCircle(p.x + 2, p.y + 3, size * 0.085 * p.k).endFill(); g.beginFill(PAL.woods[t.woods], 1).drawCircle(p.x, p.y, size * 0.085 * p.k).endFill(); }
    if (t.foliage) for (const p of scatter(h, 9, size * 0.35)) g.beginFill(0x7d9440, 0.9).drawRect(p.x, p.y - size * 0.05 * p.k, size * 0.025, size * 0.1 * p.k).endFill();
    if (t.impassable) g.lineStyle(size * 0.05, 0x8c1c13, 0.85).moveTo(c.x - size * 0.2, c.y - size * 0.2).lineTo(c.x + size * 0.2, c.y + size * 0.2).moveTo(c.x + size * 0.2, c.y - size * 0.2).lineTo(c.x - size * 0.2, c.y + size * 0.2).lineStyle(0);
    if (t.building) { const s = size * 0.3; g.beginFill(PAL.building, 1).lineStyle(2, 0x2b2f34, 1).drawRect(c.x - s, c.y - s, 2 * s, 2 * s).lineStyle(0).endFill(); }
    const tag = [t.level ? `L${t.level}` : "", t.depth ? `D${t.depth}` : "", t.building ? `B${t.building}` : ""].filter(Boolean).join(" ");
    if (tag) { const x = text(tag, size * 0.15, 0xffffff); x.position.set(c.x, c.y + size * 0.37); labels.addChild(x); }
    if (full && numbers) { const n = text(hexLabel(h), size * 0.1, 0x20262b, { strokeThickness: 0, fontWeight: "normal" }); n.position.set(c.x, c.y - size * 0.42); n.alpha = 0.7; labels.addChild(n); }
  }
  terrainLayer = new PIXI.Container(); terrainLayer.eventMode = "none"; terrainLayer.addChild(g, labels);
  Object.assign(terrainLayer, { elevation: 0, sortLayer: 100, sort: 0, zIndex: 0 });
  canvas.primary.addChild(terrainLayer); canvas.primary.sortDirty = true;
}

const DIE = { walk: [0xf4f4f0, 0x15181b], run: [0x15181b, 0xffffff], jump: [0xb3241c, 0xffffff] };
/** Facing arrow plus the rulebook's movement die: white walked, black ran, red jumped; the number is the target modifier. */
export function drawToken(token) {
  const doc = token?.document, sys = doc?.actor?.system; if (!token || !UNIT_TYPES.includes(doc?.actor?.type) || token.destroyed) return;
  token.btMark?.destroy({ children: true }); const box = token.btMark = new PIXI.Container(); box.eventMode = "none";
  const w = token.w, h = token.h, R = Math.min(w, h) / 2, a = sys.facing * Math.PI / 3, g = new PIXI.Graphics(), dir = (d, ang) => [w / 2 + Math.sin(ang) * d, h / 2 - Math.cos(ang) * d];
  const kind = doc.actor.type, riding = sys.status.carriedBy || sys.status.swarming; token.alpha = riding || sys.flight?.offmap ? 0.35 : 1;
  if (!sys.status.destroyed) {
    if (kind !== "infantry") g.lineStyle(Math.max(2, R * 0.05), 0x10151a, 1).beginFill(0xffc93c, 1).drawPolygon([...dir(R * 1.02, a), ...dir(R * 0.76, a - 0.3), ...dir(R * 0.76, a + 0.3)]).endFill();
    if (kind === "vehicle" && sys.loc.TU.isMax > 0) { const q = sys.dmg.turretJam || sys.dmg.turretLock ? sys.dmg.lockedAt : sys.turn.turret; if (q) { const t = a + q * Math.PI / 3; g.beginFill(0x54c7ec, 1).drawPolygon([...dir(R * 1.02, t), ...dir(R * 0.86, t - 0.13), ...dir(R * 0.86, t + 0.13)]).endFill(); } }
    if (sys.turn.twist) { const t = a + sys.turn.twist * Math.PI / 3; g.beginFill(0x54c7ec, 1).drawPolygon([...dir(R * 1.02, t), ...dir(R * 0.86, t - 0.13), ...dir(R * 0.86, t + 0.13)]).endFill(); }
    box.addChild(g);
    const c = DIE[sys.turn.mode];
    if (c) { const s = R * 0.42, x = w - s * 1.05, y = h - s * 1.05, d = new PIXI.Graphics(); d.lineStyle(2, 0x10151a, 1).beginFill(c[0], 1).drawRoundedRect(x, y, s, s, s * 0.2).endFill(); const n = text(String(sys.turn.tmm), s * 0.72, c[1], { strokeThickness: 0 }); n.position.set(x + s / 2, y + s / 2); box.addChild(d, n); }
    const st = [sys.status.prone && "PRONE", sys.status.shutdown && "SHUTDOWN", sys.warrior.unconscious && "PILOT OUT", kind === "vehicle" && sys.elevation > 0 && `EL ${sys.elevation}`, kind === "aero" && sys.flight.airborne && `ALT ${sys.flight.altitude}`, sys.status.swarming && "SWARMING", sys.status.carriedBy && "ABOARD"].filter(Boolean).join(" · ");
    if (st) { const n = text(st, R * 0.27, 0xffd9a0); n.position.set(w / 2, h / 2); box.addChild(n); }
  }
  token.addChild(box);
}
/** Middle of a token on the map. */
export const centerOfToken = doc => doc.getCenterPoint?.() ?? doc.object.center;
export const refreshTokens = () => { for (const t of canvas.tokens?.placeables ?? []) drawToken(t); };

/** Replace the planning overlay. fills: [{hex,color,alpha,label}], arrows: [{hex,facing,color}], line: [hex...] */
export function drawPlan({ fills = [], arrows = [], line = [], ghost = null } = {}) {
  clearPlan(); plan = new PIXI.Container(); plan.eventMode = "none"; const g = new PIXI.Graphics(), size = canvas.grid.sizeY; plan.addChild(g);
  for (const f of fills) { g.lineStyle(1.5, f.color, 0.9).beginFill(f.color, f.alpha ?? 0.22).drawPolygon(poly(f.hex)).endFill(); if (f.label !== undefined) { const c = centerOf(f.hex), n = text(String(f.label), size * 0.2, 0xffffff); n.position.set(c.x, c.y); plan.addChild(n); } }
  if (line.length > 1) { g.lineStyle(size * 0.05, 0xffc93c, 0.95); line.forEach((h, i) => { const c = centerOf(h); i ? g.lineTo(c.x, c.y) : g.moveTo(c.x, c.y); }); g.lineStyle(0); }
  // A faded copy of the unit where the plan ends, turned the way it will face.
  if (ghost) { const tex = ghost.doc.object?.texture ?? PIXI.Texture.from(foundry.utils.getRoute?.(ghost.doc.texture.src) ?? ghost.doc.texture.src), c = centerOf(ghost.hex), sp = new PIXI.Sprite(tex), fit = () => { if (!sp.destroyed && tex.width > 1) sp.scale.set(size / Math.max(tex.width, tex.height)); }; sp.anchor.set(0.5); sp.position.set(c.x, c.y); sp.alpha = 0.7; sp.angle = ghost.facing === null ? 0 : tokenRotation(ghost.facing); fit(); tex.baseTexture?.once?.("loaded", fit); plan.addChild(sp); }
  const tips = new PIXI.Graphics(); plan.addChild(tips);
  for (const a of arrows) { const c = centerOf(a.hex), t = a.facing * Math.PI / 3, R = size / 2, p = (d, x) => [c.x + Math.sin(x) * d, c.y - Math.cos(x) * d]; tips.lineStyle(Math.max(2, R * 0.05), 0x10151a, 1).beginFill(a.color ?? 0xffc93c, 1).drawPolygon([...p(R * 1.02, t), ...p(R * 0.72, t - 0.36), ...p(R * 0.72, t + 0.36)]).endFill(); }
  canvas.interface.addChild(plan);
}
export function clearPlan() { if (plan && !plan.destroyed) plan.destroy({ children: true }); plan = null; }

/** Take over left clicks on the board while a tool is active. Listens in the capture phase so core selection does not also fire. */
export function pickHexes(handlers) {
  stopPicking(); let down = false;
  const at = ev => hexAt(canvas.canvasCoordinatesFromClient({ x: ev.clientX, y: ev.clientY })), onBoard = ev => ev.target?.id === "board";
  const d = ev => { if (ev.button !== 0 || !onBoard(ev)) return; down = true; ev.stopImmediatePropagation(); ev.preventDefault(); handlers.click?.(at(ev), ev); };
  const m = ev => { if (down) { ev.stopImmediatePropagation(); handlers.drag?.(at(ev), ev); } };
  const u = ev => { if (down) { down = false; ev.stopImmediatePropagation(); handlers.release?.(); } };
  window.addEventListener("pointerdown", d, true); window.addEventListener("pointermove", m, true); window.addEventListener("pointerup", u, true);
  picker = { stop() { window.removeEventListener("pointerdown", d, true); window.removeEventListener("pointermove", m, true); window.removeEventListener("pointerup", u, true); } };
  return picker;
}
export function stopPicking() { picker?.stop(); picker = null; }

/** Make a blank flat-top hex scene, optionally with generated terrain. */
export async function createMapsheet({ name = "Mapsheet", cols = 15, rows = 17, terrain = "random", size = 120, cells = null, air = "" } = {}) {
  const sizeX = 2 * size / Math.sqrt(3); cells ??= terrain === "random" ? randomTerrain(cols, rows) : {};
  const S = foundry.documents.Scene ?? CONFIG.Scene.documentClass, cls = CONFIG.Scene.documentClass ?? S;
  return cls.create({ name, width: Math.ceil(sizeX * (0.75 * (cols - 1) + 1)), height: Math.ceil(size * (rows + 0.5)), padding: 0, grid: { type: CONST.GRID_TYPES.HEXODDQ, size, distance: 1, units: "hex", alpha: 0.35, color: "#1b2126" }, tokenVision: false, fog: { mode: 0, exploration: false }, flags: { [ID]: { cols, rows, drawMap: true, airScale: air || "ground", terrain: JSON.stringify(cells) } } });
}
export function randomTerrain(cols, rows, rng = Math.random) {
  const cells = {}, area = cols * rows, blob = (n, size, paint) => { for (let i = 0; i < n; i++) { let h = { col: Math.floor(rng() * cols), row: Math.floor(rng() * rows) }; for (let j = 0; j < size; j++) { if (h.col >= 0 && h.row >= 0 && h.col < cols && h.row < rows) paint(cells[key(h)] ??= { level: 0 }, j); h = { col: h.col + Math.floor(rng() * 3) - 1, row: h.row + Math.floor(rng() * 3) - 1 }; } } };
  blob(Math.round(area / 45), 7, (c, j) => { if (!c.depth) c.level = Math.min(3, Math.max(c.level || 0, j < 2 ? 2 : 1)); });
  blob(Math.round(area / 90), 6, c => { if (!c.level) { c.depth = 1; c.woods = 0; } });
  blob(Math.round(area / 22), 6, (c, j) => { if (!c.depth) c.woods = Math.max(c.woods || 0, j < 2 ? 2 : 1); });
  blob(Math.round(area / 60), 4, c => { if (!c.depth && !c.woods) c.rough = 1; });
  return cells;
}
export { toRelative };
