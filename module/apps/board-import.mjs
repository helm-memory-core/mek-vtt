/** Import MegaMek .board maps as scenes, or lay a board's terrain under the picture on the current scene. */
import { ID, isHexScene, mapSize, writeTerrain, originColumn } from "../documents/field.mjs"; import { createMapsheet } from "../documents/overlay.mjs"; import { parseBoard, joinBoards } from "../rules/board.mjs";
const esc = s => foundry.utils.escapeHTML(String(s));
const cleanName = f => f.replace(/\.board$/i, "").replace(/^\d+x\d+\s+/, "").trim() || "Imported map";

/** Create scenes from [{ name, text }]. layout: "separate" | "wide" | "tall". Returns [{ name, scene?, board?, error? }]. */
export async function importBoards(files, { layout = "separate" } = {}) {
  const out = [], good = [];
  for (const f of files) try { good.push({ name: cleanName(f.name), board: parseBoard(f.text) }); } catch (e) { out.push({ name: f.name, error: e.message }); }
  // A joined map with a piece missing would be misleading, so stop instead.
  if (layout !== "separate" && files.length > 1) { if (out.length) return out; const name = good.map(g => g.name).join(" + "); try { good.splice(0, good.length, { name, board: joinBoards(good.map(g => g.board), layout) }); } catch (e) { return [{ name, error: e.message }]; } }
  for (const g of good) { const { cols, rows, cells } = g.board, size = Math.max(60, Math.min(120, Math.floor(10000 / Math.max(cols, rows)))); out.push({ ...g, scene: await createMapsheet({ name: g.name, cols, rows, size, cells }) }); }
  return out;
}
/** Replace the current scene's terrain with a board's and leave its background picture alone. */
export async function applyBoard(file, scene = canvas.scene) {
  const name = cleanName(file.name); let board; try { board = parseBoard(file.text); } catch (e) { return { name: file.name, error: e.message }; }
  const { cols, rows } = mapSize(scene), notes = [...board.notes], cells = {};
  if (cols !== board.cols || rows !== board.rows) notes.unshift({ text: `The board is ${board.cols} x ${board.rows} hexes and the scene is ${cols} x ${rows}. Lined up from the top-left hex; check the edges` });
  if (originColumn() % 2) notes.unshift({ text: "The scene's first column sits half a hex low, so the board will not line up. Shift the grid offset by one column" });
  for (const [k, c] of Object.entries(board.cells)) { const [x, y] = k.split(",").map(Number); if (x < cols && y < rows) cells[k] = c; }
  await writeTerrain(cells, scene); return { name, board: { ...board, notes }, scene, applied: true };
}
const report = r => r.error ? `<li><b>${esc(r.name)}</b> was not imported. ${esc(r.error)}</li>` : `<li><b>${esc(r.name)}</b>, ${r.board.cols} x ${r.board.rows} hexes${r.board.notes.length ? `<ul>${r.board.notes.map(n => `<li>${esc(n.text)}${n.count ? ` (${n.count} hex${n.count === 1 ? "" : "es"})` : ""}</li>`).join("")}</ul>` : ". Everything carried over."}</li>`;

export async function boardDialog() {
  const { DialogV2 } = foundry.applications.api, here = isHexScene();
  const data = await DialogV2.prompt({ window: { title: "Import MegaMek map" }, content: `<div class="btmw"><p>Choose <code>.board</code> files. They are in the <code>data/boards</code> folder of any MegaMek download.</p><input type="file" name="f" accept=".board" multiple>
    <div class="form-group"><label>Create</label><select name="layout"><option value="separate">One new scene per board</option><option value="wide">One scene, boards side by side</option><option value="tall">One scene, boards stacked</option>${here ? '<option value="here">Terrain only, on the current scene</option>' : ""}</select></div>
    ${here ? "<p class=\"hint\">Terrain only keeps the scene's own picture and replaces all of its terrain.</p>" : ""}</div>`, ok: { label: "Import", callback: (_e, b) => ({ files: [...b.form.elements.f.files], layout: b.form.elements.layout.value }) }, rejectClose: false });
  if (!data) return; if (!data.files.length) return ui.notifications.warn("Choose at least one .board file.");
  if (data.layout === "here" && data.files.length > 1) return ui.notifications.warn("Choose a single board to use on the current scene.");
  const files = await Promise.all(data.files.map(async f => ({ name: f.name, text: await f.text() })));
  const results = data.layout === "here" ? [await applyBoard(files[0])] : await importBoards(files, { layout: data.layout });
  const made = results.filter(r => r.scene && !r.applied); if (made.length === 1) await made[0].scene.view();
  return DialogV2.prompt({ window: { title: "Import finished" }, content: `<div class="btmw bt-report"><ul>${results.map(report).join("")}</ul></div>`, ok: { label: "Close" }, rejectClose: false });
}
