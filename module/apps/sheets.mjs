import { ID, load, loadActor, postLog, dice, pilotSkills, tokenRotation } from "../documents/field.mjs";
import { ATTRIBUTES, CHARACTERISTICS, SKILLS, SUBSKILLS, characteristicOf, rollCheck, skillTarget, bodyLocation, BODY_NAMES, RANGED_MODS, MELEE_MODS, raiseSkillCost, raiseAttributeCost, raiseEdgeCost, applyWound, condition, isCombatSkill } from "../rules/character.mjs";
import { LOCATIONS, LOCATION_NAMES, HEAT_FIRE, HEAT_MP, HEAT_SHUTDOWN, HEAT_AMMO, structureFor } from "../rules/tables.mjs";
import { movement, weaponStatus, engineHits, gyroHits, sensorHits, lifeSupportOut } from "../rules/mech.mjs";
import { dissipation } from "../rules/heat.mjs";
import { physicalDamage } from "../rules/physical.mjs";
import { freshTurn } from "../data/models.mjs";
import { MovementPlanner } from "./planner.mjs"; import { WeaponAttackApp, PhysicalAttackApp } from "./weapons.mjs"; import { CharacterWizard } from "./wizard.mjs";
const { HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api; const { ActorSheetV2, ItemSheetV2 } = foundry.applications.sheets;
const T = n => `systems/${ID}/templates/${n}.hbs`, esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/* ------------------------------- MechWarrior ------------------------------- */
export class MechWarriorSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["btmw", "bt-sheet", "mechwarrior"], position: { width: 720, height: 760 }, window: { resizable: true }, form: { submitOnChange: true },
    actions: { save: MechWarriorSheet.#save, char: MechWarriorSheet.#char, skill: MechWarriorSheet.#skill, addSkill: MechWarriorSheet.#addSkill, raiseSkill: MechWarriorSheet.#raiseSkill, raiseAttr: MechWarriorSheet.#raiseAttr, raiseEdge: MechWarriorSheet.#raiseEdge, sp: { handler: MechWarriorSheet.#sp, buttons: [0, 2] }, box: MechWarriorSheet.#box, attack: MechWarriorSheet.#attack, unarmed: MechWarriorSheet.#unarmed, conscious: MechWarriorSheet.#conscious, edit: MechWarriorSheet.#edit, remove: MechWarriorSheet.#remove, wizard: MechWarriorSheet.#wizard, edgeReset: MechWarriorSheet.#edgeReset, damage: MechWarriorSheet.#damage, train: MechWarriorSheet.#train }
  };
  static PARTS = { header: { template: T("mw-header") }, tabs: { template: "templates/generic/tab-navigation.hbs" }, skills: { template: T("mw-skills"), scrollable: [""] }, combat: { template: T("mw-combat"), scrollable: [""] }, gear: { template: T("mw-gear"), scrollable: [""] }, bio: { template: T("mw-bio"), scrollable: [""] } };
  static TABS = { sheet: { tabs: [{ id: "skills", label: "Skills" }, { id: "combat", label: "Combat" }, { id: "gear", label: "Gear" }, { id: "bio", label: "Background" }], initial: "skills" } };
  async _preparePartContext(id, ctx, o) { const c = await super._preparePartContext(id, ctx, o); if (c.tabs?.[id]) c.tab = c.tabs[id]; return c; }
  async _prepareContext(o) {
    const c = await super._prepareContext(o), a = this.actor, s = a.system; c.tabs = this._prepareTabs("sheet"); const items = t => a.items.filter(i => i.type === t).sort((x, y) => x.name.localeCompare(y.name)), row = s.condition.row;
    const boxes = [0, 1, 2].map(r => ({ wf: r + 1, name: ["Good", "Fair", "Poor"][r], save: [3, 5, 7][r], cells: Array.from({ length: row }, (_, i) => { const n = r * row + i; return { n: n + 1, x: n < s.wounds.lethal, slash: n >= s.wounds.lethal && n < s.wounds.lethal + s.wounds.bruise }; }) }));
    return Object.assign(c, {
      actor: a, system: s, editable: this.isEditable, attrs: Object.entries(ATTRIBUTES).map(([k, n]) => ({ k, n, v: s.attributes[k], save: s.saves[k], cost: raiseAttributeCost(k, s.attributes[k] + 1) })), chars: Object.keys(CHARACTERISTICS).map(k => ({ k, n: k[0].toUpperCase() + k.slice(1), v: s.characteristics[k] })),
      skills: items("skill").map(i => ({ id: i.id, name: i.name, level: i.system.level, ch: i.system.characteristic.slice(0, 3).toUpperCase(), tn: s.characteristics[i.system.characteristic] - i.system.level, sp: i.system.sp, natural: i.system.natural, ap: raiseSkillCost(i.system.level + 1).ap })),
      advantages: items("advantage"), weapons: items("personalWeapon").map(i => ({ id: i.id, name: i.name, img: i.img, s: i.system, tn: this.#skillTN(i.system.skill), range: i.system.melee ? "melee" : [i.system.short, i.system.medium, i.system.long].map(x => x ?? "—").join(" / ") })), gear: items("gear"), boxes, th: Object.entries(BODY_NAMES).map(([k, n]) => ({ k, n, v: s.thresholds[k] })), edgeCost: raiseEdgeCost(s.edge.max + 1),
      bio: await foundry.applications.ux.TextEditor.implementation.enrichHTML(s.biography, { relativeTo: a }), mechs: game.actors.filter(m => m.type === "mech" && m.system.pilotUuid === a.uuid)
    });
  }
  #skillTN(name) { const s = this.actor.system, i = this.actor.items.find(x => x.type === "skill" && x.name === name); return s.characteristics[characteristicOf(name)] - (i?.system.level ?? 0); }
  /** Ask for a modifier, roll, post, and hand out the skill point for a 2 or 12. */
  async check(label, tn, kind, item = null) {
    const data = await DialogV2.prompt({ window: { title: label }, content: `<p>Target ${tn}+</p><div class="form-group"><label>Difficulty (−5 easy to +5 hard)</label><input type="number" name="mod" value="0" autofocus></div>`, ok: { label: "Roll", callback: (_e, b) => Number(b.form.elements.mod.value) || 0 }, rejectClose: false }); if (data === null || data === undefined) return null;
    return this.roll(label, tn + data, kind, item);
  }
  async roll(label, tn, kind, item = null) {
    const r = rollCheck(dice, tn, kind), lines = [{ dice: r.dice, t: r.success ? "ok" : "bad", text: `${r.total} vs ${tn}+: ${r.auto ? "automatic " : ""}${r.success ? "success" : "failure"}${r.auto ? "" : ` by ${r.margin}`}` }];
    if (kind !== "skill") lines.push({ text: kind === "best" ? "3D6, best two" : "Untrained: 3D6, lowest two" }); if (item && r.skillPoint && item.isOwner) { await item.update({ "system.sp": item.system.sp + 1 }); lines.push({ text: `Earns 1 Skill Point in ${item.name}` }); }
    await ChatMessage.create({ content: await foundry.applications.handlebars.renderTemplate(T("chat-log"), { title: label, sections: [{ lines }] }) + `<button type="button" class="bt-edge" data-label="${esc(label)}" data-tn="${tn}" data-kind="${kind}" data-uuid="${this.actor.uuid}">Reroll with Edge</button>`, speaker: ChatMessage.getSpeaker({ actor: this.actor }) }); return r;
  }
  static async rerollEdge(btn) { const a = await fromUuid(btn.dataset.uuid); if (!a?.isOwner) return; if (a.system.edge.value < 1) return ui.notifications.warn(`${a.name} has no Edge left.`); btn.disabled = true; await a.update({ "system.edge.value": a.system.edge.value - 1 }); return a.sheet.roll(`${btn.dataset.label} (Edge)`, Number(btn.dataset.tn), btn.dataset.kind); }
  static #save(_e, el) { const k = el.dataset.key; return this.check(`${ATTRIBUTES[k]} saving roll`, this.actor.system.saves[k], "best"); }
  static #char(_e, el) { const k = el.dataset.key; return this.check(`${el.dataset.name} saving roll`, this.actor.system.characteristics[k], "best"); }
  static #skill(_e, el) { const i = this.actor.items.get(el.closest("[data-id]").dataset.id); return this.check(i.name, this.actor.system.characteristics[i.system.characteristic] - i.system.level, i.system.natural ? "best" : "skill", i); }
  static async #addSkill() {
    const names = Object.keys(SKILLS).flatMap(n => SUBSKILLS[n]?.length ? SUBSKILLS[n].map(x => `${n}/${x}`) : [n]), have = new Set(this.actor.items.filter(i => i.type === "skill").map(i => i.name));
    const r = await DialogV2.wait({ window: { title: "Skill" }, content: `<div class="form-group"><label>Skill</label><select name="s">${names.filter(n => !have.has(n)).map(n => `<option>${esc(n)}</option>`).join("")}</select></div><div class="form-group"><label>Specialty (career skills, special interests)</label><input name="x"></div>`, buttons: [{ action: "add", label: "Add at level 1", callback: (_e, b) => ({ m: "add", s: b.form.elements.s.value, x: b.form.elements.x.value }) }, { action: "roll", label: "Roll untrained", callback: (_e, b) => ({ m: "roll", s: b.form.elements.s.value, x: "" }) }], rejectClose: false }); if (!r?.s) return;
    const name = r.x ? `${r.s.split("/")[0]}/${r.x}` : r.s, ch = characteristicOf(name); if (r.m === "roll") return this.check(`${name} (untrained)`, this.actor.system.characteristics[ch], "untrained");
    return this.actor.createEmbeddedDocuments("Item", [{ name, type: "skill", system: { characteristic: ch, level: 1 } }]);
  }
  /** Advancement (MW 51): 10 SP + AP, or AP alone at double cost, or SP alone at ten times the AP. */
  static async #raiseSkill(_e, el) {
    const i = this.actor.items.get(el.closest("[data-id]").dataset.id), s = i.system, c = raiseSkillCost(s.level + 1), ap = this.actor.system.ap, lrn = this.actor.system.attributes.lrn, cap = s.level + 1 > lrn, opts = [];
    if (s.sp >= c.sp && ap >= c.ap) opts.push({ action: "both", label: `${c.sp} SP + ${c.ap} AP` }); if (!cap && ap >= c.apOnly) opts.push({ action: "ap", label: `${c.apOnly} AP only` }); if (!cap && s.sp >= 10 * c.ap) opts.push({ action: "sp", label: `${10 * c.ap} SP only` });
    if (!opts.length) return ui.notifications.warn(`Raising ${i.name} to ${s.level + 1} needs ${c.sp} SP and ${c.ap} AP. You have ${s.sp} SP and ${ap} AP.`);
    const pick = await DialogV2.wait({ window: { title: `Raise ${i.name} to ${s.level + 1}` }, content: `<p>${s.sp} SP in this skill, ${ap} AP available.</p>`, buttons: opts, rejectClose: false }); if (!pick) return;
    await i.update({ system: { level: s.level + 1, sp: s.sp - (pick === "both" ? c.sp : pick === "sp" ? 10 * c.ap : 0) } }); await this.actor.update({ "system.ap": ap - (pick === "both" ? c.ap : pick === "ap" ? c.apOnly : 0) });
  }
  async #spend(cost, what, update) { const ap = this.actor.system.ap; if (ap < cost) return ui.notifications.warn(`${what} costs ${cost} AP; you have ${ap}.`); if (await DialogV2.confirm({ window: { title: what }, content: `<p>Spend ${cost} AP?</p>` })) return this.actor.update({ ...update, "system.ap": ap - cost }); }
  static #raiseAttr(_e, el) { const k = el.dataset.key, v = this.actor.system.attributes[k] + 1; return this.#spend(raiseAttributeCost(k, v), `Raise ${ATTRIBUTES[k]} to ${v}`, { [`system.attributes.${k}`]: v }); }
  static #raiseEdge() { const v = this.actor.system.edge.max + 1; return this.#spend(raiseEdgeCost(v), `Raise Edge to ${v}`, { "system.edge.max": v, "system.edge.value": this.actor.system.edge.value + 1 }); }
  static #edgeReset() { return this.actor.update({ "system.edge.value": this.actor.system.edge.max }); }
  static #sp(ev, el) { const i = this.actor.items.get(el.closest("[data-id]").dataset.id); return i.update({ "system.sp": Math.max(0, i.system.sp + (ev.button === 2 ? -1 : 1)) }); }
  /** Training between missions: Skill Points equal to Learn, assigned freely (MW 51). */
  static async #train() {
    const sk = this.actor.items.filter(i => i.type === "skill"), n = this.actor.system.attributes.lrn, r = await DialogV2.prompt({ window: { title: `Training: assign ${n} Skill Points` }, content: `<div class="btmw">${sk.map(i => `<div class="form-group"><label>${esc(i.name)}</label><input type="number" min="0" name="${i.id}" value="0"></div>`).join("")}</div>`, ok: { label: "Assign", callback: (_e, b) => sk.map(i => [i.id, Number(b.form.elements[i.id].value) || 0]).filter(x => x[1] > 0) }, rejectClose: false });
    if (!r?.length) return; const t = r.reduce((a, x) => a + x[1], 0); if (t > n) return ui.notifications.warn(`That is ${t} points; training gives ${n} per mission or month.`); return this.actor.updateEmbeddedDocuments("Item", r.map(([id, v]) => ({ _id: id, "system.sp": this.actor.items.get(id).system.sp + v })));
  }
  static #box(ev, el) { const n = Number(el.dataset.n), w = this.actor.system.wounds; if (ev.shiftKey) { const b = Math.max(0, n - w.lethal); return this.actor.update({ "system.wounds.bruise": b === w.bruise ? b - 1 : b }); } const l = n === w.lethal ? n - 1 : n; return this.actor.update({ "system.wounds": { lethal: l, bruise: Math.max(0, w.lethal + w.bruise - l) } }); }
  static async #conscious() { const c = this.actor.system.condition, tough = this.actor.items.some(i => i.type === "advantage" && i.name === "Toughness"), r = await this.roll("Consciousness roll", c.save, tough ? "best" : "skill"); if (r) await this.actor.update({ "system.wounds.unconscious": !r.success }); }
  static async #damage() {
    const r = await DialogV2.prompt({ window: { title: "Take damage" }, content: `<div class="form-group"><label>Damage</label><input type="number" name="d" value="1" min="0"></div><div class="form-group"><label>Location</label><select name="l">${Object.entries(BODY_NAMES).map(([k, n]) => `<option value="${k}">${n}</option>`).join("")}</select></div><div class="form-group"><label>Bruise damage</label><input type="checkbox" name="b"></div>`, ok: { label: "Apply", callback: (_e, b) => ({ d: Number(b.form.elements.d.value), l: b.form.elements.l.value, b: b.form.elements.b.checked }) }, rejectClose: false }); if (r) return applyPersonalDamage(this.actor, r.d, r.l, r.b);
  }
  static #attack(_e, el) { return personalAttack(this, this.actor.items.get(el.closest("[data-id]").dataset.id)); }
  static #unarmed() { return personalAttack(this, { name: "Unarmed", system: { skill: "Unarmed Combat", melee: true, damage: `1d6+${this.actor.system.attributes.bld}`, bruise: true, ammo: { value: 0, max: 0 } } }); }
  static #edit(_e, el) { this.actor.items.get(el.closest("[data-id]").dataset.id)?.sheet.render(true); }
  static async #remove(_e, el) { const i = this.actor.items.get(el.closest("[data-id]").dataset.id); if (i && await DialogV2.confirm({ window: { title: "Remove?" }, content: `<p>Remove ${esc(i.name)}?</p>` })) return i.delete(); }
  static #wizard() { return new CharacterWizard({ actor: this.actor }).render(true); }
}
/** One personal-scale attack (MW 53-56). */
async function personalAttack(sheet, item) {
  const s = item.system, a = sheet.actor, skill = a.items.find(i => i.type === "skill" && i.name === s.skill), base = a.system.characteristics[characteristicOf(s.skill)] - (skill?.system.level ?? 0), mods = s.melee ? MELEE_MODS : RANGED_MODS;
  const r = await DialogV2.prompt({ window: { title: `Attack: ${item.name}` }, position: { width: 420 }, content: `<div class="btmw"><p>${esc(s.skill)} ${base}+${skill ? "" : " (untrained)"}</p>${s.melee ? "" : `<div class="form-group"><label>Range</label><select name="range"><option value="0">Short (to ${s.short ?? "—"})</option>${s.medium ? `<option value="2">Medium (to ${s.medium})</option>` : ""}${s.long ? `<option value="4">Long (to ${s.long})</option>` : ""}</select></div>`}<div class="bt-mods">${mods.map(([n, v], i) => `<label><input type="checkbox" name="m${i}" value="${v}"> ${n} <b>${v > 0 ? "+" : ""}${v}</b></label>`).join("")}</div><div class="form-group"><label>Other</label><input type="number" name="x" value="0"></div></div>`, ok: { label: "Attack", callback: (_e, b) => { const f = b.form.elements, on = mods.filter((_, i) => f[`m${i}`].checked); return { mod: on.reduce((n, m) => n + m[1], 0) + Number(f.range?.value || 0) + (Number(f.x.value) || 0), aimed: on.find(m => /^Aimed/.test(m[0]))?.[0] }; } }, rejectClose: false }); if (!r) return;
  if (s.ammo?.max) { if (s.ammo.value < 1) return ui.notifications.warn(`${item.name} is empty. Reloading is a Complex Action.`); await item.update({ "system.ammo.value": s.ammo.value - 1 }); }
  const tn = base + r.mod, roll = rollCheck(dice, tn, skill ? (skill.system.natural ? "best" : "skill") : "untrained"), lines = [{ dice: roll.dice, t: roll.success ? "ok" : "bad", text: `${roll.total} vs ${tn}+: ${roll.success ? "HIT" : "miss"}` }]; let btn = "";
  if (roll.skillPoint && skill) { await skill.update({ "system.sp": skill.system.sp + 1 }); lines.push({ text: `Earns 1 Skill Point in ${skill.name}` }); }
  if (roll.success) {
    const L = r.aimed ? { dice: [], loc: /head/i.test(r.aimed) ? "head" : /torso/i.test(r.aimed) ? "torso" : "rightArm", critical: false } : bodyLocation(dice); lines.push({ dice: L.dice, text: `${r.aimed ? r.aimed : BODY_NAMES[L.loc]}${L.critical ? ": CRITICAL, damage doubled" : ""}` });
    if (/^[\dd+\-*() ]+$/i.test(s.damage)) { const d = await new Roll(s.damage).evaluate(), n = Math.max(0, d.total) * (L.critical ? 2 : 1); lines.push({ t: "result", text: `${n} ${s.bruise ? "bruise" : "lethal"} damage (${s.damage}${L.critical ? " ×2" : ""})` }); btn = `<button type="button" class="bt-apply" data-d="${n}" data-l="${L.loc}" data-b="${s.bruise ? 1 : ""}">Apply to targets</button>`; } else lines.push({ text: `Damage: ${s.damage}` });
  }
  await ChatMessage.create({ content: await foundry.applications.handlebars.renderTemplate(T("chat-log"), { title: `${a.name}: ${item.name}`, sections: [{ lines }] }) + btn, speaker: ChatMessage.getSpeaker({ actor: a }) });
}
export async function applyPersonalDamage(actor, amount, loc, bruise) {
  const s = actor.system, bld = s.attributes.bld, w = applyWound(bld, s.wounds, amount, bruise), c = condition(bld, w.lethal, w.bruise), th = s.thresholds[loc], lines = [{ text: `${amount} ${bruise ? "bruise" : "lethal"} damage to the ${BODY_NAMES[loc].toLowerCase()}. Condition: ${c.dead ? "DEAD" : c.name}.` }]; let out = s.wounds.unconscious;
  if (c.dead) out = true; else if (c.out) { out = true; lines.push({ text: "Condition Monitor full: falls unconscious." }); }
  else if (!bruise || loc === "head") { const tough = actor.items.some(i => i.type === "advantage" && i.name === "Toughness"), r = rollCheck(dice, c.save, tough ? "best" : "skill"); if (!r.success) out = true; lines.push({ dice: r.dice, t: r.success ? "ok" : "bad", text: `Consciousness: ${r.total} vs ${c.save}+, ${r.success ? "stays up" : "falls unconscious"}` }); }
  if (!bruise && th > 0 && amount > th) { const dis = amount > 2 * th; lines.push({ t: "result", text: `${BODY_NAMES[loc]} ${dis ? "DISABLED" : "INCAPACITATED"}: Build saving roll at +${c.woundFactor} (MW 57-58)` }); if (loc === "head" || loc === "torso") out = true; }
  await actor.update({ system: { wounds: { lethal: w.lethal, bruise: w.bruise, unconscious: out, stabilized: bruise ? s.wounds.stabilized : false } } }); return postLog(actor.name, [{ lines }]);
}

/* ------------------------------- BattleMech ------------------------------- */
export class MechSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["btmw", "bt-sheet", "mech"], position: { width: 900, height: 820 }, window: { resizable: true }, form: { submitOnChange: true },
    actions: { slot: MechSheet.#slot, edit: MechSheet.#edit, repair: MechSheet.#repair, move: MechSheet.#open, fire: MechSheet.#open, melee: MechSheet.#open, unpilot: MechSheet.#unpilot, pilot: MechSheet.#pilot, unjam: MechSheet.#unjam, resetTurn: MechSheet.#resetTurn, structure: MechSheet.#structure }
  };
  static PARTS = { header: { template: T("mech-header") }, tabs: { template: "templates/generic/tab-navigation.hbs" }, record: { template: T("mech-record"), scrollable: [""] }, crits: { template: T("mech-crits"), scrollable: [""] }, setup: { template: T("mech-setup"), scrollable: [""] } };
  static TABS = { sheet: { tabs: [{ id: "record", label: "Record sheet" }, { id: "crits", label: "Critical hits" }, { id: "setup", label: "Design" }], initial: "record" } };
  async _preparePartContext(id, ctx, o) { const c = await super._preparePartContext(id, ctx, o); if (c.tabs?.[id]) c.tab = c.tabs[id]; return c; }
  async _prepareContext(o) {
    const c = await super._prepareContext(o), a = this.actor, s = a.system; c.tabs = this._prepareTabs("sheet"); const m = loadActor(a), mv = movement(m), p = pilotSkills(a), d = dissipation(m), step = tb => tb.map(x => x[0]), marks = new Set([...step(HEAT_FIRE), ...step(HEAT_MP), ...step(HEAT_SHUTDOWN), ...step(HEAT_AMMO)]);
    const effect = n => [...HEAT_SHUTDOWN.filter(x => x[0] === n).map(x => x[1] === Infinity ? "Shutdown" : `Shutdown, avoid ${x[1]}+`), ...HEAT_AMMO.filter(x => x[0] === n).map(x => `Ammo explosion, avoid ${x[1]}+`), ...HEAT_MP.filter(x => x[0] === n).map(x => `−${x[1]} MP`), ...HEAT_FIRE.filter(x => x[0] === n).map(x => `+${x[1]} to fire`)].join("; ");
    const pips = (v, max) => Array.from({ length: max }, (_, i) => i < v);
    return Object.assign(c, {
      actor: a, system: s, editable: this.isEditable, mv, warrior: m.sys.warrior, linked: p ? { name: p.name, uuid: s.pilotUuid } : null, diss: d, sinks: `${d.active}${s.heat.double ? ` (${d.base})` : ""}`,
      locs: LOCATIONS.map(k => { const L = s.loc[k]; return { k, n: LOCATION_NAMES[k], L, torso: ["LT", "CT", "RT"].includes(k), out: L.gone || L.is <= 0, a: pips(L.armor, L.armorMax), r: pips(L.rear, L.rearMax), i: pips(L.is, L.isMax), low: L.armorMax && L.armor / L.armorMax < 0.34 }; }),
      weapons: m.items.filter(i => i.type === "mechWeapon").map(w => { const st = weaponStatus(m, w.uid), x = w.sys, ammo = x.ammoKey ? m.items.filter(i => i.type === "ammo" && i.sys.ammoKey === x.ammoKey).reduce((n, b) => n + b.sys.shots, 0) : ""; return { id: w.id, uid: w.uid, name: w.name, loc: x.location, heat: x.heat + (x.rapid ? "/shot" : ""), dmg: x.cluster ? `${x.perHit}/hit, ${Array.isArray(x.cluster) ? x.cluster.join("/") : x.cluster}` : Array.isArray(x.damage) ? x.damage.join("/") : x.damage, min: x.min || "—", s: x.short ?? "—", m: x.medium ?? "—", l: x.long ?? "—", ammo, dead: st.destroyed, damaged: st.damaged, jammed: x.jammed }; }),
      ammo: m.items.filter(i => i.type === "ammo").map(b => ({ id: b.id, name: b.name, loc: b.sys.location, shots: b.sys.shots, max: b.sys.shotsMax })), equipment: m.items.filter(i => i.type === "mechEquipment").map(e => ({ id: e.id, name: e.name, loc: e.sys.location })),
      melee: [["Punch", `${physicalDamage(m, "punch", "LA")} / ${physicalDamage(m, "punch", "RA")}`], ["Kick", physicalDamage(m, "kick", "LL")], ["Charge", `${s.tonnage / 5} × (TMM+1)`], ["Death from above", s.jump ? physicalDamage(m, "dfa") : "—"]],
      critTables: LOCATIONS.map(k => ({ k, n: LOCATION_NAMES[k], down: s.loc[k].gone || s.loc[k].is <= 0, case: ["", "CASE", "CASE II"][s.loc[k].case], slots: s.crits[k].map((x, i) => ({ ...x, i, inert: ["empty", "structure", "armor", "case", "tsm"].includes(x.type), top: i === 0 ? "1–3" : i === 6 ? "4–6" : "" })) })),
      hits: { engine: engineHits(m), gyro: gyroHits(m), sensors: sensorHits(m), life: lifeSupportOut(m) }, heatScale: Array.from({ length: 31 }, (_, i) => 30 - i).map(n => ({ n, on: s.heat.value >= n && n > 0, mark: marks.has(n), effect: effect(n) })), heatEffects: [30, 28, 26, 25, 24, 23, 22, 20, 19, 18, 17, 15, 14, 13, 10, 8, 5].map(n => ({ n, e: effect(n), on: s.heat.value >= n })), consciousness: [3, 5, 7, 10, 11, "Dead"].map((v, i) => ({ v, on: s.warrior.hits > i })),
      pilots: game.actors.filter(x => x.type === "mechwarrior").map(x => ({ uuid: x.uuid, name: x.name, sel: x.uuid === s.pilotUuid })), facings: ["North", "Northeast", "Southeast", "South", "Southwest", "Northwest"].map((n, i) => ({ i, n, sel: i === s.facing })), token: !!this.#tok(), notes: await foundry.applications.ux.TextEditor.implementation.enrichHTML(s.notes, { relativeTo: a })
    });
  }
  #tok() { return this.actor.isToken ? this.actor.token : this.actor.getActiveTokens(false, true)[0]; }
  static #open(_e, el) { const t = this.#tok(); if (!t) return ui.notifications.warn("Put this 'Mech on the scene first."); return { move: MovementPlanner, fire: WeaponAttackApp, melee: PhysicalAttackApp }[el.dataset.action].open(t); }
  static #slot(_e, el) { const l = el.dataset.loc, i = Number(el.dataset.i), arr = foundry.utils.deepClone(this.actor.system.toObject().crits[l]); arr[i].hit = !arr[i].hit; if (!arr[i].hit) arr[i].hits = 0; return this.actor.update({ [`system.crits.${l}`]: arr }); }
  static #edit(_e, el) { this.actor.items.get(el.closest("[data-id]").dataset.id)?.sheet.render(true); }
  /** Restore everything to factory condition. */
  static async #repair() {
    if (!(await DialogV2.confirm({ window: { title: "Full repair?" }, content: "<p>Restores armor, structure, critical slots, ammunition and heat, and clears the pilot's hits on this sheet.</p>" }))) return; const o = this.actor.system.toObject(), loc = {}, crits = {};
    for (const l of LOCATIONS) { const L = o.loc[l]; loc[l] = { armor: L.armorMax, rear: L.rearMax, is: L.isMax, gone: false, breached: false }; crits[l] = o.crits[l].map(s => ({ ...s, hit: false, hits: 0 })); }
    await this.actor.update({ system: { loc, crits, turn: freshTurn(), heat: { value: 0, off: 0 }, status: { prone: false, shutdown: false, voluntaryShutdown: false, destroyed: false, reason: "", club: "" }, warrior: { hits: 0, unconscious: false, dead: false, knockedOutThisTurn: false } } });
    await this.actor.updateEmbeddedDocuments("Item", this.actor.items.filter(i => i.type === "ammo" || i.type === "mechWeapon").map(i => ({ _id: i.id, system: i.type === "ammo" ? { shots: i.system.shotsMax } : { jammed: false, expended: false } })));
  }
  static #resetTurn() { return this.actor.update({ system: { turn: freshTurn() } }); }
  static #structure() { const is = structureFor(this.actor.system.tonnage); return this.actor.update({ system: { loc: Object.fromEntries(LOCATIONS.map(l => [l, { is: is[l], isMax: is[l] }])) } }); }
  static #unpilot() { return this.actor.update({ "system.pilotUuid": "" }); }
  static async #pilot() { const p = await fromUuid(this.actor.system.pilotUuid); p?.sheet.render(true); }
  /** Clearing a jammed rotary autocannon: Gunnery roll at +3 (CR 183). */
  static async #unjam(_e, el) { const i = this.actor.items.get(el.closest("[data-id]").dataset.id), g = loadActor(this.actor).sys.warrior.gunnery + 3, r = dice.roll2(), ok = r.total >= g; if (ok) await i.update({ "system.jammed": false }); return postLog(this.actor.name, [{ lines: [{ dice: r.dice, t: ok ? "ok" : "bad", text: `Clear ${i.name}: ${r.total} vs ${g}+, ${ok ? "ready to fire next turn" : "still jammed"}` }] }]); }
  /** Dropping a MechWarrior links them as pilot. */
  async _onDropActor(ev, actor) { if (actor?.type === "mechwarrior") { await this.actor.update({ "system.pilotUuid": actor.uuid }); return actor; } return super._onDropActor(ev, actor); }
  /** Weapons dropped on the sheet are mounted in the first location with room. */
  async _onDropItem(ev, item) {
    if (!["mechWeapon", "mechEquipment"].includes(item.type) || item.parent === this.actor) return super._onDropItem(ev, item);
    const o = this.actor.system.toObject(), n = item.system.slots || 1, spots = LOCATIONS.filter(l => o.crits[l].filter(s => s.type === "empty").length >= n); if (!spots.length) return ui.notifications.warn("No location has enough free critical slots.");
    const loc = await DialogV2.prompt({ window: { title: `Mount ${item.name}` }, content: `<div class="form-group"><label>Location (${n} slot${n > 1 ? "s" : ""})</label><select name="l">${spots.map(l => `<option value="${l}">${LOCATION_NAMES[l]}</option>`).join("")}</select></div>${item.system.ammoKey ? `<div class="form-group"><label>Tons of ammunition here</label><input type="number" name="a" value="1" min="0"></div>` : ""}`, ok: { label: "Mount", callback: (_e, b) => ({ l: b.form.elements.l.value, a: Number(b.form.elements.a?.value || 0) }) }, rejectClose: false }); if (!loc) return;
    const uid = foundry.utils.randomID(8), data = item.toObject(); delete data._id; Object.assign(data.system, { uid, location: loc.l }); let left = n; const arr = o.crits[loc.l], list = [data]; for (const s of arr) if (left && s.type === "empty") { Object.assign(s, { name: item.name, type: item.type === "mechWeapon" ? "weapon" : "equipment", uid }); left--; }
    const modes = data.system.modes?.filter(x => x.shots) ?? [], tons = loc.a; for (let k = 0; k < tons; k++) { const s = arr.find(x => x.type === "empty"); if (!s) break; const id = foundry.utils.randomID(8), md = modes.length ? modes[k % modes.length] : null, shots = md?.shots ?? data.system.shotsPerTon, name = `Ammo (${item.name}${md ? ` ${md.label}` : ""})`; Object.assign(s, { name, type: "ammo", uid: id }); list.push({ name, type: "ammo", system: { uid: id, location: loc.l, ammoKey: data.system.ammoKey, munition: md?.label ?? "", shots, shotsMax: shots, damagePerShot: md?.explosion ?? data.system.explosionPerShot, explosive: data.system.ammoExplosive } }); }
    await this.actor.update({ [`system.crits.${loc.l}`]: arr }); return this.actor.createEmbeddedDocuments("Item", list);
  }
}

/* ------------------------------- Items ------------------------------- */
const HIDE = new Set(["uid", "description", "types", "modes", "ammo"]);
export class BTItemSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = { classes: ["btmw", "bt-sheet", "item"], position: { width: 480, height: "auto" }, window: { resizable: true }, form: { submitOnChange: true } };
  static PARTS = { main: { template: T("item") } };
  async _prepareContext(o) {
    const c = await super._prepareContext(o), i = this.item, s = i.system, F = foundry.data.fields, label = k => k.replace(/([A-Z])/g, " $1").replace(/^./, x => x.toUpperCase());
    const fields = Object.entries(s.schema.fields).filter(([k]) => !HIDE.has(k)).map(([k, f]) => { const v = s[k], any = f instanceof F.AnyField, plain = any && (typeof v === "object"); return { k, label: label(k), v, bool: f instanceof F.BooleanField, num: f instanceof F.NumberField || (any && !plain), text: f instanceof F.StringField && !f.choices, choices: f.choices ? (Array.isArray(f.choices) ? f.choices : Object.keys(f.choices)).map(x => ({ x, sel: x === v })) : null, fixed: plain ? JSON.stringify(v) : null }; });
    return Object.assign(c, { item: i, system: s, fields, editable: this.isEditable, ammo: s.ammo, desc: await foundry.applications.ux.TextEditor.implementation.enrichHTML(s.description ?? "", { relativeTo: i }) });
  }
}
export { load, tokenRotation, isCombatSkill, skillTarget };
