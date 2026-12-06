import type { Garment } from "./garment";

/*
 * (The space site's, jumpers.whichlooklike.space: src/garment/transfer.ts.)
 *
 * A shape settled on a body, carried over to the same jumper knitted at
 * another tension.
 *
 * Settling a jumper on a body is a long physics run, done once for each
 * yoke and size at the standard tension and shipped with the site. Another
 * tension makes the same jumper - the same measurements, the same pieces -
 * out of more or fewer, taller or shorter stitches, and it lies on the body
 * the same way. So each of its stitches takes its place from the settled
 * stitches at the same place: in the same piece, the same way down it (a
 * round part way between two settled rounds is put part way between them),
 * and the same way round, between the two settled stitches either side of
 * it. Carried over to the standard tension itself, every stitch lands on its
 * own settled place.
 *
 * The way round is read by lineage, as this site lays its settled shapes at other tensions (design/worn.ts): a stitch is
 * as far round as the one it is worked into, and comes back to its even
 * share of the round only slowly, over a twelfth or so of its piece's
 * rounds; a stitch an increase makes goes between its neighbours. Its
 * column of knitting then runs straight down, at any tension. Read by each
 * round's even shares instead, every increase moved each stitch after it
 * round: two tensions' increases are not in the same places, and a fitted
 * yoke, whose increases gather where the body has room, came apart in slits
 * three and four stitches wide at a loose tension.
 *
 * Done in the page, in a few milliseconds: nothing has to be settled anew.
 */

/** Each piece's rounds, in order; a piece's short rows apart from its rounds, as a part of their own. */
const roundsByPiece = (g: Garment) => {
  const out = new Map<number, number[]>();
  g.rounds.forEach((r, k) => {
    const key = r.open ? 100 + r.piece : r.piece;
    const list = out.get(key);
    if (list) list.push(k);
    else out.set(key, [k]);
  });
  return out;
};

/** How far round its round each stitch is, by lineage, as a fraction of the way round: see above. */
export const lineageFractions = (g: Garment): Float64Array => {
  const phi = Float64Array.from(g.fraction);
  const wrap = (d: number) => d - Math.round(d);
  for (const rounds of roundsByPiece(g).values()) {
    // Back to its even share by this much a round.
    const back = Math.min(1, 12 / rounds.length);
    for (const k of rounds.slice(1)) {
      const { start, length, piece, open } = g.rounds[k];
      const has = new Uint8Array(length);
      for (let i = 0; i < length; i++) {
        const s = start + i, parent = g.into[s];
        // A short row is worked partly into the neck: as far round as its stitch there.
        if (parent < 0 || (g.piece[parent] !== piece && !open)) continue;
        // Kept near its own share, unwrapped, so that a round's fractions still rise along it.
        const from = g.fraction[s] + wrap(phi[parent] - g.fraction[s]);
        phi[s] = from + (g.fraction[s] - from) * back;
        has[i] = 1;
      }
      if (!has.some(Boolean)) continue;
      // The rest, an increase's or a pick-up's, evenly between the two either side that have a parent.
      for (let i = 0; i < length; i++) {
        if (has[i]) continue;
        let a = i - 1, b = i + 1;
        while (!has[(a + length) % length]) a--;
        while (!has[b % length]) b++;
        const pa = phi[start + ((a + length) % length)] + Math.floor(a / length);
        const pb = phi[start + (b % length)] + Math.floor(b / length);
        const v = pa + ((pb - pa) * (i - a)) / (b - a);
        phi[start + i] = g.fraction[start + i] + wrap(v - g.fraction[start + i]);
      }
      // Never out of order round the round.
      for (let i = 1; i < length; i++) phi[start + i] = Math.max(phi[start + i], phi[start + i - 1] + 1e-6);
    }
  }
  return phi;
};

/**
 * Into `out`, the place at fraction t round a settled round, between the two stitches either side of it, round the join - or, with
 * `cut`, not round the join: from the join to the round's first stitch, that stitch's, and from its last to the join, the last's.
 */
const roundAt = (g: Garment, f: Float64Array, positions: Float32Array, round: number, t: number, out: Float32Array, o: number, weight: number, cut = false) => {
  const { start, length, open } = g.rounds[round];
  if (open) {
    // A short row, not round the join: between its two stitches either side of t, or at its end.
    let lo = 0, hi = length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (f[start + mid] <= t) lo = mid + 1; else hi = mid;
    }
    const a = Math.max(0, lo - 1), b = Math.min(length - 1, lo);
    const fa = f[start + a], fb = f[start + b];
    const w = fb > fa ? Math.min(1, Math.max(0, (t - fa) / (fb - fa))) : 0;
    for (let k = 0; k < 3; k++) out[o + k] += weight * ((1 - w) * positions[3 * (start + a) + k] + w * positions[3 * (start + b) + k]);
    return;
  }
  // The first stitch past t, by halving: fractions rise along a round.
  let lo = 0, hi = length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (f[start + mid] <= t) lo = mid + 1; else hi = mid;
  }
  if (cut && (lo === 0 || lo === length)) {
    const s = start + (lo === 0 ? 0 : length - 1);
    for (let k = 0; k < 3; k++) out[o + k] += weight * positions[3 * s + k];
    return;
  }
  const b = lo % length, a = (lo - 1 + length) % length;
  let fa = f[start + a], fb = f[start + b];
  let tt = t;
  if (lo === 0) fa -= 1;
  if (lo === length) { fb += 1; }
  if (fb - fa <= 0) { fa = fb - 1; }
  if (tt < fa) tt += 1;
  const w = fb > fa ? Math.min(1, Math.max(0, (tt - fa) / (fb - fa))) : 0;
  for (let k = 0; k < 3; k++) {
    out[o + k] += weight * ((1 - w) * positions[3 * (start + a) + k] + w * positions[3 * (start + b) + k]);
  }
};

/**
 * `cut`: the pieces whose rounds are cut at their join in what is carried over, so that nothing is taken across it - a map's
 * sleeves, the Earth cut down each underarm where the sleeve's rounds begin, the two sides of the cut far apart on the globe. A
 * stitch between the join and the settled stitch nearest it takes that stitch's, rather than a blend of the two sides that lands
 * part way across the sleeve's Earth. The knitting itself is whole round the join, so its places are carried over without one.
 */
export const transferShape = (target: Garment, reference: Garment, positions: Float32Array, cut: (piece: number) => boolean = () => false): Float32Array => {
  const out = new Float32Array(target.count * 3);
  const theirs = roundsByPiece(reference), ours = roundsByPiece(target);
  const theirPhi = lineageFractions(reference), ourPhi = lineageFractions(target);
  for (const [piece, rounds] of ours) {
    const settled = theirs.get(piece);
    if (!settled) {
      // No such piece settled: leave it where it was knitted.
      for (const k of rounds) {
        const { start, length } = target.rounds[k];
        out.set(target.position.subarray(3 * start, 3 * (start + length)), 3 * start);
      }
      continue;
    }
    const nt = rounds.length, nr = settled.length;
    rounds.forEach((k, j) => {
      const u = Math.min(nr - 1, Math.max(0, ((j + 0.5) / nt) * nr - 0.5));
      const r0 = Math.floor(u), r1 = Math.min(nr - 1, r0 + 1), w = u - r0;
      const { start, length } = target.rounds[k];
      const across = cut(target.rounds[k].piece);
      for (let i = start; i < start + length; i++) {
        // Round the join, or, cut there, held to the side of the join it is on: a fraction a little past either end is not wrapped across.
        const t = target.rounds[k].open ? ourPhi[i] : across ? Math.min(1 - 1e-9, Math.max(0, ourPhi[i])) : ourPhi[i] - Math.floor(ourPhi[i]);
        roundAt(reference, theirPhi, positions, settled[r0], t, out, 3 * i, 1 - w, across);
        if (w > 0) roundAt(reference, theirPhi, positions, settled[r1], t, out, 3 * i, w, across);
      }
    });
  }
  return out;
};
