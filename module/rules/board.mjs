/**
 * MegaMek `.board` reader. Turns a board into this system's terrain cells and reports what could not be carried over.
 * Format: `size W H`, then one `hex CCRR LEVEL "terrain:density[:exits];..." "theme"` line per hex, row by row, then `end`.
 */
import { key, neighbor } from "./hex.mjs";

export const MAX_HEXES = 10000;
/** Cosmetic or bookkeeping entries that lose nothing worth reporting. */
const SILENT = new Set(["fluff", "road_fluff", "ground_fluff", "bldg_fluff", "foliage_elev", "bldg_elev", "bldg_cf", "bldg_class", "bldg_armor", "bldg_basement_type", "bldg_base_collapsed", "bridge_cf", "bridge_elev", "fuel_tank_cf", "fuel_tank_elev", "fuel_tank_magn", "arms", "legs", "none", "metal_deposit"]);
const IGNORED = {
  mud: "Mud: running turns do not trigger piloting rolls", sand: "Sand: level changes do not trigger piloting rolls", snow: "Snow: treated as clear", tundra: "Tundra: treated as clear", ice: "Ice: ignored, so frozen water is open water", black_ice: "Black ice: ignored",
  magma: "Magma: ignored, with no heat or damage", fire: "Fire: ignored", smoke: "Smoke: ignored, so it does not affect line of sight", geyser: "Geysers: ignored", hazardous_liquid: "Hazardous liquid: ignored", rapids: "Rapids: treated as ordinary water",
  fortified: "Fortified hexes: ignored", cliff_top: "Cliff tops: only the level difference counts", heavy_industrial: "Heavy industrial zones: ignored", solaris_elevator: "Elevators: ignored", screen: "Screens: ignored", ultra_sublevel: "Ultra sublevels: ignored"
};

function parseTerrain(text) {
  const out = {};
  for (const part of text.split(";")) { const p = part.trim().split(":"); if (!p[0]) continue; out[p[0].toLowerCase()] = { v: Number(p[1]) || 0, exits: p.length > 2 && p[2] !== "" ? Number(p[2]) || 0 : null }; }
  return out;
}

/** Convert one hex. `note(text)` records an approximation. Returns { cell, paved }. */
function convert(level, T, note) {
  const c = { level }, has = k => k in T, v = k => T[k]?.v ?? 0;
  if (has("water")) { if (v("water") > 0) c.depth = v("water"); }
  const thick = has("woods") ? v("woods") : v("jungle");
  if (thick > 0) {
    if (T.foliage_elev?.v === 1) { c.foliage = 1; note("Low woods (1 level high): treated as foliage"); }
    else { c.woods = Math.min(2, thick); if (thick > 2) note("Ultra-heavy woods or jungle: treated as heavy"); }
  } else if (has("planted_fields")) { c.foliage = 1; note("Planted fields: treated as foliage"); }
  if (has("rough")) { c.rough = 1; if (v("rough") > 1) note("Ultra rough: treated as rough"); }
  if (has("rubble")) { c.rubble = 1; if (v("rubble") > 5) note("Ultra rubble: treated as rubble"); }
  if (has("swamp")) { c.swamp = 1; if (v("swamp") > 1) note("Quicksand: treated as swamp"); }
  if (has("impassable")) c.impassable = 1;
  let paved = false;
  if (has("road")) { if (T.road.exits !== 0) { c.road = 1; if (T.road.exits) c.exits = T.road.exits & 63; } }
  if (has("pavement") && !c.road) { c.road = 1; paved = true; }
  if (has("building")) { c.building = Math.max(1, v("bldg_elev")); delete c.road; delete c.exits; paved = false; note("Buildings: block sight and give cover, but entering them is resolved by hand"); }
  else if (has("fuel_tank")) { c.building = Math.max(1, v("fuel_tank_elev")); delete c.road; delete c.exits; paved = false; note("Fuel tanks: treated as buildings, with no explosion"); }
  if (has("bridge") && !c.building) {
    const h = v("bridge_elev");
    // A 'Mech cannot pass under a deck this low, so the deck is the only level that matters.
    if (h <= 1) { c.level = level + h; delete c.depth; delete c.woods; delete c.foliage; delete c.rough; delete c.rubble; delete c.swamp; delete c.impassable; delete c.exits; c.road = 1; paved = false; if (T.bridge.exits) c.exits = T.bridge.exits & 63; note("Low bridges: treated as solid road at deck height, with no weight limit"); }
    else note("High bridges (2 or more levels up): left out, so 'Mechs move along the ground below");
  }
  for (const k of Object.keys(T)) if (IGNORED[k]) { if (!((k === "snow" || k === "sand") && v(k) === 0)) note(IGNORED[k]); } else if (!SILENT.has(k) && !KNOWN.has(k)) note(`${k}: not recognised, ignored`);
  return { cell: c, paved };
}
const KNOWN = new Set(["water", "woods", "jungle", "planted_fields", "rough", "rubble", "swamp", "impassable", "road", "pavement", "building", "fuel_tank", "bridge"]);

/** Parse a board. Returns { cols, rows, cells, notes: [{ text, count }] }. Throws on files that are not usable boards. */
export function parseBoard(text) {
  let cols = 0, rows = 0, n = 0, joinPavement = true; const cells = {}, paved = new Set(), counts = new Map(), seen = new Set();
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.trim(); if (!line || line.startsWith("#")) continue; let m;
    if ((m = /^size\s+(\d+)\s+(\d+)/i.exec(line))) {
      cols = Number(m[1]); rows = Number(m[2]);
      if (!cols || !rows) throw new Error("The board has no hexes.");
      if (cols * rows > MAX_HEXES) throw new Error(`This board is ${cols} x ${rows} hexes. The largest supported is ${MAX_HEXES} hexes in total.`);
    } else if (/^option\s+exit_roads_to_pavement\s+false/i.test(line)) joinPavement = false;
    else if ((m = /^hex\s+(\S+)\s+(-?\d+)\s+"([^"]*)"/i.exec(line))) {
      if (!cols) throw new Error("This does not look like a MegaMek board: no size line before the hexes.");
      // Hexes are listed row by row; four-digit numbers also say where they belong, which covers hand-edited files.
      let col = n % cols, row = Math.floor(n / cols); n++;
      if (/^\d{4}$/.test(m[1]) && cols < 100 && rows < 100) { col = Number(m[1].slice(0, 2)) - 1; row = Number(m[1].slice(2)) - 1; }
      if (col < 0 || row < 0 || col >= cols || row >= rows) continue;
      const T = parseTerrain(m[3]); if ("space" in T) throw new Error("This is a space map, which has no ground to fight on.");
      const k = key({ col, row }), local = new Set(), r = convert(Number(m[2]), T, t => local.add(t)); seen.add(k);
      for (const t of local) counts.set(t, (counts.get(t) || 0) + 1);
      if (r.paved) paved.add(k);
      if (Object.values(r.cell).some(Boolean)) cells[k] = r.cell;
    } else if (/^end\b/i.test(line)) break;
  }
  if (!cols) throw new Error("This does not look like a MegaMek board: no size line found.");
  if (!seen.size) throw new Error("The board lists no hexes.");
  const missing = cols * rows - seen.size; if (missing) counts.set("Hexes missing from the file: treated as clear", missing);
  // MegaMek joins roads to neighboring pavement unless the board says otherwise.
  if (joinPavement) for (const [k, c] of Object.entries(cells)) if (c.exits) { const [col, row] = k.split(",").map(Number); for (let d = 0; d < 6; d++) if (paved.has(key(neighbor({ col, row }, d)))) c.exits |= 1 << d; }
  return { cols, rows, cells, notes: [...counts].map(([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count) };
}

/** Join boards into one map, left to right ("wide") or top to bottom ("tall"). */
export function joinBoards(boards, dir) {
  if (boards.length === 1) return boards[0]; const wide = dir === "wide", cells = {}, notes = new Map(); let col = 0, row = 0;
  if (boards.some(b => wide ? b.rows !== boards[0].rows : b.cols !== boards[0].cols)) throw new Error(wide ? "Boards placed side by side must be the same height." : "Stacked boards must be the same width.");
  if (wide && boards.slice(0, -1).some(b => b.cols % 2)) throw new Error("Only boards with an even number of columns can sit side by side, because the hexes would not line up. Try stacking them.");
  for (const b of boards) {
    for (const [k, c] of Object.entries(b.cells)) { const [x, y] = k.split(",").map(Number); cells[key({ col: x + col, row: y + row })] = { ...c }; }
    for (const n of b.notes) notes.set(n.text, (notes.get(n.text) || 0) + n.count); if (wide) col += b.cols; else row += b.rows;
  }
  const cols = wide ? col : boards[0].cols, rows = wide ? boards[0].rows : row;
  if (cols * rows > MAX_HEXES) throw new Error(`Together these boards are ${cols} x ${rows} hexes. The largest supported is ${MAX_HEXES} hexes in total.`);
  return { cols, rows, cells, notes: [...notes].map(([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count) };
}
