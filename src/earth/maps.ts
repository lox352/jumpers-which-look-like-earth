import { conformal } from "./conformal";
import { even } from "./even";
import { fold } from "./fold";
import { type Garment, Kind, toFabric } from "./garment";

/** The two projections fitted to the jumper as it hangs, the space site's: see conformal.ts and even.ts. */
export type Fitted = "conformal" | "even";

/**
 * A fitted projection of a jumper, per fabric stitch, three numbers a stitch:
 * with each sleeve's Earth cut down the underarm (`seam`), and folded under
 * the arm (`folded`, see fold.ts). Worked out on `coarse`, the same jumper at
 * a coarse tension, and carried back, as the space site does: the map is
 * smooth from stitch to stitch, so far fewer stitches find it as well.
 *
 * The maps leave the ribs out, as the space site knits its ribs plain; here
 * each rib is one yarn, the commonest over it and round it (see dye.ts's
 * oneYarnARib), so a rib stitch looks the way of the nearest stitch of its
 * column that is mapped.
 */
export const fittedMap = (kind: Fitted, g: Garment, coarse: Garment | undefined, n: number, onProgress?: (fraction: number) => void) => {
  const options = { coarse: coarse && coarse.count < g.count ? coarse : undefined, onProgress };
  const seam = kind === "conformal" ? conformal(g, options).directions : even(g, options);
  const folded = fold(g, seam.slice());
  return { seam: toFabric(g, ribsAlong(g, seam), n), folded: toFabric(g, ribsAlong(g, folded), n) };
};

/** Each rib stitch given the direction of the nearest mapped stitch up or down its column, in place. */
const ribsAlong = (g: Garment, dir: Float32Array): Float32Array => {
  const set = (to: number, from: number) => {
    for (let k = 0; k < 3; k++) dir[to * 3 + k] = dir[from * 3 + k];
  };
  const has = (s: number) => dir[s * 3] !== 0 || dir[s * 3 + 1] !== 0 || dir[s * 3 + 2] !== 0;
  // Down: a hem's or a cuff's from what each is worked into.
  for (const r of g.rounds) {
    for (let s = r.start; s < r.start + r.length; s++) if (g.kind[s] === Kind.Rib && !has(s) && g.below[s] >= 0 && has(g.below[s])) set(s, g.below[s]);
  }
  // Up: the neck's from what is worked into it.
  for (let ri = g.rounds.length - 1; ri >= 0; ri--) {
    const r = g.rounds[ri];
    for (let s = r.start; s < r.start + r.length; s++) {
      const p = g.below[s];
      if (p >= 0 && g.kind[p] === Kind.Rib && !has(p) && has(s)) set(p, s);
    }
  }
  // Anything left, from its neighbour round its round.
  for (const r of g.rounds) {
    for (let pass = 0; pass < 2; pass++)
      for (let k = 0; k < r.length; k++) {
        const s = r.start + k;
        if (has(s)) continue;
        const before = r.start + ((k - 1 + r.length) % r.length);
        const after = r.start + ((k + 1) % r.length);
        if (has(before)) set(s, before);
        else if (has(after)) set(s, after);
      }
  }
  return dir;
};
