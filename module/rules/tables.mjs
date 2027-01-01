/** Lookup tables. CR = BattleTech: Core Rulebook (printed page), MW = MechWarrior 2nd Edition (printed page). */
export const LOCATIONS = ["HD", "LA", "LT", "CT", "RT", "RA", "LL", "RL"];
export const LOCATION_NAMES = { HD: "Head", LA: "Left Arm", LT: "Left Torso", CT: "Center Torso", RT: "Right Torso", RA: "Right Arm", LL: "Left Leg", RL: "Right Leg" };
export const TORSOS = ["LT", "CT", "RT"], ARMS = ["LA", "RA"], LEGS = ["LL", "RL"];
export const SLOT_COUNT = { HD: 6, LA: 12, LT: 12, CT: 12, RT: 12, RA: 12, LL: 6, RL: 6 };
/** Damage transfer diagram, CR 89. */
export const TRANSFER = { LA: "LT", LL: "LT", RA: "RT", RL: "RT", LT: "CT", RT: "CT", CT: null, HD: null };

/** Hit Location Table, CR 74. Rear uses the front column. */
export const HIT_LOCATION = {
  left:  { 2: "LT", 3: "LL", 4: "LA", 5: "LA", 6: "LL", 7: "LT", 8: "CT", 9: "RT", 10: "RA", 11: "RL", 12: "HD" },
  front: { 2: "CT", 3: "RA", 4: "RA", 5: "RL", 6: "RT", 7: "CT", 8: "LT", 9: "LL", 10: "LA", 11: "LA", 12: "HD" },
  right: { 2: "RT", 3: "RL", 4: "RA", 5: "RA", 6: "RL", 7: "RT", 8: "CT", 9: "LT", 10: "LA", 11: "LL", 12: "HD" }
};
HIT_LOCATION.rear = HIT_LOCATION.front;
/** Punch and Kick Location Tables, CR 81. */
export const PUNCH_LOCATION = {
  left: ["LT", "LT", "CT", "LA", "LA", "HD"], front: ["RA", "RT", "CT", "LT", "LA", "HD"], right: ["RT", "RT", "CT", "RA", "RA", "HD"]
};
PUNCH_LOCATION.rear = PUNCH_LOCATION.front;
export const KICK_LOCATION = { left: Array(6).fill("LL"), front: ["RL", "RL", "RL", "LL", "LL", "LL"], right: Array(6).fill("RL") };
KICK_LOCATION.rear = KICK_LOCATION.front;

/** Cluster Hits Table, CR 74: size -> results for 2..12. */
export const CLUSTER = {
  2:  [1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2],
  3:  [1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3],
  4:  [1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4],
  5:  [1, 2, 2, 3, 3, 3, 3, 4, 4, 5, 5],
  6:  [2, 2, 3, 3, 4, 4, 4, 5, 5, 6, 6],
  7:  [2, 2, 3, 4, 4, 4, 4, 6, 6, 7, 7],
  9:  [3, 3, 4, 5, 5, 5, 5, 7, 7, 9, 9],
  10: [3, 3, 4, 6, 6, 6, 6, 8, 8, 10, 10],
  12: [4, 4, 5, 8, 8, 8, 8, 10, 10, 12, 12],
  15: [5, 5, 6, 9, 9, 9, 9, 12, 12, 15, 15],
  20: [6, 6, 9, 12, 12, 12, 12, 16, 16, 20, 20],
  30: [10, 10, 12, 18, 18, 18, 18, 24, 24, 30, 30],
  40: [12, 12, 18, 24, 24, 24, 24, 32, 32, 40, 40],
  // Sizes only non-'Mech units use: Total Warfare p. 116.
  8: [3, 3, 4, 4, 5, 5, 5, 6, 6, 8, 8],
  11: [4, 4, 5, 7, 7, 7, 7, 9, 9, 11, 11],
  13: [4, 4, 5, 8, 8, 8, 8, 11, 11, 13, 13],
  14: [5, 5, 6, 9, 9, 9, 9, 11, 11, 14, 14],
  16: [5, 5, 7, 10, 10, 10, 10, 13, 13, 16, 16],
  17: [5, 5, 7, 10, 10, 10, 10, 14, 14, 17, 17],
  18: [6, 6, 8, 11, 11, 11, 11, 14, 14, 18, 18],
  19: [6, 6, 8, 11, 11, 11, 11, 15, 15, 19, 19],
  21: [7, 7, 9, 13, 13, 13, 13, 17, 17, 21, 21],
  22: [7, 7, 9, 14, 14, 14, 14, 18, 18, 22, 22],
  23: [7, 7, 10, 15, 15, 15, 15, 19, 19, 23, 23],
  24: [8, 8, 10, 16, 16, 16, 16, 20, 20, 24, 24],
  25: [8, 8, 10, 16, 16, 16, 16, 21, 21, 25, 25],
  26: [9, 9, 11, 17, 17, 17, 17, 21, 21, 26, 26],
  27: [9, 9, 11, 17, 17, 17, 17, 22, 22, 27, 27],
  28: [9, 9, 11, 17, 17, 17, 17, 23, 23, 28, 28],
  29: [10, 10, 12, 18, 18, 18, 18, 23, 23, 29, 29]
};
export function clusterHits(size, roll) {
  if (size <= 1) return size;
  const row = CLUSTER[size];
  if (!row) throw new Error(`No Cluster Hits column for size ${size}`);
  return row[Math.min(12, Math.max(2, roll)) - 2];
}

/** Target movement modifier from hexes moved, CR 68. */
export function tmmFromHexes(hexes) {
  if (hexes <= 2) return 0; if (hexes <= 4) return 1; if (hexes <= 6) return 2; if (hexes <= 9) return 3;
  if (hexes <= 17) return 4; if (hexes <= 24) return 5; return 6;
}
export const AMM = { none: 0, stand: 0, walk: 1, run: 2, jump: 3 };

/** Heat scale thresholds, CR 103. */
export const HEAT_MP = [[25, 5], [20, 4], [15, 3], [10, 2], [5, 1]];
export const HEAT_FIRE = [[24, 4], [17, 3], [13, 2], [8, 1]];
export const HEAT_SHUTDOWN = [[30, Infinity], [26, 10], [22, 8], [18, 6], [14, 4]];
export const HEAT_AMMO = [[28, 8], [23, 6], [19, 4]];
export function heatStep(table, heat) { for (const [h, v] of table) if (heat >= h) return v; return 0; }

/** Consciousness numbers by hits taken, CR 117. Six hits kill. */
export const CONSCIOUSNESS = [0, 3, 5, 7, 10, 11, Infinity];

/** Internal structure by tonnage: [HD, CT, side torso, arm, leg]. */
export const STRUCTURE = {
  20: [3, 6, 5, 3, 4], 25: [3, 8, 6, 4, 6], 30: [3, 10, 7, 5, 7], 35: [3, 11, 8, 6, 8], 40: [3, 12, 10, 6, 10], 45: [3, 14, 11, 7, 11],
  50: [3, 16, 12, 8, 12], 55: [3, 18, 13, 9, 13], 60: [3, 20, 14, 10, 14], 65: [3, 21, 15, 10, 15], 70: [3, 22, 15, 11, 15], 75: [3, 23, 16, 12, 16],
  80: [3, 25, 17, 13, 17], 85: [3, 27, 18, 14, 18], 90: [3, 29, 19, 15, 19], 95: [3, 30, 20, 16, 20], 100: [3, 31, 21, 17, 21]
};
export function structureFor(tons) {
  const [HD, CT, T, A, L] = STRUCTURE[tons] ?? STRUCTURE[Math.min(100, Math.max(20, Math.round(tons / 5) * 5))];
  return { HD, CT, LT: T, RT: T, LA: A, RA: A, LL: L, RL: L };
}
export function weightClass(tons) { return tons < 40 ? "Light" : tons < 60 ? "Medium" : tons < 80 ? "Heavy" : "Assault"; }
