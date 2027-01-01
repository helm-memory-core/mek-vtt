/** Plays a phase's results on the map for everyone: a shot line, the roll, then the damage beside the target. */
import { ID } from "./field.mjs";
import { centerOfToken } from "./overlay.mjs";

export const SPEEDS = { off: "Off", fast: "Fast", normal: "Normal", slow: "Slow" };
const PACE = { fast: 0.5, normal: 1, slow: 1.7 }, MAX_MS = 60000, MAX_LINES = 8;
const COLOR = { hit: 0xffd9a0, armor: 0xffffff, structure: 0xff9d6b, crit: 0xff7a5c, explosion: 0xff5a3c, destroyed: 0xff4430, fall: 0xffc93c, psr: 0xbfe3f2, roll: 0xbfe3f2, pilot: 0xffc93c, heat: 0xff9d6b, miss: 0xb9c2c8, note: 0xe3e7e4 };

/** Cut a log down to what reads at a glance: "10 damage to Left Arm, 6 armor left". */
export function brief(lines = []) {
  const out = [];
  for (const l of lines) {
    const left = /: \d+ (armor|internal structure), (\d+) left$/.exec(l.text), prev = out.at(-1);
    if (left && prev?.t === "hit") { prev.text = `${prev.text.replace(/, \d+ (armor|structure) left$/, "")}, ${left[2]} ${left[1] === "armor" ? "armor" : "structure"} left`; continue; }
    out.push({ t: l.t || "note", text: l.text, dice: l.dice?.length ? [...l.dice] : undefined });
  }
  return out.length > MAX_LINES ? [...out.slice(0, MAX_LINES - 1), { t: "note", text: `${out.length - MAX_LINES + 1} more in the chat log` }] : out;
}
/** Turn resolved log sections into steps. Sections without a unit to point at stay in chat only. */
export const toSteps = sections => sections.filter(s => s.to).map(s => ({ from: s.from && s.from !== s.to ? s.from : "", to: s.to, head: s.head, roll: s.roll ? { dice: [...s.roll.dice], total: s.roll.total, tn: s.tn, hit: !!s.hit } : null, lines: brief(s.lines) }));
/** How long a step runs, in milliseconds at normal speed. */
export const stepTime = s => 500 + (s.roll ? 700 : 0) + s.lines.length * 550 + 900;

let queue = Promise.resolve(), skip = null, skipped = false;
const wait = ms => skipped ? Promise.resolve() : new Promise(r => { const t = setTimeout(done, ms); function done() { clearTimeout(t); skip = null; r(); } skip = done; });
export const finished = () => queue;
export function skipAll() { skipped = true; skip?.(); }
/** Queue a set of steps on this screen. */
export function play(fx) {
  const speed = game.settings.get(ID, "attackDisplay"); if (speed === "off" || !fx?.steps?.length || !canvas?.ready || canvas.scene?.id !== fx.scene) return queue;
  return queue = queue.then(() => run(fx, PACE[speed] ?? 1)).catch(err => console.error(`${ID} | attack display`, err));
}
async function run(fx, pace) {
  if (canvas.scene?.id !== fx.scene) return;
  skipped = false; const total = fx.steps.reduce((n, s) => n + stepTime(s), 0) * pace, k = pace * Math.min(1, MAX_MS / total), bar = banner(fx);
  try { for (const [i, s] of fx.steps.entries()) { if (skipped || !canvas.ready || canvas.scene?.id !== fx.scene) break; bar.set(s, i, fx.steps.length); await showStep(s, k); } }
  finally { bar.el.remove(); }
}
function banner(fx) {
  document.getElementById("bt-fx")?.remove(); const el = document.createElement("div"); el.id = "bt-fx"; el.className = "btmw"; el.setAttribute("role", "status");
  const title = document.createElement("b"), what = document.createElement("span"), n = document.createElement("small"), b = document.createElement("button"); title.textContent = fx.title; b.type = "button"; b.textContent = "Skip"; b.addEventListener("click", skipAll); el.append(title, what, n, b); document.body.append(el);
  return { el, set(s, i, all) { what.textContent = s.head; n.textContent = `${i + 1} of ${all}`; } };
}
const text = (s, size, fill, o = {}) => { const T = new PIXI.Text(s, { fontFamily: "Signika, sans-serif", fontSize: size, fill, fontWeight: "bold", lineJoin: "round", wordWrap: true, wordWrapWidth: 420, ...o }); T.resolution = 2; return T; };
async function showStep(s, k) {
  const A = s.from ? canvas.scene.tokens.get(s.from) : null, T = canvas.scene.tokens.get(s.to); if (!T) return; if (T.hidden && !game.user.isGM) return;
  const layer = new PIXI.Container(); layer.eventMode = "none"; layer.zIndex = 9999; canvas.interface.addChild(layer);
  try {
    const c = centerOfToken(T), size = canvas.grid.sizeY, zoom = canvas.stage?.scale?.x || 1;
    // Plain white until the roll is shown, so the colour does not give the result away.
    const marks = new PIXI.Graphics(), seen = A && !(A.hidden && !game.user.isGM), mark = hit => { marks.clear(); if (seen) shotLine(marks, centerOfToken(A), c, size, hit); marks.lineStyle(size * 0.05, hit === null ? 0xffffff : hit ? 0xff5a3c : 0xb9c2c8, 0.95).drawCircle(c.x, c.y, size * 0.52); }; layer.addChild(marks); mark(s.roll ? null : true);
    // The panel keeps the same size on screen however far the map is zoomed out.
    const panel = new PIXI.Container(), rows = [], fit = Math.min(4, Math.max(0.6, 1 / zoom)); panel.scale.set(fit); layer.addChild(panel);
    const add = (str, px, fill) => { rows.push(text(str, px, fill)); layout(panel, rows, c, size, fit); };
    add(s.head, 18, 0xffffff); await wait(500 * k);
    if (s.roll) { const r = s.roll; mark(r.hit); add(r.tn > 12 ? `Automatic miss` : `Needs ${r.tn}+, rolled ${r.dice.join(" + ")} = ${r.total}: ${r.hit ? "HIT" : "MISS"}`, 22, r.hit ? 0xffc93c : 0xb9c2c8); await wait(700 * k); }
    for (const l of s.lines) { add(l.dice && l.t === "hit" ? `[${l.dice.join(" + ")}] ${l.text}` : l.text, 18, COLOR[l.t] ?? 0xe3e7e4); await wait(550 * k); }
    await wait(900 * k);
  } finally { if (!layer.destroyed) layer.destroy({ children: true }); }
}
/** Stack the rows above the unit, or below it when it stands near the top of the map. */
function layout(panel, rows, c, size, fit) {
  panel.removeChildren(); const pad = 9, gap = 3, w = Math.max(...rows.map(r => r.width)) + 2 * pad, h = rows.reduce((n, r) => n + r.height + gap, 2 * pad - gap), bg = new PIXI.Graphics(); bg.lineStyle(1.5, 0xffc93c, 0.9).beginFill(0x12181c, 0.9).drawRoundedRect(0, 0, w, h, 6).endFill(); panel.addChild(bg);
  let y = pad; for (const r of rows) { r.position.set(pad, y); y += r.height + gap; panel.addChild(r); }
  const d = canvas.dimensions, left = d.sceneX ?? 0, right = left + (d.sceneWidth ?? Infinity), above = c.y - size * 0.62 - h * fit, x = c.x - w * fit / 2;
  panel.position.set(Math.max(left, Math.min(x, right - w * fit)), above >= (d.sceneY ?? 0) ? above : c.y + size * 0.62);
}
function shotLine(g, a, b, size, hit) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy); if (len < 1) return; const ux = dx / len, uy = dy / len, miss = hit === false, off = miss ? size * 0.45 : 0, over = miss ? size * 0.6 : 0, x = b.x - uy * off + ux * over, y = b.y + ux * off + uy * over;
  g.lineStyle(size * 0.1, hit ? 0xff5a3c : 0x9aa5ac, 0.35).moveTo(a.x, a.y).lineTo(x, y).lineStyle(size * 0.035, hit ? 0xffe2a6 : 0xffffff, 0.95).moveTo(a.x, a.y).lineTo(x, y);
}
