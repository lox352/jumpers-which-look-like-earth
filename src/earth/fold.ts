import { type Garment, Kind, Piece } from "./garment";

/*
 * The sleeves' sky, folded under the arm rather than cut there: the space
 * site's (jumpers.whichlooklike.space, src/sky/fold.ts), its sky the Earth.
 *
 * Each sleeve shows the band of sky beside the arm, which is not a whole
 * ring of sky: laid once round the sleeve it would be cut down the
 * underarm, the sky either side of the cut far apart. Folded, it runs once
 * across the band round the outer half of the sleeve and back again round
 * the inner half, a mirror image at full size: nothing on the sleeve is
 * squeezed, and there is no edge anywhere, only two creases at the front
 * and back of the arm where the sky turns back. Each sleeve shows half as
 * much different sky, twice over.
 *
 * Under the arm the sleeve is picked up from the cast-on, and the fold
 * starts there, as wide as the stitches picked up, widening to half the
 * sleeve over the first few cm: so the sleeve still meets the yoke it is
 * knitted from as before, the fold squeezed a little while it widens.
 */

/** Over how far below the shoulder the fold widens to half the sleeve, in cm. */
const WIDENS_CM = 8;

export interface FoldStrip {
  /** The sleeve round, as in the garment's rounds. */
  start: number;
  length: number;
  /** How many stitches either side of the underarm are folded back: the strip is the first `half` and the last `half`. */
  half: number;
}

/** Each sleeve's rounds and how much of each is folded, by sleeve: the wearer's right, then left. */
export const foldStrips = (g: Garment): [FoldStrip[], FoldStrip[]] => {
  const widens = Math.round(WIDENS_CM / g.rowCm);
  return [Piece.SleeveRight, Piece.SleeveLeft].map((piece) => {
    const rounds = g.rounds.filter((r) => r.piece === piece && !r.rib);
    let picked = 0;
    for (let k = 0; k < rounds[0].length; k++) if (g.kind[rounds[0].start + k] === Kind.PickUp) picked++;
    return rounds.map((r, j) => {
      const full = Math.floor(r.length / 4);
      const half = j < widens ? Math.min(full, Math.max(1, Math.round(picked / 2 + ((full - picked / 2) * j) / widens))) : full;
      return { start: r.start, length: r.length, half };
    });
  }) as [FoldStrip[], FoldStrip[]];
};

/**
 * Folds each sleeve's sky, in place: each stitch of the strip either side of
 * the underarm takes the sky of the stitch it mirrors across the crease, so
 * that going round the sleeve the sky runs out across the band and back.
 */
export const fold = (g: Garment, directions: Float32Array): Float32Array => {
  for (const strips of foldStrips(g)) {
    for (const { start, length: n, half } of strips) {
      const round = directions.slice(3 * start, 3 * (start + n));
      // The strip runs from the last kept stitch on one side of the underarm to the first on the other,
      // and its sky back along everything kept between them.
      const from = n - 1 - half, to = half;
      for (let k = 0; k < n; k++) {
        const s = k < n / 2 ? k + 0.5 : k - n + 0.5;
        if (Math.abs(s) >= half) continue;
        const f = from + ((s + half) / (2 * half)) * (to - from);
        const a = Math.floor(f), w = f - a, b = Math.min(n - 1, a + 1);
        const x = (1 - w) * round[3 * a] + w * round[3 * b];
        const y = (1 - w) * round[3 * a + 1] + w * round[3 * b + 1];
        const z = (1 - w) * round[3 * a + 2] + w * round[3 * b + 2];
        const l = Math.hypot(x, y, z) || 1;
        const i = start + k;
        directions[3 * i] = x / l; directions[3 * i + 1] = y / l; directions[3 * i + 2] = z / l;
      }
    }
  }
  return directions;
};
