/** MechWarrior 2nd Edition: attributes, skills, character construction and advancement (MW 10-23, 50-59). */
export const ATTRIBUTES = { bld: "Build", ref: "Reflexes", itn: "Intuition", lrn: "Learn", cha: "Charisma" };
export const CHARACTERISTICS = { athletic: ["bld", "ref"], physical: ["ref", "itn"], mental: ["itn", "lrn"], social: ["itn", "cha"] };
const A = "athletic", P = "physical", M = "mental", S = "social";
/** Master Skill List, MW 22. A trailing * marks skills taken as subskills. */
export const SKILLS = {
  "Acrobatics": A, "Administration": M, "Alternate Identity": M, "Appraisal": M, "Archery": A, "Blade": A, "Bureaucracy": S, "Career Skills": M, "Climbing": A, "Communications": M,
  "Computer": M, "Cryptography": M, "Demolitions": M, "Disguise": M, "Drive": P, "Engineering": M, "Escape Artist": P, "Forgery": M, "Gambling": M, "Gunnery": P, "Impersonation": S,
  "Interrogation": S, "Jump Pack": A, "Leadership": S, "Medtech": M, "Navigation": M, "Negotiation": S, "Perception": M, "Piloting": P, "Protocol": S, "Quickdraw": P, "Running": A,
  "Scrounge": S, "Security Systems": M, "Seduction": S, "Small Arms": P, "Special Interests": M, "Stealth": P, "Strategy": M, "Streetwise": S, "Support Weapons": P, "Survival": M,
  "Swimming": A, "Tactics": M, "Technician": M, "Throwing Weapons": P, "Tinker": M, "Tracking": M, "Training": S, "Unarmed Combat": A
};
export const SUBSKILLS = {
  "Gunnery": ["'Mech", "Aerospace", "Artillery", "Battle Armor", "Vehicular", "Spacecraft"], "Piloting": ["'Mech", "Aerospace", "Battle Armor", "VTOL"],
  "Technician": ["'Mech", "Aerospace", "Battlesuit", "Electronics", "Mechanic"], "Communications": ["Conventional", "Hyperpulse"], "Career Skills": [], "Special Interests": ["Military History"]
};
export const COMBAT_SKILLS = ["Archery", "Blade", "Gunnery", "Small Arms", "Support Weapons", "Throwing Weapons", "Unarmed Combat"];
export const baseSkill = name => name.split("/")[0];
export const characteristicOf = name => SKILLS[baseSkill(name)] ?? "mental";
export const isCombatSkill = name => COMBAT_SKILLS.includes(baseSkill(name));

export function characteristics(attr) { return Object.fromEntries(Object.entries(CHARACTERISTICS).map(([k, [a, b]]) => [k, 18 - (attr[a] + attr[b])])); }
export const attributeSave = v => 18 - 2 * v;
export const skillTarget = (attr, name, level) => characteristics(attr)[characteristicOf(name)] - level;
export const skillCost = level => level * (level + 1) / 2;

/**
 * Roll a skill or saving roll.
 * kind: "skill" 2D6 | "best" 3D6 keep the two highest (saves, Natural Aptitude, Toughness) | "untrained" 3D6 keep the two lowest.
 */
export function rollCheck(dice, tn, kind = "skill") {
  const d = kind === "skill" ? [dice.d6(), dice.d6()] : [dice.d6(), dice.d6(), dice.d6()], sorted = [...d].sort((a, b) => a - b);
  const kept = kind === "skill" ? d : kind === "best" ? sorted.slice(1) : sorted.slice(0, 2), total = kept[0] + kept[1];
  let auto = null;
  if (kind === "skill") auto = total === 12 ? "success" : total === 2 ? "failure" : null;
  else if (kind === "best") auto = total === 12 ? "success" : d.every(x => x === 1) ? "failure" : null;
  else auto = d.every(x => x === 6) ? "success" : d.filter(x => x === 1).length >= 2 ? "failure" : null;
  const success = auto ? auto === "success" : total >= tn;
  return { dice: d, kept, total, tn, kind, auto, success, margin: Math.abs(total - tn), skillPoint: kind === "skill" && (total === 2 || total === 12) };
}

/* ---------------- Character construction ---------------- */
export const PRIORITY = {
  race: ["Human", "Human", "Clan MechWarrior", "Clan Pilot", "Elemental"], attributes: [18, 21, 24, 27, 30], skills: [8, 12, 16, 20, 24],
  advantages: [0, 1, 2, 3, 4], battlemech: ["Dispossessed", "Light", "Medium", "Heavy", "Assault"]
};
export const RACES = {
  "Human": { mods: {}, max: { bld: 6, ref: 6, itn: 6, lrn: 6, cha: 6 }, clan: false },
  "Clan MechWarrior": { mods: { ref: 1, itn: 1 }, max: { bld: 6, ref: 7, itn: 7, lrn: 6, cha: 6 }, clan: true },
  "Clan Pilot": { mods: { bld: -1, ref: 2, itn: 1 }, max: { bld: 5, ref: 8, itn: 7, lrn: 6, cha: 6 }, clan: true },
  "Elemental": { mods: { bld: 2, ref: 1, cha: -1 }, max: { bld: 8, ref: 7, itn: 6, lrn: 6, cha: 5 }, clan: true, grants: ["Toughness"] }
};
export const ADVANTAGES = {
  "Ambidextrous": [1], "Exceptional Attribute": [2], "Extra Edge": [1, 2, 3], "Land Grant": [1], "Natural Aptitude": [2, 3], "Sixth Sense": [2], "Title": [1, 2, 3], "Heir to a Title": [1, 2],
  "Toughness": [2], "Wealth": [1, 2, 3], "Well-Equipped": [1, 2, 3]
};
export const CLAN_PACKAGES = {
  "Primary Clan Warrior": { cost: 20, race: "Clan MechWarrior", skills: { "Gunnery/'Mech": 4, "Interrogation": 1, "Leadership": 1, "Medtech": 1, "Piloting/'Mech": 3, "Small Arms": 2, "Survival": 1, "Tactics": 2, "Technician/'Mech": 2, "Unarmed Combat": 1 } },
  "Secondary Clan Warrior": { cost: 12, race: "Clan MechWarrior", skills: { "Gunnery/'Mech": 3, "Leadership": 1, "Medtech": 1, "Piloting/'Mech": 2, "Small Arms": 2, "Survival": 1, "Tactics": 1, "Technician/'Mech": 1, "Unarmed Combat": 1 } },
  "Clan Pilot": { cost: 16, race: "Clan Pilot", skills: { "Gunnery/Aerospace": 4, "Medtech": 1, "Piloting/Aerospace": 3, "Small Arms": 1, "Tactics": 2, "Technician/Aerospace": 2 } },
  "Elemental": { cost: 16, race: "Elemental", skills: { "Blade": 1, "Gunnery/Battle Armor": 3, "Interrogation": 1, "Medtech": 1, "Piloting/Battle Armor": 3, "Small Arms": 2, "Survival": 1, "Tactics": 1, "Technician/Battlesuit": 1, "Unarmed Combat": 2 } }
};
/** `levels` lists the level of each skill in the package; `lists` is how many MOS/fields may be combined. */
export const SPHERE_PACKAGES = {
  "Basic Academy": { cost: 9, levels: [2, 2, 2, 1, 1, 1], lists: 1 }, "Advanced Academy": { cost: 15, levels: [3, 3, 2, 2, 1, 1], lists: 1 },
  "Basic University": { cost: 12, levels: [2, 2, 2, 2, 1, 1, 1, 1], lists: 2 }, "Advanced University": { cost: 18, levels: [3, 3, 2, 2, 2, 1, 1, 1], lists: 2 }
};
export const TRAINING = {
  "Basic Training": { required: ["Medtech", "Small Arms"], electives: ["Bureaucracy", "Blade", "Leadership", "Support Weapons", "Survival", "Unarmed Combat"] },
  "Aerospace Pilot MOS": { required: ["Gunnery/Aerospace", "Piloting/Aerospace"], electives: ["Technician/Aerospace"] },
  "BattleMech Pilot MOS": { required: ["Gunnery/'Mech", "Piloting/'Mech"], electives: ["Technician/'Mech"] },
  "Cavalry MOS": { oneOf: [["Drive", "Piloting/VTOL"]], required: ["Gunnery/Vehicular"], electives: ["Gunnery/Artillery", "Technician/Mechanic", "Jump Pack"] },
  "Infantry MOS": { required: ["Unarmed Combat", "Support Weapons"], electives: ["Drive", "Gunnery/Artillery"] },
  "Specialist (Recon) MOS": { choose: 2, required: ["Demolitions", "Perception", "Security Systems", "Stealth", "Tracking"], electives: ["Disguise", "Escape Artist", "Interrogation"] },
  "Specialist (Tech) MOS": { choose: 2, required: ["Communications", "Computer", "Engineering", "Security Systems", "Technician/'Mech", "Technician/Aerospace", "Technician/Electronics", "Technician/Mechanic"], electives: ["Cryptography", "Scrounge", "Tinker"] },
  "Leadership Training": { field: true, required: ["Bureaucracy", "Leadership"], electives: ["Protocol", "Strategy", "Tactics", "Training"] },
  "Military Science": { field: true, required: ["Strategy", "Tactics"], electives: ["Special Interests/Military History"] }
};
export function trainingPool(lists) { const s = new Set(); for (const l of ["Basic Training", ...lists]) { const t = TRAINING[l]; if (!t) continue; for (const x of [...t.required, ...(t.oneOf ?? []).flat(), ...t.electives]) s.add(x); } return [...s].sort(); }

export function newDraft() {
  return { name: "", concept: "", flexible: false, priority: { race: 0, attributes: 2, skills: 4, advantages: 1, battlemech: 3 }, points: { bld: 4, ref: 5, itn: 8, lrn: 4, cha: 3 }, advantages: [], package: null, skills: {}, unit: "" };
}
export function draftAttributes(d) {
  const race = RACES[PRIORITY.race[d.priority.race]], out = {};
  for (const a of Object.keys(ATTRIBUTES)) out[a] = (a === "itn" ? Math.floor((d.points[a] || 0) / 2) : (d.points[a] || 0)) + (race.mods[a] || 0);
  return out;
}
export function packageSkills(d) {
  const p = d.package; if (!p?.type) return {};
  if (CLAN_PACKAGES[p.type]) return { ...CLAN_PACKAGES[p.type].skills };
  const def = SPHERE_PACKAGES[p.type], out = {}; if (!def) return {};
  def.levels.forEach((lv, i) => { const s = p.choices?.[i]; if (s) out[s] = Math.max(out[s] || 0, lv); });
  return out;
}
/** Total skill levels: package levels, raised by individually bought levels in `d.skills` (final level per skill). */
export function draftSkills(d) { const base = packageSkills(d), out = { ...base }; for (const [k, v] of Object.entries(d.skills)) if (v > (out[k] || 0)) out[k] = v; return out; }
export function skillPointsSpent(d) {
  const base = packageSkills(d); let n = 0;
  if (d.package?.type) n += (CLAN_PACKAGES[d.package.type] ?? SPHERE_PACKAGES[d.package.type])?.cost ?? 0;
  for (const [k, v] of Object.entries(d.skills)) n += Math.max(0, skillCost(v) - skillCost(base[k] || 0));
  return n;
}
/** Check a draft against every construction rule. Returns { errors, budget, attr, chars, skills, funds }. */
export function validateDraft(d) {
  const errors = [], raceName = PRIORITY.race[d.priority.race], race = RACES[raceName], pr = Object.values(d.priority);
  if (d.flexible) { const t = pr.reduce((a, b) => a + b, 0); if (t > 10) errors.push(`Flexible priorities total ${t}; the limit is 10`); }
  else if (new Set(pr).size !== 5) errors.push("Each priority from 0 to 4 must be used exactly once");
  const attr = draftAttributes(d), spent = Object.values(d.points).reduce((a, b) => a + (b || 0), 0), pool = PRIORITY.attributes[d.priority.attributes];
  if (spent > pool) errors.push(`Attribute points: ${spent} spent of ${pool}`);
  const exc = d.advantages.find(a => a.name === "Exceptional Attribute");
  for (const [a, n] of Object.entries(ATTRIBUTES)) {
    const max = race.max[a] + (exc?.detail === a ? 1 : 0);
    if (attr[a] > max) errors.push(`${n} ${attr[a]} is over the ${raceName} maximum of ${max}`);
    if (attr[a] < 1) errors.push(`${n} must be at least 1`);
  }
  const adv = d.advantages.reduce((n, a) => n + a.cost, 0), advPool = PRIORITY.advantages[d.priority.advantages];
  if (adv > advPool) errors.push(`Advantage points: ${adv} spent of ${advPool}`);
  if (exc && race.clan) errors.push("Clan characters cannot take Exceptional Attribute");
  if (exc && !exc.detail) errors.push("Choose which attribute is exceptional");
  for (const a of d.advantages) if (a.name === "Natural Aptitude") { if (!a.detail) errors.push("Choose a skill for Natural Aptitude"); else if (a.cost !== (isCombatSkill(a.detail) ? 3 : 2)) errors.push(`Natural Aptitude (${a.detail}) costs ${isCombatSkill(a.detail) ? 3 : 2} points`); }
  if (d.advantages.some(a => a.name === "Title") && d.advantages.some(a => a.name === "Heir to a Title")) errors.push("Take a Title or be heir to one, not both");
  if (d.advantages.some(a => a.name === "Land Grant") && !d.advantages.some(a => /Title/.test(a.name))) errors.push("A Land Grant needs a Title");
  const skills = draftSkills(d), sp = skillPointsSpent(d), spPool = PRIORITY.skills[d.priority.skills];
  if (sp > spPool) errors.push(`Skill points: ${sp} spent of ${spPool}`);
  for (const [k, v] of Object.entries(skills)) if (v > attr.lrn) errors.push(`${k} ${v} is above Learn ${attr.lrn}`);
  if (skills["Gunnery/'Mech"] || skills["Piloting/'Mech"]) { const min = d.package?.type === "Primary Clan Warrior" ? 5 : 4; for (const a of ["ref", "itn"]) if (attr[a] < min) errors.push(`MechWarriors need ${ATTRIBUTES[a]} ${min} or better`); }
  const p = d.package;
  if (p?.type && CLAN_PACKAGES[p.type]) { if (CLAN_PACKAGES[p.type].race !== raceName) errors.push(`${p.type} package is for ${CLAN_PACKAGES[p.type].race} characters`); }
  else if (p?.type && SPHERE_PACKAGES[p.type]) {
    const def = SPHERE_PACKAGES[p.type], lists = (p.lists || []).filter(Boolean), ch = (p.choices || []).slice(0, def.levels.length).filter(Boolean);
    if (race.clan) errors.push("Inner Sphere packages are not open to Clan characters");
    if (!lists.length) errors.push("Choose a Military Occupational Specialty");
    if (lists.length > def.lists) errors.push(`${p.type} allows ${def.lists} specialty list${def.lists > 1 ? "s" : ""}`);
    if (def.lists === 1 && lists.some(l => TRAINING[l]?.field)) errors.push("Fields of Study are for university packages");
    if (new Set(lists).size !== lists.length) errors.push("Choose two different specialties");
    if (ch.length < def.levels.length) errors.push(`${p.type}: choose ${def.levels.length} skills (${ch.length} chosen)`);
    if (new Set(ch).size !== ch.length) errors.push("A package skill was chosen twice");
    const allowed = new Set(trainingPool(lists)); for (const c of ch) if (!allowed.has(c)) errors.push(`${c} is not on the chosen training lists`);
    for (const l of ["Basic Training", ...lists]) {
      const t = TRAINING[l]; if (!t) continue;
      if (t.choose) { const n = t.required.filter(x => ch.includes(x)).length; if (n < t.choose) errors.push(`${l}: take at least ${t.choose} of its required skills`); }
      else for (const r of t.required) if (!ch.includes(r)) errors.push(`${l} requires ${r}`);
      for (const g of t.oneOf ?? []) if (!g.some(x => ch.includes(x))) errors.push(`${l} requires ${g.join(" or ")}`);
    }
  }
  const wealth = d.advantages.find(a => a.name === "Wealth")?.cost ?? 0, well = d.advantages.find(a => a.name === "Well-Equipped")?.cost ?? 0;
  return {
    errors, attr, chars: characteristics(attr), skills, race: raceName, mech: PRIORITY.battlemech[d.priority.battlemech],
    budget: { attributes: [spent, pool], advantages: [adv, advPool], skills: [sp, spPool], priority: [pr.reduce((a, b) => a + b, 0), 10] },
    edge: 1 + (d.advantages.find(a => a.name === "Extra Edge")?.cost ?? 0),
    funds: { assets: [500, 5000, 50000, 500000][wealth], equipment: [200, 1000, 5000, 25000][well], availability: ["A", "A/B", "A/B/C", "A/B/C/D"][well] }
  };
}

/* ---------------- Condition and combat ---------------- */
/** Condition Monitor: three rows of 2 x BLD boxes (MW 57). */
export function condition(bld, lethal, bruise) {
  const row = 2 * bld, total = 3 * row, filled = Math.min(total, lethal + bruise);
  const line = Math.min(2, Math.floor(filled / row));
  return { row, total, filled, dead: lethal >= total, out: filled >= total, name: ["Good", "Fair", "Poor"][line], save: [3, 5, 7][line], woundFactor: lethal ? Math.min(3, Math.ceil(lethal / row)) : 0 };
}
/** Apply damage. Lethal overwrites bruises; bruises past a full monitor turn into lethal (MW 57). */
export function applyWound(bld, state, amount, bruiseOnly) {
  let { lethal, bruise } = state; const total = 6 * bld;
  if (bruiseOnly) { const free = total - lethal - bruise, b = Math.min(free, amount); bruise += b; const over = Math.min(amount - b, bruise); bruise -= over; lethal += over; }
  else { const end = lethal + bruise; lethal = Math.min(total, lethal + amount); bruise = Math.max(0, end - lethal); }
  return { lethal, bruise };
}
const LA = "leftArm", RA = "rightArm", LL = "leftLeg", RL = "rightLeg", H = "head", T = "torso";
/** Damage Location Table, MW 56: [first die][second die]; doubles are critical hits. */
export const BODY = [[LA, LA, LA, LA, RL, RL], [RL, RL, RL, H, H, H], [H, LA, T, T, T, T], [T, T, T, T, T, T], [T, T, RA, RA, RA, RA], [RA, LL, LL, LL, LL, LL]];
export const BODY_NAMES = { head: "Head", torso: "Torso", leftArm: "Left Arm", rightArm: "Right Arm", leftLeg: "Left Leg", rightLeg: "Right Leg" };
export function bodyLocation(dice) { const a = dice.d6(), b = dice.d6(); return { dice: [a, b], loc: BODY[a - 1][b - 1], critical: a === b }; }
export const RANGED_MODS = [["Target stationary", -1], ["Target running", 1], ["Target sprinting", 2], ["Target evading", 3], ["Target in partial cover", 1], ["Target in full cover (arm/head only)", 3], ["Target prone", 1], ["Walked", 1], ["Ran", 2], ["Sprinted", 3], ["Off hand", 2], ["Drew weapon this round", 2], ["Aimed: head", 6], ["Aimed: arm or leg", 4], ["Aimed: torso", 2], ["Burst (SMG)", -2], ["Careful aim, 1 round", -1], ["Careful aim, 2 rounds", -2], ["Careful aim, 3+ rounds", -3], ["Night", 2], ["Total darkness", 4]];
export const MELEE_MODS = [["Target stationary", -1], ["Target made a ranged attack", 1], ["Target on higher ground", 2], ["Target ran", 1], ["Target sprinted", 2], ["Target evading", 3], ["Target all-out attacking", -2], ["Target partly concealed", 1], ["Walked", 1], ["Ran (tackle only)", 2], ["Sprinted (tackle only)", 3], ["All-out attack", -2], ["On higher ground", -2], ["Off hand", 2], ["Drew weapon this round", 2], ["Aimed: head", 4], ["Aimed: arm or leg", 3], ["Aimed: torso", 2], ["Night", 1], ["Total darkness", 2]];
export const personalMove = (attr, running = 0) => ({ walk: attr.bld, run: attr.bld + attr.ref + running, sprint: 2 * attr.bld + attr.ref + running, evade: attr.ref });

/* ---------------- Advancement ---------------- */
export const raiseSkillCost = newLevel => ({ sp: 10, ap: newLevel, spOnly: 10 + 10 * newLevel, apOnly: 2 * newLevel });
export const raiseAttributeCost = (a, newValue) => (a === "itn" ? 20 : 10) * newValue;
export const raiseEdgeCost = newValue => 10 * newValue;

/** Random 'Mech Assignment Table, MW 20. Rows are 2D6 results 2-12. */
export const MECH_TABLE_COLUMNS = ["Davion F-C", "Steiner F-C", "Kurita", "Marik", "Liao", "FRR"];
const rows = s => s.trim().split("\n").map(l => l.trim().split(/\s*\|\s*/));
export const MECH_TABLE = {
  Light: rows(`Ostscout|Hornet|UrbanMech|UrbanMech|UrbanMech|UrbanMech
    Spider|Spider|Locust|Javelin|UrbanMech|UrbanMech
    UrbanMech|UrbanMech|Locust|Spider|Jenner|Stinger
    Locust|Locust|Javelin|Wasp|Locust|Wasp
    Locust|Locust|Jenner|Wasp|Locust|Panther
    Valkyrie|Commando|Panther|Locust|Stinger|Commando
    Stinger|Wasp|Wasp|Locust|Stinger|Jenner
    Wasp|Stinger|Wasp|Stinger|Wasp|Locust
    Wasp|Stinger|Spider|Stinger|Wasp|Javelin
    Firestarter|Firestarter|Stinger|Stinger|Javelin|Spider
    Hornet|Wolfhound|Stinger|Hermes|Raven|Spider`),
  Medium: rows(`Wolverine|Assassin|Crab|Griffin|Scorpion|Scorpion
    Hatchetman|Assassin|Kintaro|Hunchback|Trebuchet|Wolverine
    Assassin|Wolverine|Wolverine|Whitworth|Phoenix Hawk|Shadow Hawk
    Phoenix Hawk|Cicada|Griffin|Whitworth|Phoenix Hawk|Centurion
    Phoenix Hawk|Trebuchet|Whitworth|Hermes II|Vindicator|Phoenix Hawk
    Dervish|Phoenix Hawk|Whitworth|Hermes II|Vindicator|Whitworth
    Enforcer|Whitworth|Hunchback|Phoenix Hawk|Clint|Trebuchet
    Enforcer|Centurion|Trebuchet|Phoenix Hawk|Clint|Hunchback
    Whitworth|Shadow Hawk|Scorpion|Cicada|Dervish|Griffin
    Centurion|Shadow Hawk|Sentinel|Dervish|Whitworth|Assassin
    Griffin|Hatchetman|Wolf Trap|Vulcan|Blackjack|Hatchetman`),
  Heavy: rows(`Caesar|Catapult|Rifleman|Catapult|Ostsol|Grasshopper
    Ostroc|Quickdraw|Grasshopper|Warhammer|Rifleman|Thunderbolt
    Archer|Warhammer|Crusader|Thunderbolt|Grasshopper|Crusader
    Crusader|Thunderbolt|JagerMech|Quickdraw|Archer|Quickdraw
    JagerMech|JagerMech|Ostroc|Rifleman|Crusader|Rifleman
    Rifleman|Rifleman|Dragon|Orion|Catapult|Dragon
    Marauder|Crusader|Quickdraw|Grasshopper|JagerMech|JagerMech
    Thunderbolt|Archer|Marauder|Crusader|Warhammer|Marauder
    Warhammer|Grasshopper|Thunderbolt|Archer|Marauder|Ostroc
    Ostsol|Marauder|Warhammer|Marauder|Quickdraw|Archer
    Axeman|Axeman|Catapult|Ostroc|Cataphract|Warhammer`),
  Assault: rows(`Banshee|Banshee|Hatamoto-Chi|Awesome|Charger|Banshee
    Banshee|Banshee|Stalker|Awesome|Charger|Banshee
    Victor|Banshee|Stalker|Cyclops|Atlas|Atlas
    Victor|Victor|Charger|Cyclops|BattleMaster|BattleMaster
    Victor|Victor|Charger|BattleMaster|BattleMaster|Victor
    Awesome|Zeus|Victor|BattleMaster|Cyclops|Zeus
    Cyclops|Zeus|Atlas|Stalker|Stalker|Charger
    Atlas|Zeus|BattleMaster|Stalker|Stalker|Stalker
    Atlas|Awesome|BattleMaster|Stalker|Awesome|Cyclops
    Zeus|Atlas|Katana|Goliath|Goliath|Awesome
    Marauder II|Atlas|Mauler|Goliath|Goliath|Awesome`)
};
