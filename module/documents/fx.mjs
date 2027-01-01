/** Plays a phase's results on the map for everyone: a shot line, the roll, then the damage beside the target. */
import { ID, postLog } from "./field.mjs";
import { centerOfToken } from "./overlay.mjs";

export const SPEEDS = { off: "Off", fast: "Fast", normal: "Normal", slow: "Slow" };
const PACE = { fast: 0.5, normal: 1, slow: 1.7 }, MAX_MS = 60000, MAX_LINES = 8;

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
  finally { bar.el.remove(); for (const b of boxes.values()) b.linger(skipped ? 0 : 3500 * pace); }
}
/** Everything here lives in one fixed layer over the map. It takes no space, so it can never push Foundry's own panels around. */
function stage() { let el = document.getElementById("bt-fx-stage"); if (!el) { el = document.createElement("div"); el.id = "bt-fx-stage"; Object.assign(el.style, { position: "fixed", inset: "0", overflow: "hidden", pointerEvents: "none", zIndex: "90" }); document.body.append(el); } return el; }
function banner(fx) {
  document.getElementById("bt-fx")?.remove(); const el = document.createElement("div"); el.id = "bt-fx"; el.setAttribute("role", "status");
  const title = document.createElement("b"), what = document.createElement("span"), n = document.createElement("small"), b = document.createElement("button"); title.textContent = fx.title; b.type = "button"; b.textContent = "Skip"; b.addEventListener("click", skipAll); el.append(title, what, n, b); stage().append(el);
  return { el, set(s, i, all) { what.textContent = s.head; n.textContent = `${i + 1} of ${all}`; } };
}

/** Floating result boxes, one per unit. Each stays beside its unit while the map pans and zooms. */
const boxes = new Map(); let ticking = false;
class Box {
  constructor(id) { this.id = id; this.total = 0; this.el = document.createElement("div"); this.el.className = "bt-float"; Object.assign(this.el.style, { position: "absolute", left: "0", top: "0", width: "max-content", maxWidth: "290px", background: "#12181cf2", color: "#e3e7e4" }); stage().append(this.el); boxes.set(id, this); if (!ticking) { ticking = true; requestAnimationFrame(follow); } }
  /** Start a new result. What came before shrinks to a running total. */
  begin(head) { clearTimeout(this.timer); this.el.classList.remove("going"); this.el.replaceChildren(); const h = document.createElement("h5"); h.textContent = head; this.el.append(h); this.list = document.createElement("ul"); this.el.append(this.list); if (this.total) this.sum(); }
  add(str, cls) { const li = document.createElement("li"); li.className = `f-${cls}`; li.textContent = str; this.list.append(li); const d = /^(\d+) damage/.exec(str); if (d) { this.total += Number(d[1]); this.sum(); } this.place(); }
  sum() { this.foot ??= document.createElement("footer"); this.foot.textContent = `${this.total} damage taken`; this.el.append(this.foot); }
  place() {
    const T = canvas.ready && canvas.scene?.tokens.get(this.id); if (!T) return this.remove(); const at = canvas.clientCoordinatesFromCanvas(centerOfToken(T)), r = canvas.grid.sizeY * 0.58 * (canvas.stage?.scale?.x || 1), w = this.el.offsetWidth, h = this.el.offsetHeight, side = document.getElementById("sidebar")?.getBoundingClientRect(), right = (side?.width ? side.left : window.innerWidth) - 8;
    // Beside the unit: right if it fits, else left, so the unit itself and its hex stay in view.
    let x = at.x + r + 10; if (x + w > right) x = at.x - r - 10 - w; x = Math.max(8, Math.min(x, right - w)); const y = Math.max(56, Math.min(at.y - h / 2, window.innerHeight - h - 8)); this.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
  linger(ms) { clearTimeout(this.timer); this.timer = setTimeout(() => { this.el.classList.add("going"); this.timer = setTimeout(() => this.remove(), 400); }, ms); }
  remove() { clearTimeout(this.timer); this.el.remove(); if (boxes.get(this.id) === this) boxes.delete(this.id); }
}
function follow() { for (const b of [...boxes.values()]) b.place(); if (boxes.size) requestAnimationFrame(follow); else ticking = false; }

async function showStep(s, k) {
  const A = s.from ? canvas.scene.tokens.get(s.from) : null, T = canvas.scene.tokens.get(s.to); if (!T) return; if (T.hidden && !game.user.isGM) return;
  const layer = new PIXI.Container(); layer.eventMode = "none"; layer.zIndex = 9999; canvas.interface.addChild(layer);
  try {
    const c = centerOfToken(T), size = canvas.grid.sizeY;
    // Plain white until the roll is shown, so the colour does not give the result away.
    const marks = new PIXI.Graphics(), seen = A && !(A.hidden && !game.user.isGM), mark = hit => { marks.clear(); if (seen) shotLine(marks, centerOfToken(A), c, size, hit); marks.lineStyle(size * 0.05, hit === null ? 0xffffff : hit ? 0xff5a3c : 0xb9c2c8, 0.95).drawCircle(c.x, c.y, size * 0.52); }; layer.addChild(marks); mark(s.roll ? null : true);
    const box = boxes.get(s.to) ?? new Box(s.to); box.begin(s.head); box.place(); await wait(500 * k);
    if (s.roll) { const r = s.roll; mark(r.hit); box.add(r.tn > 12 ? `Automatic miss` : `Needs ${r.tn}+, rolled ${r.dice.join(" + ")} = ${r.total}: ${r.hit ? "HIT" : "MISS"}`, r.hit ? "rollhit" : "miss"); await wait(700 * k); }
    for (const l of s.lines) { box.add(l.text, l.t); await wait(550 * k); }
    await wait(900 * k); box.linger(6000 * k);
  } finally { if (!layer.destroyed) layer.destroy({ children: true }); }
}
/** Post a unit's own rolls (falls, standing up, movement checks) to chat and show anything that matters beside it. */
export async function announce(m, title, log) { const big = log.some(l => l.dice?.length || ["fall", "destroyed", "hit", "crit", "psr", "roll"].includes(l.t)), steps = big ? toSteps([{ head: title, lines: log, to: m.id }]) : []; return postLog(title, [{ lines: log }], { flags: steps.length ? { fx: { title, scene: canvas.scene.id, steps } } : null }); }
/** With results on the map, their chat cards stay in the chat tab and do not also pop up beside the sidebar. */
export function quietPopups() { document.body.classList.toggle("bt-quiet", game.settings.get(ID, "attackDisplay") !== "off"); }
function shotLine(g, a, b, size, hit) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy); if (len < 1) return; const ux = dx / len, uy = dy / len, miss = hit === false, off = miss ? size * 0.45 : 0, over = miss ? size * 0.6 : 0, x = b.x - uy * off + ux * over, y = b.y + ux * off + uy * over;
  g.lineStyle(size * 0.1, hit ? 0xff5a3c : 0x9aa5ac, 0.35).moveTo(a.x, a.y).lineTo(x, y).lineStyle(size * 0.035, hit ? 0xffe2a6 : 0xffffff, 0.95).moveTo(a.x, a.y).lineTo(x, y);
}
