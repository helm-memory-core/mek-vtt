/** Create 'Mech actors from MegaMek .mtf files. */
import { ID } from "../documents/field.mjs"; import { parseMTF } from "../rules/mtf.mjs"; import { parseBLK } from "../rules/blk.mjs"; import { weightClass } from "../rules/tables.mjs";
const { DialogV2 } = foundry.applications.api; let lib = null;
export async function weaponLibrary() { if (lib) return lib; const pack = game.packs.get(`${ID}.mech-weapons`), docs = pack ? await pack.getDocuments() : []; if (!docs.length) throw new Error("The 'Mech Weapons and Equipment compendium is missing or empty, so weapons cannot be matched. Reinstall the system."); return lib = docs.map(d => { const o = d.toObject(); return { name: o.name, type: o.type, img: o.img, system: o.system }; }); }
export const mechImage = tons => `systems/${ID}/assets/mech-${weightClass(tons).toLowerCase()}.svg`;
export async function importMTF(text) {
  const r = parseMTF(text, await weaponLibrary()), img = mechImage(r.system.tonnage);
  const actor = await CONFIG.Actor.documentClass.create({ name: r.name, type: "mech", img, system: r.system, items: r.items, prototypeToken: { name: r.name, texture: { src: img } } }); return { actor, warnings: r.warnings };
}
/** Token art by kind. */
export function unitImage(type, s = {}) { const b = n => `systems/${ID}/assets/${n}.svg`; if (type === "vehicle") return b(`vehicle-${{ hydrofoil: "naval", submarine: "naval" }[s.motive] ?? s.motive ?? "tracked"}`); if (type === "infantry") return b(s.type === "battlearmor" ? "battle-armor" : "infantry"); if (type === "aero") return b(s.type === "conventional" ? "fighter-conventional" : "fighter-aerospace"); if (type === "protomech") return b("protomech"); return mechImage(s.tonnage ?? 50); }
export async function importBLK(text) { const r = parseBLK(text, await weaponLibrary()), img = unitImage(r.type, r.system), actor = await CONFIG.Actor.documentClass.create({ name: r.name, type: r.type, img, system: r.system, items: r.items, prototypeToken: { name: r.name, texture: { src: img } } }); return { actor, warnings: r.warnings }; }
export async function importDialog() {
  const files = await DialogV2.prompt({ window: { title: "Import units" }, content: `<p>Choose MegaMek unit files: <code>.mtf</code> for 'Mechs, <code>.blk</code> for vehicles, battle armor, ProtoMechs and fighters. They are in the <code>mekfiles</code> folder of any MegaMek download.</p><input type="file" name="f" accept=".mtf,.blk" multiple>`, ok: { label: "Import", callback: (_e, b) => [...b.form.elements.f.files] }, rejectClose: false }); if (!files?.length) return;
  const E = foundry.utils.escapeHTML, lines = []; for (const f of files) try { const { actor, warnings } = await (/\.blk$/i.test(f.name) ? importBLK : importMTF)(await f.text()); lines.push(`<li><b>${E(actor.name)}</b>${warnings.length ? `<br>${warnings.map(w => E(w)).join("<br>")}` : ""}</li>`); } catch (e) { lines.push(`<li><b>${E(f.name)}</b> was not imported. ${E(e.message)}</li>`); }
  return DialogV2.prompt({ window: { title: "Import finished" }, content: `<ul>${lines.join("")}</ul>`, ok: { label: "Close" }, rejectClose: false });
}
