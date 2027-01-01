/** Activation order with the Unequal Numbers rule (CR 41). */
export function activationOrder(loserCount, winnerCount) {
  const out = []; let L = loserCount, W = winnerCount;
  while (L > 0 || W > 0) {
    const l = L > 0 ? (W > 0 ? Math.max(1, Math.ceil(L / W)) : L) : 0, w = W > 0 ? (L > 0 ? Math.max(1, Math.ceil(W / L)) : W) : 0;
    if (l) { out.push({ side: "loser", n: Math.min(l, L) }); L -= l; }
    if (w) { out.push({ side: "winner", n: Math.min(w, W) }); W -= w; }
  }
  return out;
}
/** Whose turn is it, given how many each side has already acted? */
export function currentActivation(loserTotal, winnerTotal, loserDone, winnerDone) {
  const c = { loser: 0, winner: 0 }, done = { loser: loserDone, winner: winnerDone };
  for (const s of activationOrder(loserTotal, winnerTotal)) { c[s.side] += s.n; if (done[s.side] < c[s.side]) return { side: s.side, left: c[s.side] - done[s.side] }; }
  return null;
}
