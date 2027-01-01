import { LOCATIONS, SLOT_COUNT } from "../rules/tables.mjs";
import { characteristics, attributeSave, condition, personalMove, ATTRIBUTES } from "../rules/character.mjs";
const f = foundry.data.fields;
const num = (initial = 0, o = {}) => new f.NumberField({ required: true, nullable: false, initial, ...o });
const int = (initial = 0, o = {}) => num(initial, { integer: true, ...o });
const str = (initial = "", o = {}) => new f.StringField({ required: true, blank: true, initial, ...o });
const bool = (initial = false) => new f.BooleanField({ initial });
const html = () => new f.HTMLField({ required: true, blank: true, initial: "" });
const maybe = (o = {}) => new f.NumberField({ required: true, nullable: true, initial: null, ...o });

/* ---------------------------------- Actors ---------------------------------- */
export class MechWarriorData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      attributes: new f.SchemaField({ bld: int(4, { min: 1, max: 10 }), ref: int(4, { min: 1, max: 10 }), itn: int(4, { min: 1, max: 10 }), lrn: int(3, { min: 1, max: 10 }), cha: int(3, { min: 1, max: 10 }) }),
      race: str("Human"), affiliation: str(), concept: str(), rank: str(),
      wounds: new f.SchemaField({ lethal: int(0, { min: 0 }), bruise: int(0, { min: 0 }), stabilized: bool(true), unconscious: bool() }),
      thresholds: new f.SchemaField({ head: int(), torso: int(), leftArm: int(), rightArm: int(), leftLeg: int(), rightLeg: int() }),
      edge: new f.SchemaField({ value: int(1, { min: 0 }), max: int(1, { min: 0 }) }),
      ap: int(0, { min: 0 }), cbills: num(500), equipmentBudget: num(0), mechClass: str("Dispossessed"), created: bool(),
      biography: html()
    };
  }
  prepareDerivedData() {
    this.characteristics = characteristics(this.attributes);
    this.saves = Object.fromEntries(Object.keys(ATTRIBUTES).map(a => [a, attributeSave(this.attributes[a])]));
    this.condition = condition(this.attributes.bld, this.wounds.lethal, this.wounds.bruise);
    const run = this.parent?.items?.find(i => i.type === "skill" && i.name === "Running")?.system.level ?? 0;
    this.movement = personalMove(this.attributes, run);
  }
  getRollData() { return { ref: this.attributes.ref, itn: this.attributes.itn }; }
}

const location = () => new f.SchemaField({ armor: int(0, { min: 0 }), armorMax: int(0, { min: 0 }), rear: int(0, { min: 0 }), rearMax: int(0, { min: 0 }), is: int(1, { min: 0 }), isMax: int(1, { min: 0 }), case: int(0, { min: 0, max: 2 }), gone: bool(), breached: bool() });
const slot = () => new f.SchemaField({ name: str("Roll again"), type: str("empty"), uid: str(), hit: bool(), hits: int() });
export function turnFields() {
  return {
    turret: int(0, { min: 0, max: 5 }), skid: bool(), erratic: bool(), noFire: str(), tookOff: bool(), backed: bool(), fixing: str(), mode: str(""), hexes: int(), dir: int(), tmm: int(), mpSpent: int(), twist: int(0, { min: -1, max: 1 }), flip: bool(), propArm: str("LA"), club: bool(), spotting: str(),
    declared: new f.ArrayField(new f.ObjectField()), physical: new f.ArrayField(new f.ObjectField()), fired: new f.ArrayField(new f.StringField()),
    charge: new f.ObjectField({ required: true, nullable: true, initial: null }), dfa: new f.ObjectField({ required: true, nullable: true, initial: null }),
    heatMove: int(), heatWeapons: int(), heatOutside: int(), actedMove: bool(), actedWeapon: bool(), actedPhysical: bool()
  };
}
export const freshTurn = () => ({ turret: 0, skid: false, erratic: false, noFire: "", tookOff: false, backed: false, fixing: "", mode: "", hexes: 0, dir: 0, tmm: 0, mpSpent: 0, twist: 0, flip: false, propArm: "LA", club: false, spotting: "", declared: [], physical: [], fired: [], charge: null, dfa: null, heatMove: 0, heatWeapons: 0, heatOutside: 0, actedMove: false, actedWeapon: false, actedPhysical: false });

export class MechData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      omni: bool(), chassis: str(), model: str(), tonnage: int(50, { min: 10, max: 100 }), techBase: str("Inner Sphere"), role: str(), era: str(), walk: int(4, { min: 0 }), jump: int(0, { min: 0 }), jumpType: str("Standard"),
      engine: new f.SchemaField({ rating: int(200), type: str("Fusion") }), gyro: str("Standard"), structureType: str("Standard"), armorType: str("Standard"), myomer: str("Standard"),
      heat: new f.SchemaField({ value: int(0, { min: 0 }), sinks: int(10, { min: 0 }), double: bool(), off: int(0, { min: 0 }) }),
      loc: new f.SchemaField(Object.fromEntries(LOCATIONS.map(l => [l, location()]))),
      crits: new f.SchemaField(Object.fromEntries(LOCATIONS.map(l => [l, new f.ArrayField(slot(), { initial: () => Array.from({ length: SLOT_COUNT[l] }, () => ({})) })]))),
      facing: int(0, { min: 0, max: 5 }), pilotUuid: str(),
      warrior: new f.SchemaField({ name: str(), gunnery: int(4), piloting: int(5), hits: int(0, { min: 0, max: 6 }), unconscious: bool(), dead: bool(), knockedOutThisTurn: bool() }),
      status: new f.SchemaField({ prone: bool(), shutdown: bool(), voluntaryShutdown: bool(), destroyed: bool(), reason: str(), club: str(), carriedBy: str(), carriedMode: str(), swarming: str() }),
      turn: new f.SchemaField(turnFields()), notes: html()
    };
  }
  /** Token bars. */
  prepareDerivedData() {
    let a = 0, am = 0, s = 0, sm = 0; for (const l of LOCATIONS) { const L = this.loc[l]; if (!L.gone && L.is > 0) { a += L.armor + L.rear; s += L.is; } am += L.armorMax + L.rearMax; sm += L.isMax; }
    this.armorBar = { value: a, max: am }; this.structureBar = { value: s, max: sm }; this.heatBar = { value: this.heat.value, max: 30 };
  }
}

/* ------------------------------ Other units (Total Warfare) ------------------------------ */
const crew = (g, p) => new f.SchemaField({ name: str(), gunnery: int(g), piloting: int(p), hits: int(0, { min: 0, max: 6 }), unconscious: bool(), dead: bool(), knockedOutThisTurn: bool() });
const status = () => new f.SchemaField({ prone: bool(), shutdown: bool(), voluntaryShutdown: bool(), destroyed: bool(), reason: str(), club: str(), carriedBy: str(), carriedMode: str(), swarming: str() });
const box = (is = true) => new f.SchemaField({ armor: int(0, { min: 0 }), armorMax: int(0, { min: 0 }), ...(is ? { is: int(0, { min: 0 }), isMax: int(0, { min: 0 }) } : {}) });
const boxes = (keys, is) => new f.SchemaField(Object.fromEntries(keys.map(k => [k, box(is)])));
const flags = keys => Object.fromEntries(keys.map(k => [k, bool()])), counts = keys => Object.fromEntries(keys.map(k => [k, int(0, { min: 0 })]));
/** Fields every kind shares, named as on a 'Mech so the same windows and combat code can read them. */
const common = (g, p) => ({ chassis: str(), model: str(), tonnage: int(20, { min: 1 }), techBase: str("Inner Sphere"), role: str(), walk: int(4, { min: 0 }), jump: int(0, { min: 0 }), facing: int(0, { min: 0, max: 5 }), pilotUuid: str(), warrior: crew(g, p), status: status(), turn: new f.SchemaField(turnFields()), heat: new f.SchemaField({ value: int(0, { min: 0 }), sinks: int(0, { min: 0 }), double: bool(), off: int(0, { min: 0 }) }), notes: html() });
class UnitData extends foundry.abstract.TypeDataModel {
  prepareDerivedData() { let a = 0, am = 0, s = 0, sm = 0; for (const L of Object.values(this.loc ?? {})) { a += L.armor; am += L.armorMax; s += L.is ?? 0; sm += L.isMax ?? 0; } this.armorBar = { value: a, max: am }; this.structureBar = { value: s, max: sm }; this.heatBar = { value: this.heat.value, max: 30 }; }
}
export class VehicleData extends UnitData {
  static defineSchema() { return { ...common(4, 5), motive: str("tracked"), engine: str("Fusion"), ice: bool(), omni: bool(), troops: num(0, { min: 0 }), case: bool(), elevation: int(0, { min: 0 }), loc: boxes(["FR", "RS", "LS", "RR", "TU", "RO"]), dmg: new f.SchemaField({ ...counts(["mpLost", "sensors", "stunned", "stunNext", "jams", "lockedAt"]), ...flags(["m1", "m2", "m3", "immobile", "engine", "driver", "commander", "copilot", "pilot", "flight", "turretJam", "turretLock", "crewKilled"]), stab: new f.ObjectField() }) }; }
}
export class InfantryData extends UnitData {
  static defineSchema() { return { ...common(4, 5), type: str("conventional"), motive: str("foot"), weapon: str("rifleB"), men: int(28, { min: 0 }), menMax: int(28, { min: 0 }), spill: int(0, { min: 0 }), troopers: new f.ArrayField(new f.SchemaField({ hp: int(0, { min: 0 }), max: int(0, { min: 0 }) })), umu: int(0, { min: 0 }), cargo: num(3, { min: 0 }), antiMech: int(8), stealth: str(), vibro: int(0, { min: 0, max: 2 }), ...flags(["magClaws", "magClamps", "canSwarm", "canRide", "apWeapon", "antiAir"]) }; }
  prepareDerivedData() { super.prepareDerivedData(); const ba = this.type === "battlearmor"; this.strength = ba ? this.troopers.filter(t => t.hp > 0).length : this.men; this.armorBar = ba ? { value: this.troopers.reduce((n, t) => n + t.hp, 0), max: this.troopers.reduce((n, t) => n + t.max, 0) } : { value: this.men, max: this.menMax }; this.structureBar = { value: this.strength, max: ba ? this.troopers.length : this.menMax }; }
}
export class ProtoData extends UnitData { static defineSchema() { return { ...common(4, 5), loc: boxes(["HD", "TO", "RA", "LA", "LG", "MG"]), hits: new f.SchemaField(counts(["HD", "TO", "RA", "LA", "LG", "MG"])) }; } }
export class AeroData extends UnitData {
  static defineSchema() {
    return { ...common(4, 5), type: str("aerospace"), omni: bool(), case: bool(), si: int(5, { min: 0 }), siMax: int(5, { min: 0 }), loc: boxes(["NO", "RW", "LW", "AF"], false), bombs: new f.SchemaField(counts(["he", "cluster", "lg"])), dmg: new f.SchemaField({ ...counts(["avionics", "engine", "fcs", "sensors", "thrusterL", "thrusterR"]), ...flags(["life", "gear"]) }),
      flight: new f.SchemaField({ airborne: bool(true), scale: str("ground"), velocity: int(3, { min: 0 }), altitude: int(5, { min: 0 }), straight: int(0, { min: 0 }), offmap: bool(), out: bool(), random: bool(), evading: bool(), rolled: bool(), overSafe: bool(), damage: int(0, { min: 0 }), causes: new f.ArrayField(new f.StringField()), path: new f.ArrayField(new f.ObjectField()), attack: new f.ObjectField({ required: true, nullable: true, initial: null }) }) };
  }
  prepareDerivedData() { super.prepareDerivedData(); this.structureBar = { value: this.si, max: this.siMax }; }
}

/* ---------------------------------- Items ---------------------------------- */
export class SkillData extends foundry.abstract.TypeDataModel { static defineSchema() { return { characteristic: str("mental", { choices: ["athletic", "physical", "mental", "social"] }), level: int(1, { min: 0, max: 12 }), sp: int(0, { min: 0 }), natural: bool(), description: html() }; } }
export class AdvantageData extends foundry.abstract.TypeDataModel { static defineSchema() { return { cost: int(1, { min: 0 }), detail: str(), description: html() }; } }
export class PersonalWeaponData extends foundry.abstract.TypeDataModel {
  static defineSchema() { return { skill: str("Small Arms"), melee: bool(), damage: str("1d6"), bruise: bool(), short: maybe(), medium: maybe(), long: maybe(), ammo: new f.SchemaField({ value: int(0), max: int(0) }), power: str(), area: bool(), price: num(0), availability: str(), quantity: int(1, { min: 0 }), description: html() }; }
}
export class GearData extends foundry.abstract.TypeDataModel { static defineSchema() { return { quantity: int(1, { min: 0 }), price: num(0), availability: str(), description: html() }; } }
export class MechWeaponData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      uid: str(), location: str(), rear: bool(), tech: str("IS"), category: str("energy"), types: new f.ArrayField(new f.StringField()), heat: int(), damage: new f.AnyField({ initial: 0 }), min: int(), short: maybe(), medium: maybe(), long: maybe(),
      tonnage: maybe(), slots: int(1), shotsPerTon: int(), cluster: new f.AnyField({ initial: 0 }), group: int(5), perHit: num(1), rapid: int(), toHit: new f.AnyField({ initial: 0 }), clusterMod: int(), outsideHeat: str(), modes: new f.ArrayField(new f.ObjectField()),
      ammoKey: str(), explosive: bool(), ammoExplosive: bool(true), explosionPerShot: num(0), autocannon: bool(), streak: bool(), indirect: bool(), artemisReady: bool(), artemis: int(), hag: bool(), ams: bool(), oneShot: bool(), jamAt: bool(),
      manual: str(), malfunction: bool(), destroyed: bool(), jammed: bool(), expended: bool(), description: html()
    };
  }
}
export class AmmoData extends foundry.abstract.TypeDataModel { static defineSchema() { return { uid: str(), location: str(), ammoKey: str(), munition: str(), special: str(), shots: int(0, { min: 0 }), shotsMax: int(0, { min: 0 }), damagePerShot: num(0), explosive: bool(true), description: html() }; } }
export class MechEquipmentData extends foundry.abstract.TypeDataModel { static defineSchema() { return { uid: str(), location: str(), kind: str("other"), tech: str("IS"), tonnage: maybe(), slots: int(1), description: html() }; } }
