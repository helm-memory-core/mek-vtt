/** Turn the raw rulebook tables into Foundry item data with the behaviour each weapon entry describes (CR 181-190). */
import fs from "node:fs";
const raw = JSON.parse(fs.readFileSync(new URL("../tools/raw-weapons.json", import.meta.url)));
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const numOr = (s, d = 0) => { const m = /-?\d+(\.\d+)?/.exec(String(s ?? "")); return m ? Number(m[0]) : d; };
const cluster = d => { const m = /(?:(\d+)\/Msl, )?C(\d+)\/(\d+)/.exec(d || ""); return m && { perHit: Number(m[1] || 1), group: Number(m[2]), size: Number(m[3]) }; };
export function library() {
  return raw.map(r => {
    const n = r.name, t = r.types, d = String(r.damageRaw ?? "").replace(/\*/g, "").trim();
    const s = { tech: r.tech, category: r.category, types: t, heat: numOr(r.heatRaw ?? r.heat), damage: 0, min: r.min || 0, short: r.short ?? null, medium: r.medium ?? null, long: r.long ?? null, tonnage: r.tonnage, slots: r.slots, shotsPerTon: r.shots ?? 0,
      cluster: 0, group: 5, perHit: 1, rapid: 0, toHit: 0, clusterMod: 0, outsideHeat: "", modes: [], ammoKey: "", explosive: false, ammoExplosive: true, explosionPerShot: 0, autocannon: false, streak: false, indirect: false, artemisReady: false, artemis: 0,
      hag: false, ams: false, oneShot: t.includes("OS"), jamAt: false, manual: "", rear: false, jammed: false, expended: false, uid: "", location: "", description: "" };
    const c = cluster(d); if (c) { s.cluster = c.size; s.group = c.group; s.perHit = c.perHit; }
    else if (/^\d+\/\d+\/\d+$/.test(d)) s.damage = d.split("/").map(Number); else s.damage = numOr(d);
    const R = /R(\d)/.exec(d); if (R) { s.rapid = Number(R[1]); s.jamAt = /Rotary/.test(n); }
    if (/^(Autocannon|Light AC|LB|Ultra|Rotary|ProtoMech AC)/.test(n)) s.autocannon = true;
    if (/^LB/.test(n)) { const z = numOr(n); s.modes = [{ label: "Slug" }, { label: "Cluster", cluster: z, group: 1, perHit: 1, toHit: -1, types: ["C", "F", "DB", "S"] }]; }
    if (/^MML/.test(n)) { const z = numOr(n); s.modes = r.modes.map(m => { const k = cluster(m.damage); return { label: m.label, min: m.min || 0, short: m.short, medium: m.medium, long: m.long, cluster: k.size, group: k.group, perHit: k.perHit, shots: m.shots, indirect: m.label === "LRM", explosion: z * k.perHit }; }); }
    if (/^ATM/.test(n)) { const z = numOr(n); Object.assign(s, { group: 6, artemis: 4 }); s.modes = [{ label: "Standard", perHit: 2, min: 4, short: 5, medium: 10, long: 15, explosion: 2 * z }, { label: "ER", perHit: 1, min: 4, short: 9, medium: 18, long: 27, explosion: z }, { label: "HE", perHit: 3, min: 0, short: 3, medium: 6, long: 9, explosion: 3 * z }]; }
    if (/^HAG/.test(n)) s.hag = true;
    if (/^MRM/.test(n)) s.clusterMod = -1;
    if (/^Streak/.test(n)) s.streak = true;
    if (/^(LRM|Enhanced LRM|Extended LRM|Thunderbolt)/.test(n)) s.indirect = true;
    if (/^(LRM|SRM|MML|Enhanced LRM|Extended LRM)/.test(n)) s.artemisReady = true;
    if (/^Rocket Launcher|^Heavy (Small|Medium|Large) Laser/.test(n)) s.toHit = 1;
    if (r.category === "pulse") s.toHit = /^ER Pulse|Re-engineered/.test(n) ? -1 : /VSP/.test(n) ? [-3, -2, -1] : -2;
    if (/^Silver Bullet/.test(n)) s.toHit = -1;
    if (/^M-Pod/.test(n)) Object.assign(s, { cluster: [15, 10, 5], group: 1, toHit: -1, damage: 0 });
    if (/^Flamer|^Heavy Flamer/.test(n)) s.outsideHeat = String(s.damage); if (/^ER Flamer/.test(n)) s.outsideHeat = "1";
    if (n === "Plasma Rifle") s.outsideHeat = "1d6"; if (n === "Heavy Plasma Rifle" || n === "Plasma Cannon") s.outsideHeat = "2d6"; if (n === "Light Plasma Rifle") s.outsideHeat = "1d3";
    if (n === "Bombast Laser") s.modes = [{ label: "8 damage", damage: 8, heat: 6, toHit: 0 }, { label: "12 damage", damage: 12, heat: 9, toHit: 1 }, { label: "16 damage", damage: 16, heat: 12, toHit: 2 }];
    if (/Gauss|^HAG|^Improved Heavy .*Laser/.test(n)) s.explosive = true;
    if (/^Anti-Missile/.test(n)) { s.ams = true; s.explosionPerShot = 2; }
    if (/^Artillery Cannon/.test(n)) s.manual = "Area effect: apply 5-point groupings to every unit in the hex by hand (CR 183).";
    if (/^Arrow IV/.test(n)) Object.assign(s, { manual: "Artillery: resolve by hand (CR 182).", short: null });
    if (/^Narc|^iNarc/.test(n)) { s.manual = "Pod attached. Note it on the target (CR 188)."; s.explosionPerShot = /^i/.test(n) ? 3 : 2; }
    if (/^Target Acq|^TAG/.test(n)) s.manual = "Target designated for this turn (CR 200).";
    if (r.shots) { s.ammoKey = slug(`${r.tech}-${n}`); if (!s.explosionPerShot) s.explosionPerShot = s.cluster ? (Array.isArray(s.cluster) ? 0 : s.cluster * s.perHit) : Array.isArray(s.damage) ? s.damage[0] : s.damage; }
    if (s.modes.length && /^MML/.test(n)) { s.ammoKey = slug(`${r.tech}-${n}`); s.shotsPerTon = 0; }
    if (/^Heavy Flamer/.test(n)) s.explosionPerShot = 5;
    if (/Gauss|^HAG|Plasma/.test(n)) s.ammoExplosive = false;
    if (/^Silver Bullet/.test(n)) s.types = [...t];
    // IS and Clan versions of identical ammunition stay separate because the rules draw on "that weapon's" ammunition.
    const equip = r.category === "special" && !s.ams && r.long == null || /Probe|ECM|CEWS/.test(n);
    if (equip) return { name: n, type: "mechEquipment", img: "", system: { uid: "", location: "", tech: r.tech, kind: /ECM|CEWS/.test(n) ? "ecm" : /Probe/.test(n) ? "probe" : "other", tonnage: r.tonnage, slots: r.slots, description: "" } };
    return { name: n, type: "mechWeapon", img: "", system: s };
  });
}
