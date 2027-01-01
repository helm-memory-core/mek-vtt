/** Dice helpers. Every rules function takes a `rng` returning a float in [0,1), so results can be scripted in tests. */
export class Dice {
  constructor(rng = Math.random) { this.rng = rng; }
  d6() { return 1 + Math.floor(this.rng() * 6); }
  d3() { return Math.ceil(this.d6() / 2); }
  roll2() { const a = this.d6(), b = this.d6(); return { dice: [a, b], total: a + b }; }
  /** Parse simple formulas such as "1d6", "2d6", "1d3" or a plain number. */
  formula(f) {
    if (typeof f === "number") return f;
    const m = /^(\d+)d(\d+)$/i.exec(String(f).trim());
    if (!m) return Number(f) || 0;
    let t = 0;
    for (let i = 0; i < Number(m[1]); i++) t += m[2] === "3" ? this.d3() : 1 + Math.floor(this.rng() * Number(m[2]));
    return t;
  }
}
/** Dice that return a fixed list of d6 results, for tests. */
export class ScriptedDice extends Dice {
  constructor(list) { super(); this.list = [...list]; }
  d6() { if (!this.list.length) throw new Error("ScriptedDice ran out of rolls"); return this.list.shift(); }
}
/** Chance (0-1) of rolling `tn` or better on 2D6. */
export function chance2d6(tn) {
  if (tn <= 2) return 1;
  if (tn > 12) return 0;
  let n = 0;
  for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) if (a + b >= tn) n++;
  return n / 36;
}
