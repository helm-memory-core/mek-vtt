/** Build compendium sources and compile them with Foundry's own CLI. Usage: node tools/build-packs.mjs <mekfiles dir> */
import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto";
import { library } from "./build-library.mjs"; import { parseBLK, platoons } from "../module/rules/blk.mjs"; import { parseMTF } from "../module/rules/mtf.mjs"; import * as C from "../module/rules/character.mjs"; import { weightClass } from "../module/rules/tables.mjs";
const root = path.resolve(import.meta.dirname, ".."), src = path.join(root, "src-data/packs"), A = "systems/mek-vtt/assets/", id = s => crypto.createHash("sha256").update(s).digest("base64").replace(/[^A-Za-z0-9]/g, "").slice(0, 16);
fs.rmSync(src, { recursive: true, force: true });
const stats = { coreVersion: "13.351", systemId: "mek-vtt", systemVersion: "1.3.0", createdTime: null, modifiedTime: null, lastModifiedBy: null };
function out(pack, coll, docs) { const dir = path.join(src, pack); fs.mkdirSync(dir, { recursive: true }); docs.forEach((d, i) => { const _id = d._id ?? id(`${pack}|${d.name}|${d.system?.tech ?? ""}|${d.type}`); const o = { _id, _key: `!${coll}!${_id}`, effects: [], flags: {}, ownership: { default: 0 }, folder: null, sort: i * 100, _stats: stats, ...d }; if (o.items) o.items = o.items.map((it, j) => { const k = id(`${_id}|${j}|${it.name}`); return { _id: k, _key: `!actors.items!${_id}.${k}`, effects: [], flags: {}, folder: null, sort: j * 100, ownership: { default: 0 }, _stats: stats, ...it }; }); fs.writeFileSync(path.join(dir, `${String(i).padStart(3, "0")}-${_id}.json`), JSON.stringify(o, null, 1)); }); return docs.length; }
const folder = (pack, type, name, i, color) => ({ _id: id(`${pack}|folder|${name}`), _key: `!folders!${id(`${pack}|folder|${name}`)}`, name, type, sorting: "a", sort: i * 100, color, folder: null, description: "", flags: {}, _stats: stats });
function folders(pack, type, names) { const dir = path.join(src, pack); fs.mkdirSync(dir, { recursive: true }); names.forEach((n, i) => { const f = folder(pack, type, n, i, null); fs.writeFileSync(path.join(dir, `f-${f._id}.json`), JSON.stringify(f, null, 1)); }); return n => id(`${pack}|folder|${n}`); }

const lib = library().map(w => ({ ...w, img: A + (w.type === "mechEquipment" ? "equipment" : ["energy", "ballistic", "missile", "pulse", "artillery"].includes(w.system.category) ? w.system.category : "special") + ".svg" }));
const group = w => `${w.system.tech === "IS" ? "Inner Sphere" : "Clan"} ${w.type === "mechEquipment" ? "equipment" : { special: "special", ballistic: "ballistic", energy: "energy", pulse: "pulse", missile: "missile", artillery: "artillery" }[w.system.category]}`;
const wf = folders("mech-weapons", "Item", [...new Set(lib.map(group))].sort()); console.log("weapons", out("mech-weapons", "items", lib.map(w => ({ ...w, folder: wf(group(w)) }))));

const skills = Object.entries(C.SKILLS).flatMap(([n, ch]) => (C.SUBSKILLS[n]?.length ? C.SUBSKILLS[n].map(x => `${n}/${x}`) : [n]).map(name => ({ name, type: "skill", img: A + "skill.svg", system: { characteristic: ch, level: 1, sp: 0, natural: false, description: "" } })));
const advs = Object.entries(C.ADVANTAGES).map(([name, c]) => ({ name, type: "advantage", img: A + "advantage.svg", system: { cost: c[0], detail: "", description: `<p>Cost ${c.join(", ")}. See MechWarrior 2nd Edition, pp. 21-22.</p>` } })); const sf = folders("skills", "Item", ["Skills", "Advantages"]); console.log("skills", out("skills", "items", [...skills.map(s => ({ ...s, folder: sf("Skills") })), ...advs.map(s => ({ ...s, folder: sf("Advantages") }))]));

// Personal weapons, MW 102-103; prices and ratings, MW 163. Columns: group|name|skill|damage|short|medium|long|ammo|price|rating
const PW = `Melee|Cudgel/Blackjack|Unarmed Combat|1d6+1||||0|1|A
Melee|Club|Unarmed Combat|1d6+2||||0|1|A
Melee|Dagger/Knife|Blade|1d6-1||||0|2|A
Melee|Sword|Blade|2d6+2||||0|10|A
Melee|Bayonet|Blade|1d6+3||||0|5|A
Melee|Vibroblade|Blade|2d6||||P2/10 min|100|A
Melee|Vibrodagger|Blade|2d6||||P1/10 min|25|B
Melee|Stunstick|Blade|1d6-2||||P2/10 min, plus special|200|B
Melee|Mini Stunstick|Blade|1d6-4||||P1/10 min, plus special|50|B
Melee|Neural Whip|Blade|1d6||||Pplus special|500|C
Flamers|Flamer|Small Arms|2d6|2|4|6|12|100|B
Flamers|Flamer Pistol|Small Arms|2d6|3|5|7|10|50|B
Grenades|Microgrenade|Throwing Weapons|2d6|1|3|6|1|1|A
Grenades|Minigrenade|Throwing Weapons|3d6|1|3|6|1|10|A
Grenades|Maxigrenade|Throwing Weapons|5d6|1|3|6|1|20|A
Miscellaneous|Tranq Gun|Small Arms|special|2|4|6|10||
Miscellaneous|Dart Gun|Small Arms|special|2|4|6|2|40|B
Miscellaneous|Sonic Stunner|Small Arms|special|2|5|8|P4 per shot||
Needlers|Needler Pistol|Small Arms|1d6+2|3|||10|50|A
Needlers|Needler Rifle|Small Arms|2d6+2|6|7|8|20|75|A
Needlers|Hold-Out Needler|Small Arms|1d6|1|||5|20|A
Bows|Shortbow|Archery|1d6+1|2|5|8|1|10|A
Bows|Longbow|Archery|1d6+3|3|6|12|1|20|A
Bows|Light Crossbow|Archery|2d6|2|5|10|1|10|A
Bows|Heavy Crossbow|Archery|2d6+3|3|7|13|1|20|A
Pistols|Pistol|Small Arms|2d6+3|2|4|8|6|40|A
Pistols|Auto-Pistol|Small Arms|2d6|2|4|8|10|50|A
Pistols|Sternsnacht|Small Arms|4d6+2|2|4|12|3|200|A
Pistols|Mydron|Small Arms|1d6+3|2|4|12|20|100|A
Pistols|Hold-Out Pistol|Small Arms|1d6+3|2|||5|20|A
Rifles|Rifle|Small Arms|3d6|6|15|30|10|80|A
Rifles|Federated Long Rifle|Small Arms|2d6+2|8|18|33|10|120|A
Rifles|Zeus Heavy Rifle|Small Arms|6d6|7|18|28|5|200|A
Submachine guns|SMG|Small Arms|3d6|3|7|10|50|80|A
Submachine guns|Rorynex SMG|Small Arms|3d6+3|3|6|9|100|80|A
Submachine guns|Imperator SMG|Small Arms|2d6|4|8|11|50|100|A
Gyrojets|Gyrojet Rifle|Small Arms|3d6+6|12|36|72|10||
Gyrojets|Heavy Gyrojet|Small Arms|6d6+6|12|36|72|5||
Gyrojets|Gyroslug Rifle|Small Arms|3d6+3|9|35|42|50||
Gyrojets|Gyroslug Carbine|Small Arms|2d6+5|6|15|30|20||
Gyrojets|Gyrojet Pistol|Small Arms|3d6+3|1|2||2||
Lasers|Laser Pistol|Small Arms|4d6|3|6|12|P2 per shot|750|B
Lasers|Hold-Out Laser Pistol|Small Arms|2d6|2|4|6|P3 per shot|100|B
Lasers|Nakjama Laser Pistol|Small Arms|3d6|4|9|14|P1 per shot|750|B
Lasers|Sunbeam Laser Pistol|Small Arms|5d6|3|6|11|P4 per shot|750|B
Lasers|Laser Rifle|Small Arms|4d6+2|9|21|30|P5 per shot|1250|B
Lasers|Intek Laser Rifle|Small Arms|2d6+2|12|30|51|P2 per shot|1250|B
Lasers|Blazer|Small Arms|(4d6+2)*2|9|21|30|P10 per shot|2190|C
Lasers|Pulse Laser Pistol|Small Arms|3d6|2|4|8|P2 per shot|1000|C
Lasers|Pulse Laser Rifle|Small Arms|3d6+2|6|14|28|P4 per shot|2000|C
Shotguns|Shotgun|Small Arms|3d6+2|3|4|5|2|30|A
Shotguns|Pump Shotgun|Small Arms|3d6+2|3|5|8|6|40|A
Support|SRM Launcher|Support Weapons|5d6+6|10|36|54|2|1500|B
Support|Heavy SRM Launcher|Support Weapons|10d6+6|15|40|48|1|3000|B
Support|Portable Rocket Launcher|Support Weapons|4d6+6|6|16|36|1|2075|A
Support|Light Recoilless Rifle|Support Weapons|3d6|12|25|35|5|300|A
Support|Portable Machine Gun|Support Weapons|4d6+3|10|20|42|15|1000|A
Support|Automatic Grenade Launcher|Support Weapons|2d6|6|15|25|10|465|A
Support|Grenade Launcher|Support Weapons|3d6|2|6|12|5|100|A
Support|LAW|Support Weapons|4d6+6|6|18|40|1|350|A
Support|V-LAW|Support Weapons|2d6+3|4|12|25|1|75|A`.split("\n").map(l => { const [g, name, skill, damage, s, m, l2, ammo, price, av] = l.split("|"), n = x => x ? Number(x) : null, melee = g === "Melee", a = /^\d+$/.test(ammo) ? Number(ammo) : 0; return { g, name, type: "personalWeapon", img: A + (melee ? "blade" : "sidearm") + ".svg", system: { skill, melee, damage, bruise: g === "Melee" && skill === "Unarmed Combat", short: n(s), medium: n(m), long: n(l2), ammo: { value: a, max: a }, power: ammo.startsWith("P") ? ammo.slice(1) : "", area: ["Grenades", "Support"].includes(g), price: Number(price) || 0, availability: av || "", quantity: 1, description: "" } }; });
const pf = folders("personal-weapons", "Item", [...new Set(PW.map(p => p.g))]); console.log("personal", out("personal-weapons", "items", PW.map(({ g, ...p }) => ({ ...p, folder: pf(g) }))));

// Stock 'Mechs from MegaMek Data (CC BY-NC-SA 4.0): everything on the Random 'Mech Assignment Table that has a two-legged classic variant, plus Clan opponents.
const WANT = ["3039u/Locust LCT-1V", "3039u/Wasp WSP-1A", "3039u/Stinger STG-3R", "3039u/Commando COM-2D", "3039u/Javelin JVN-10N", "3039u/Spider SDR-5V", "3039u/UrbanMech UM-R60", "3039u/Valkyrie VLK-QA", "3039u/Firestarter FS9-H", "3039u/Jenner JR7-D", "3039u/Ostscout OTT-7J", "3039u/Panther PNT-9R", "3039u/Hermes HER-1A", "3039u/Hornet HNT-151", "3039u/Raven RVN-1X", "3039u/Wolfhound WLF-1", "3050U/Raven RVN-3L",
  "3039u/Assassin ASN-21", "3039u/Cicada CDA-2A", "3039u/Clint CLNT-2-3T", "3039u/Hermes II HER-2S", "3039u/Vulcan VL-2T", "3039u/Whitworth WTH-1", "3039u/Blackjack BJ-1", "3039u/Hatchetman HCT-3F", "3039u/Phoenix Hawk PXH-1", "3039u/Vindicator VND-1R", "3039u/Centurion CN9-A", "3039u/Enforcer ENF-4R", "3039u/Hunchback HBK-4G", "3039u/Trebuchet TBT-5N", "3039u/Dervish DV-6M", "3039u/Griffin GRF-1N", "3039u/Shadow Hawk SHD-2H", "3039u/Wolverine WVR-6R",
  "3039u/Dragon DRG-1N", "3039u/Ostroc OSR-2C", "3039u/Ostsol OTL-4D", "3039u/Quickdraw QKD-4G", "3039u/Rifleman RFL-3N", "3039u/Catapult CPLT-C1", "3039u/Crusader CRD-3R", "3039u/JagerMech JM6-S", "3039u/Thunderbolt TDR-5S", "3039u/Archer ARC-2R", "3039u/Grasshopper GHR-5H", "3039u/Warhammer WHM-6R", "3039u/Marauder MAD-3R", "3039u/Orion ON1-K", "3039u/Cataphract CTF-1X", "3050U/Axman AXM-1N", "3050U/Caesar CES-3R",
  "3039u/Awesome AWS-8Q", "3039u/Charger CGR-1A1", "3039u/Victor VTR-9B", "3039u/Zeus ZEU-6S", "3039u/BattleMaster BLR-1G", "3039u/Stalker STK-3F", "3039u/Cyclops CP-10-Z", "3039u/Banshee BNC-3E", "3039u/Atlas AS7-D", "3050U/Hatamoto-Chi HTM-27T", "3050U/Mauler MAL-1R",
  "3055U/Rakshasa MDG-1A", "3067/Uziel UZL-2S", "3067/Mad Cat Mk II"];
const dir = process.argv[2]; if (dir) {
  const all = new Map(); for (const d of fs.readdirSync(dir)) if (fs.statSync(path.join(dir, d)).isDirectory()) for (const f of fs.readdirSync(path.join(dir, d))) if (f.endsWith(".mtf")) all.set(`${d}/${f.slice(0, -4)}`, path.join(dir, d, f));
  for (const c of ["Uller (Kit Fox) Prime", "Ryoken (Stormcrow) Prime", "Vulture (Mad Dog) Prime", "Mad Cat (Timber Wolf) Prime", "Daishi (Dire Wolf) Prime", "Black Hawk (Nova) Prime", "Loki (Hellbringer) Prime", "Thor (Summoner) Prime"]) WANT.push(`3050U/${c}`);
  const miss = [], docs = []; for (const w of WANT) { const p = all.get(w); if (!p) { miss.push(w); continue; } const r = parseMTF(fs.readFileSync(p, "utf8"), lib), cls = weightClass(r.system.tonnage), img = `${A}mech-${cls.toLowerCase()}.svg`; if (r.warnings.length) console.log(r.name, r.warnings); docs.push({ cls, name: r.name, type: "mech", img, system: r.system, items: r.items.map(i => ({ ...i, img: i.img || A + (i.type === "ammo" ? "ammo" : "equipment") + ".svg" })), prototypeToken: { name: r.name, texture: { src: img }, displayName: 30, displayBars: 30, bar1: { attribute: "armorBar" }, bar2: { attribute: "structureBar" }, disposition: -1, actorLink: false, sight: { enabled: false } } }); }
  const mf = folders("mechs", "Actor", ["Light", "Medium", "Heavy", "Assault"]); docs.sort((a, b) => a.system.tonnage - b.system.tonnage || a.name.localeCompare(b.name)); console.log("mechs", out("mechs", "actors", docs.map(({ cls, ...d }) => ({ ...d, folder: mf(cls) }))), "missing:", miss);
  // Total Warfare units. Only designs whose every part the importer recognises go in.
  const base = path.resolve(dir, ".."), art = (t, x) => A + (t === "vehicle" ? `vehicle-${{ hydrofoil: "naval", submarine: "naval" }[x.motive] ?? x.motive}` : t === "infantry" ? (x.type === "battlearmor" ? "battle-armor" : "infantry") : t === "aero" ? (x.type === "conventional" ? "fighter-conventional" : "fighter-aerospace") : "protomech") + ".svg";
  const doc = (r, f) => { const img = art(r.type, r.system); return { f, name: r.name, type: r.type, img, system: r.system, items: r.items.map(i => ({ ...i, img: i.img || A + (i.type === "ammo" ? "ammo" : "equipment") + ".svg" })), prototypeToken: { name: r.name, texture: { src: img }, displayName: 30, displayBars: 30, bar1: { attribute: "armorBar" }, bar2: { attribute: "structureBar" }, disposition: -1, actorLink: false, sight: { enabled: false } } }; };
  const read = (sub, books, f) => { const seen = new Set(), l = []; let skip = 0; for (const b of books) { const d = path.join(base, sub, b); if (!fs.existsSync(d)) { console.log("no folder", d); continue; } for (const n of fs.readdirSync(d, { recursive: true }).filter(x => x.endsWith(".blk")).sort()) { let r; try { r = parseBLK(fs.readFileSync(path.join(d, n), "utf8"), lib); } catch { skip++; continue; } if (r.warnings.length || seen.has(r.name)) { skip++; continue; } seen.add(r.name); l.push(doc(r, f(r))); } } console.log(sub, l.length, "kept,", skip, "left out"); return l; };
  const put = (pack, docs, order) => { const fs2 = folders(pack, "Actor", order ?? [...new Set(docs.map(d => d.f))].sort()); docs.sort((a, b) => a.name.localeCompare(b.name)); console.log(pack, out(pack, "actors", docs.map(({ f, ...d }) => ({ ...d, folder: fs2(f) })))); };
  const VM = { tracked: "Tracked", wheeled: "Wheeled", hover: "Hover", vtol: "VTOL", wige: "WiGE", naval: "Naval", hydrofoil: "Naval", submarine: "Naval" };
  put("vehicles", read("vehicles", ["3039u", "3050U", "3058Uu", "3060u", "3067"], r => VM[r.system.motive]));
  put("infantry", [...platoons().map(p => doc(p, p.group)), ...read("battlearmor", ["3058Uu", "3075"], r => `Battle armor, ${r.system.techBase}`)]);
  put("protomechs", read("protomeks", ["3060", "3075"], () => "ProtoMechs"));
  put("aerospace", [...read("fighters", ["TRO3039u", "TRO3050U", "TRO3055U", "TRO3067"], r => `Aerospace, ${r.system.techBase}`), ...read("convfighter", ["3039u"], () => "Conventional")]);
}
const { compilePack, extractPack } = await import(process.env.FVTT_CLI ?? "@foundryvtt/foundryvtt-cli");
for (const p of fs.readdirSync(src)) { const dest = path.join(root, "packs", p); fs.rmSync(dest, { recursive: true, force: true }); await compilePack(path.join(src, p), dest, { log: false }); const chk = `/tmp/chk-${p}`; fs.rmSync(chk, { recursive: true, force: true }); await extractPack(dest, chk, { log: false }); console.log("compiled", p, fs.readdirSync(chk).length, "of", fs.readdirSync(path.join(src, p)).length); }
