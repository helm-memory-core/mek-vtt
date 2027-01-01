/** Read MegaMek .mtf files (the community 'Mech file format) into this system's actor data. */
import { structureFor, SLOT_COUNT, LOCATIONS } from "./tables.mjs";
const LOC = { "Left Arm": "LA", "Right Arm": "RA", "Left Torso": "LT", "Right Torso": "RT", "Center Torso": "CT", "Head": "HD", "Left Leg": "LL", "Right Leg": "RL" };
const FIXED = { "Shoulder": "shoulder", "Upper Arm Actuator": "upperarm", "Lower Arm Actuator": "lowerarm", "Hand Actuator": "hand", "Hip": "hip", "Upper Leg Actuator": "upperleg", "Lower Leg Actuator": "lowerleg", "Foot Actuator": "foot", "Life Support": "lifesupport", "Sensors": "sensors", "Cockpit": "cockpit", "Fusion Engine": "engine", "Engine": "engine", "Gyro": "gyro" };

/** Collapse a weapon name to a comparable key: tech prefix, spacing and punctuation removed. */
const squash = s => s.toLowerCase().replace(/[^a-z0-9+]/g, "");
const RULES = [ // MegaMek spelling -> rulebook spelling
  [/^autocannon\/?(\d+)$/, "autocannon$1"], [/^ac\/?(\d+)$/, "autocannon$1"], [/^lightautocannon\/?(\d+)$/, "lightac$1"], [/^lac(\d+)$/, "lightac$1"], [/^lbxac(\d+)$|^lb(\d+)x$/, "lb$1$2xac"], [/^lb(\d+)xautocannon$/, "lb$1xac"], [/^ultraautocannon(\d+)$/, "ultraac$1"], [/^rotaryautocannon(\d+)$/, "rotaryac$1"],
  [/^snppc$|^snubnoseppc$/, "snubnoseppc"], [/^mg$/, "machinegun"], [/^lightmg$/, "lightmachinegun"], [/^heavymg$/, "heavymachinegun"], [/^magshotgr$|^magshot$/, "magshotgaussrifle"], [/^silverbulletgauss(rifle)?$/, "silverbulletgauss"], [/^improvedheavygaussrifle$/, "improvedheavygauss"],
  [/^apgaussrifle$|^antipersonnelgaussrifle$/, "apgaussrifle"], [/^hag(\d+)$|^hyperassaultgaussrifle\/?(\d+)$/, "hag$1$2"], [/^rl(\d+)$/, "rocketlauncher$1"], [/^narcbeacon$|^narc(missilebeacon)?$/, "narcmissilebeacon"], [/^improvednarc$|^inarc(missilebeacon)?$/, "inarcmissilebeacon"], [/^enhancedlrm(\d+)$|^nlrm(\d+)$/, "enhancedlrm$1$2"], [/^extendedlrm(\d+)$|^elrm(\d+)$/, "extendedlrm$1$2"],
  [/^tag$/, "targetacquisitiongeartag"], [/^lighttag$/, "taglight"], [/^antimissilesystem$|^ams$/, "antimissilesystem"], [/^laserantimissilesystem$|^laserams$/, "antimissilesystemlaser"], [/^bpod$|^antibattlearmorpod(bpod)?$/, "bpod"], [/^antipersonnelpod$|^apod$/, "apod"], [/^blazercannon$|^binarylasercannon$/, "binaryblazercannon"],
  [/^guardianecmsuite$|^guardianecm$/, "ecmsuiteguardian"], [/^angelecmsuite$|^angelecm$/, "ecmsuiteangel"], [/^beagleactiveprobe$/, "activeprobebeagle"], [/^bloodhoundactiveprobe$/, "activeprobebloodhound"], [/^lightactiveprobe$/, "activeprobelight"], [/^(small|medium|large)xpulselaser$/, "$1xpulselaser"], [/^(small|medium|large)(variablespeedpulselaser|vsplaser|vsp)$/, "$1vsplaser"], [/^(small|medium|large)chem(ical)?laser$/, "chemicallaser$1"],
  [/^erpulse(small|medium|large)laser$|^er(small|medium|large)pulselaser$/, "erpulse$1$2laser"], [/^improvedheavy(small|medium|large)laser$|^improved(small|medium|large)heavylaser$/, "improvedheavy$1$2laser"], [/^arrowiv(system|homing|cluster)?$/, "arrowiv"], [/^(light|heavy)?plasmarifle$/, "$1plasmarifle"], [/^(small|medium|large)reengineeredlaser$/, "$1reengineeredlaser"], [/^protomechac(\d)$/, "protomechac$1"], [/^thunderbolt(\d+)$/, "thunderbolt$1"]
];
export function weaponKey(raw) { let k = squash(raw); for (const [re, to] of RULES) if (re.test(k)) { k = k.replace(re, to); break; } return k; }
export function splitTech(name) { const m = /^(IS|CL|Clan )\s?(?=[A-Zi(])/.exec(name); return m ? { tech: m[1] === "IS" ? "IS" : "Clan", rest: name.slice(m[0].length) } : { tech: null, rest: name }; }
/** Build a lookup from the weapon library (array of item data). */
export function buildIndex(library) { const ix = new Map(); for (const w of library) ix.set(`${w.system.tech}|${weaponKey(w.name)}`, w); return ix; }

export function matchWeapon(ix, raw, base) {
  const { tech, rest } = splitTech(raw), k = weaponKey(rest), order = tech ? [tech] : base === "Clan" ? ["Clan", "IS"] : ["IS", "Clan"];
  for (const t of order) if (ix.has(`${t}|${k}`)) return ix.get(`${t}|${k}`);
  return ix.get(`IS|${k}`) ?? ix.get(`Clan|${k}`) ?? null;
}
/** Work out which weapon an ammo slot feeds, and any special munition. */
export function parseAmmo(raw, ix, base) {
  if (!/ammo|pods$/i.test(raw)) return null;
  let s = raw.replace(/\s*-\s*(full|half)\b/i, ""); const half = /half/i.test(raw); let munition = null;
  const { tech, rest } = splitTech(s);
  s = rest.replace(/\((Clan|IS)\)/ig, "").replace(/\b(Artemis|Narc)( V| IV)?-capable\b/ig, "").replace(/Ammo/ig, " ").trim();
  if (/cluster/i.test(s)) { munition = "Cluster"; s = s.replace(/cluster/i, ""); } else if (/^LB/i.test(s)) munition = "Slug";
  if (/^MML/i.test(s)) { munition = /SRM/i.test(s) ? "SRM" : "LRM"; s = s.replace(/\b(SRM|LRM)\b/i, ""); }
  if (/^ATM/i.test(s)) { munition = /\bHE\b/.test(s) ? "HE" : /\bER\b/.test(s) ? "ER" : "Standard"; s = s.replace(/\b(HE|ER)\b/, ""); }
  let special = null; for (const [re, n] of [[/inferno/i, "Inferno"], [/precision/i, "Precision"], [/armor-?piercing/i, "Armor-Piercing"], [/flak/i, "Flak"]]) if (re.test(s)) { special = n; s = s.replace(re, ""); }
  s = s.replace(/pods$/i, "Missile Beacon").replace(/^gauss\s*$/i, "Gauss Rifle").replace(/^(light|heavy)\s?gauss\s*$/i, "$1 Gauss Rifle").replace(/[-\s]+$/, "").trim();
  const w = matchWeapon(ix, (tech === "IS" ? "IS" : tech === "Clan" ? "CL" : "") + s.replace(/-/g, " ").replace(/^./, c => c.toUpperCase()), base);
  return { w, munition, special, half, label: s };
}

/**
 * Convert .mtf text. `library` is the weapon compendium as plain item data.
 * @returns {{ name:string, system:object, items:object[], warnings:string[] }}
 */
export function parseMTF(text, library) {
  const ix = buildIndex(library), warnings = [], lines = text.replace(/\r/g, "").split("\n"), head = {}, crit = {};
  let cur = null;
  for (const l of lines) {
    if (l.startsWith("#")) continue;
    const mLoc = /^([A-Z][A-Za-z ]+):\s*$/.exec(l);
    if (mLoc) { cur = LOC[mLoc[1]] ? (crit[LOC[mLoc[1]]] = [], LOC[mLoc[1]]) : /Leg$/.test(mLoc[1]) ? "bad" : null; if (cur === "bad") throw new Error("Only two-legged 'Mechs are supported"); continue; }
    if (cur && l.trim()) { crit[cur].push(l.trim()); continue; }
    if (!l.trim()) { cur = null; continue; }
    const i = l.indexOf(":"); if (i > 0) { const k = l.slice(0, i).trim().toLowerCase(); head[k] ??= l.slice(i + 1).trim(); }
  }
  if (!head.chassis || !head.mass) throw new Error("This does not look like an .mtf 'Mech file");
  if (/quad|tripod|lam/i.test(head.config || "")) throw new Error(`${head.config} 'Mechs are not supported; only standard bipeds`);
  const tons = Number(head.mass); if (tons > 100) throw new Error("Superheavy 'Mechs are not supported");
  const clan = /clan/i.test(head.techbase || ""), base = clan ? "Clan" : "IS", IS = structureFor(tons), num = k => parseInt(head[k]) || 0;
  const hs = /(\d+)\s*(.*)/.exec(head["heat sinks"] || "10 Single") || [0, 10, "Single"], jumpRaw = Object.values(crit).flat().some(s => /improved jump jet/i.test(s));
  const sys = {
    chassis: head.clanname ? `${head.chassis} (${head.clanname})` : head.chassis, model: head.model || "", tonnage: tons, techBase: head.techbase || "Inner Sphere", role: head.role || "", omni: /omni/i.test(head.config || ""), era: head.era || "", walk: num("walk mp"), jump: num("jump mp"),
    jumpType: jumpRaw ? "Improved" : "Standard", engine: { rating: parseInt(head.engine) || 0, type: (head.engine || "").replace(/^\d+\s*/, "").replace(/\s*engine.*$/i, "") || "Fusion" }, gyro: /heavy/i.test(head.gyro || "") ? "Heavy-Duty" : (head.gyro || "Standard").replace(/ gyro/i, ""),
    structureType: head.structure || "Standard", armorType: (head.armor || "Standard").replace(/\(.*\)/, ""), myomer: /triple/i.test(head.myomer || "") && !/industrial|proto/i.test(head.myomer) ? "TSM" : /super/i.test(head.myomer || "") ? "SCM" : "Standard",
    heat: { value: 0, sinks: Number(hs[1]), double: /double|laser/i.test(hs[2]), off: 0 }, loc: {}, crits: {}
  };
  if (/triple|super/i.test(Object.values(crit).flat().join("|"))) sys.myomer = /triple/i.test(Object.values(crit).flat().join("|")) ? "TSM" : "SCM";
  for (const l of LOCATIONS) { const a = num(`${l.toLowerCase()} armor`); sys.loc[l] = { armor: a, armorMax: a, rear: 0, rearMax: 0, is: IS[l], isMax: IS[l], case: 0, gone: false, breached: false }; }
  for (const [l, k] of [["LT", "rtl armor"], ["RT", "rtr armor"], ["CT", "rtc armor"]]) sys.loc[l].rear = sys.loc[l].rearMax = num(k);

  const items = []; let uidN = 0; const uid = p => `${p}${++uidN}`;
  const split = new Map();
  for (const loc of LOCATIONS) {
    const list = (crit[loc] || []).slice(0, SLOT_COUNT[loc]), out = [];
    for (let i = 0; i < list.length;) {
      const raw = list[i], rear = /\(R\)/.test(raw), clean = raw.replace(/\s*\((OMNIPOD|R|T|ARMORED)\)/g, "").replace(/\s*\(OMNIPOD\)/g, "").trim();
      const put = (n, slot) => { for (let j = 0; j < n; j++) out.push({ hit: false, hits: 0, uid: "", ...slot }); i += n; };
      const run = () => { let n = 1; while (i + n < list.length && list[i + n] === raw) n++; return n; };
      if (/^-empty-$/i.test(clean)) { put(1, { name: "Roll again", type: "empty" }); continue; }
      const fx = FIXED[clean] ?? (/ engine$/i.test(clean) ? "engine" : / gyro$/i.test(clean) ? "gyro" : / cockpit/i.test(clean) ? "cockpit" : null);
      if (fx) { put(1, { name: clean === "Fusion Engine" ? "Engine" : clean, type: fx }); continue; }
      if (/^(IS|Clan)?\s?(endo|composite|reinforced)/i.test(clean)) { put(1, { name: clean, type: "structure" }); continue; }
      if (/ferro|reactive|reflective|stealth|hardened|blue shield|impact-resistant|heat-dissipating|ballistic-reinforced|ablation/i.test(clean)) { put(1, { name: clean, type: "armor" }); continue; }
      if (/triple strength|TSM/i.test(clean)) { put(1, { name: clean, type: "tsm" }); continue; }
      if (/CASE/.test(clean)) { sys.loc[loc].case = /II/.test(clean) ? 2 : Math.max(1, sys.loc[loc].case); put(1, { name: /II/.test(clean) ? "CASE II" : "CASE", type: "case" }); continue; }
      if (/heat ?sink/i.test(clean)) { const size = /double|laser/i.test(clean) ? (/^CL|clan/i.test(clean) ? 2 : /compact/i.test(clean) ? 1 : 3) : 1; put(Math.min(size, run()), { name: size > 1 ? "Double Heat Sink" : "Heat Sink", type: "heatsink", uid: uid("hs") }); continue; }
      if (/jump jet/i.test(clean)) { put(Math.min(/improved/i.test(clean) ? 2 : 1, run()), { name: clean, type: "jumpjet", uid: uid("jj") }); continue; }
      const am = parseAmmo(clean, ix, base);
      if (am) {
        const id = uid("am"), w = am.w; if (!w) warnings.push(`Ammunition not recognised: ${clean}`);
        const mode = w?.system.modes?.find(m => m.label === am.munition), per = mode?.shots ?? w?.system.shotsPerTon ?? 0, factor = { "Armor-Piercing": 0.8, "Precision": 0.6 }[am.special] ?? 1, shots = Math.floor(per * (am.half ? 0.5 : 1) * factor);
        const name = `Ammo (${w?.name ?? am.label}${am.munition && w?.system.modes?.length ? ` ${am.munition}` : ""}${am.special ? ` ${am.special}` : ""})`;
        items.push({ name, type: "ammo", system: { uid: id, location: loc, ammoKey: w?.system.ammoKey || "", munition: w?.system.modes?.length ? am.munition || "" : "", special: am.special || "", shots, shotsMax: shots, damagePerShot: mode?.explosion ?? w?.system.explosionPerShot ?? 0, explosive: w?.system.ammoExplosive !== false } });
        put(1, { name, type: "ammo", uid: id }); continue;
      }
      const os = /\(?\bI?-?OS\)?$|\dOS$/.test(clean), w = matchWeapon(ix, clean.replace(/\s*\(?I?-?OS\)?$/, ""), base);
      if (w) {
        // A weapon split across two locations keeps one uid; otherwise consume its full run of slots.
        const want = w.system.slots || 1, have = Math.min(want, run()), pend = split.get(raw);
        if (pend && have === pend.left) { put(have, { name: w.name, type: "weapon", uid: pend.uid }); split.delete(raw); continue; }
        const id = uid("wp"); if (have < want) split.set(raw, { uid: id, left: want - have });
        items.push({ name: w.name + (rear ? " (R)" : ""), type: w.type, img: w.img, system: { ...structuredClone(w.system), uid: id, location: loc, rear, ...(os ? { oneShot: true, ammoKey: "" } : {}) } });
        put(have, { name: w.name + (rear ? " (R)" : ""), type: w.type === "mechWeapon" ? "weapon" : "equipment", uid: id }); continue;
      }
      const kind = /targeting ?computer/i.test(clean) ? "targetingcomputer" : /artemis ?v$/i.test(clean) ? "artemis5" : /artemis/i.test(clean) ? "artemis4" : /masc/i.test(clean) ? "masc" : /supercharger/i.test(clean) ? "supercharger" : /hatchet|sword|mace|claw|lance|shield|blade|talon/i.test(clean) ? "physical" : /c3/i.test(clean) ? "c3" : "other";
      const n = run(), id = uid("eq"), size = /^artemis/.test(kind) ? (kind === "artemis5" ? 2 : 1) : n;
      const nice = splitTech(clean).rest.replace(/([a-z])([A-Z])/g, "$1 $2");
      items.push({ name: nice, type: "mechEquipment", system: { uid: id, location: loc, kind, slots: Math.min(size, n), tech: base, description: "" } });
      put(Math.min(size, n), { name: nice, type: "equipment", uid: id });
      if (kind.startsWith("artemis")) { // Link to the last missile launcher placed in this location.
        const l = [...items].reverse().find(x => x.type === "mechWeapon" && x.system.location === loc && x.system.artemisReady && !x.system.artemis); if (l) l.system.artemis = kind === "artemis5" ? 5 : 4; else pendingArtemis(items, loc, kind);
      }
      if (["masc", "supercharger", "c3", "other"].includes(kind) || (kind === "physical" && !/^(hatchet|sword|mace)/i.test(nice))) warnings.push(`${nice}: carried on the sheet, effects not automated`);
    }
    while (out.length < SLOT_COUNT[loc]) out.push({ name: "Roll again", type: "empty", hit: false, hits: 0, uid: "" });
    sys.crits[loc] = out;
  }
  for (const l of LOCATIONS) { const p = items.find(x => x.pendingLoc === l); if (p) delete p.pendingLoc; }
  // Clan designs carry CASE wherever something can explode, without using slots.
  if (clan) for (const l of LOCATIONS) if (!sys.loc[l].case && sys.crits[l].some(s => { const it = items.find(x => x.system.uid === s.uid); return (s.type === "ammo" && it?.system.explosive) || it?.system.explosive === true; })) sys.loc[l].case = 1;
  if (/hardened|reactive|reflective|stealth|lamellor|reinforced|impact|dissipating|ablation/i.test(sys.armorType)) warnings.push(`${sys.armorType} armor is treated as standard armor`);
  if (/composite|reinforced/i.test(sys.structureType) && !/endo-composite/i.test(sys.structureType)) warnings.push(`${sys.structureType} structure is treated as standard structure`);
  if (/small|torso/i.test(head.cockpit || "")) warnings.push(`${head.cockpit}: special cockpit rules are not automated`);
  if (split.size) warnings.push(`Check split weapon: ${[...split.keys()].join(", ")}`);
  return { name: `${sys.chassis} ${sys.model}`.trim(), system: sys, items, warnings: [...new Set(warnings)] };
}
function pendingArtemis(items, loc, kind) { const l = items.find(x => x.type === "mechWeapon" && x.system.location === loc && x.system.artemisReady && !x.system.artemis); if (l) l.system.artemis = kind === "artemis5" ? 5 : 4; }
