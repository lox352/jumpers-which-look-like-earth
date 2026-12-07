import { cutTriangles, fromTheKnitting, inPlane } from "./conformal";
import { kernel } from "../kernel/site";
import { NotPositiveDefinite } from "../kernel/kernel";
import { type Garment, Kind, Piece } from "./garment";
import { transferShape } from "./transfer";

/*
 * Two projections read off the jumper as it hangs, in the jumper's frame -
 * x the front, y the wearer's left, z up.
 *
 * From the chest: each stitch's direction from the middle of the trunk,
 * level with the underarms - the hat's way, as if the wearer stood at the
 * middle of the Earth. The sleeves hang down beside the body, so each shows
 * the same places as the side of the body under it, drawn out along the arm.
 *
 * Evenly spread, the space site's (jumpers.whichlooklike.space,
 * src/sky/even.ts) on this site's knitting (see garment.ts), its sky the
 * Earth: equal areas of knitting, as the jumper hangs, hold equal areas of
 * sky, as nearly as they can while each patch keeps its shape. The yoke and body hold the whole sky; each sleeve, as in the
 * conformal projection, the sky beside it: the stretch the body's side
 * under it shows, carried on down the arm. A star near the side can be on
 * the jumper twice, on the body and on the sleeve.
 *
 * Worked out in Lambert's equal-area plane - longitude across, the sine of
 * the latitude up - where equal areas of plane are equal areas of sky.
 *
 * 1. From the knitting alone. Every round of the yoke and body is a line of
 *    latitude, its stitches spaced as the conformal map spaces them, each
 *    round as far below the last as gives every stitch the same share of
 *    the sky. The neck and hem openings are reckoned as discs. Each sleeve's
 *    rounds step down as the body's do.
 * 2. Fitted to the settled jumper, as-rigid-as-possible (Liu, Zhang, Xu,
 *    Gotsman and Gortler, 2008) at the even scale: every triangle of the
 *    knitting, as it hangs, pulled towards its own shape, turned as the map
 *    turns it there and sized to hold its even share of the sky. Each round
 *    of the fit finds those turns and then solves for the places that meet
 *    them best, all at once and exactly: the system is the same in every
 *    round, so it is factored once (kernel/src/solve.rs). The body is cut
 *    at the back marker, the longitude running on by a whole turn across
 *    it, and each sleeve down its underarm; a sleeve is joined to the yoke
 *    at the shoulder, not to the body under the arm.
 *
 * The sky per square cm is the whole sky over the settled yoke and body,
 * with the neck and hem openings as discs of their settled rounds' lengths.
 */

/** The direction of each of a jumper's stitches from a point, in the jumper's frame, from where they are in the world's (x the wearer's left, y up, z the front). */
export const fromPoint = (at: Float32Array, centre: readonly [number, number, number]): Float32Array => {
  const out = new Float32Array(at.length);
  for (let i = 0; i < at.length; i += 3) {
    const x = at[i] - centre[0];
    const y = at[i + 1] - centre[1];
    const z = at[i + 2] - centre[2];
    const l = Math.hypot(x, y, z) || 1;
    out[i] = z / l;
    out[i + 1] = x / l;
    out[i + 2] = y / l;
  }
  return out;
};

export interface EvenOptions {
  positions?: Float32Array;
  onProgress?: (fraction: number) => void;
  /** How many rounds of the fit: each finds every triangle's turn, then every stitch's place. */
  rounds?: number;
  /** The same jumper knitted at a coarse tension, to work the map out on and carry back, as conformal's `coarse`. */
  coarse?: Garment;
}

const ROUNDS = 30;
/** How hard each stitch is held to where 1 put it, against the fit: only enough to pin the map down. */
const PULL = 1e-3;
/**
 * How many times harder each stitch is held should rounding leave the system, with that pull, not positive definite -
 * not to be factored - as a thin enough triangle, its terms dwarfing the pull, might: none on any jumper yet. The map
 * is then held closer to where 1 put it, and laid all the same.
 */
const FIRMER = 1e3;

const isSleeve = (piece: number) => piece === Piece.SleeveLeft || piece === Piece.SleeveRight;

export const even = (g: Garment, options: EvenOptions = {}): Float32Array => {
  const positions = options.positions ?? g.position;
  if (options.coarse && options.coarse.count < g.count) {
    const coarse = options.coarse;
    const found = even(coarse, { ...options, coarse: undefined, positions: transferShape(coarse, g, positions) });
    // The Earth cut down each sleeve's underarm, where its rounds begin: nothing taken across it.
    const directions = transferShape(g, coarse, found, isSleeve);
    for (let s = 0; s < g.count; s++) {
      if (g.kind[s] === Kind.Rib) { directions[3 * s] = directions[3 * s + 1] = directions[3 * s + 2] = 0; continue; }
      const l = Math.hypot(directions[3 * s], directions[3 * s + 1], directions[3 * s + 2]) || 1;
      for (let k = 0; k < 3; k++) directions[3 * s + k] /= l;
    }
    return directions;
  }
  const p = positions;
  const n = g.count;
  const fabricRounds = (piece: number) => g.rounds.filter((r) => r.piece === piece && !r.rib);
  const yoke = fabricRounds(Piece.Yoke), body = fabricRounds(Piece.Body).filter((r) => !r.open);
  // The neck's opening is the yoke's first whole round, below the back neck's short rows.
  const opening = yoke.find((r) => !r.open)!;

  // 1: the longitudes as the conformal map starts them; the heights evenly by the stitch.
  const start = { lon: fromTheKnitting(g).lon, z: new Float64Array(n) };
  const disc = (stitches: number) => (stitches * g.stitchCm) ** 2 / (4 * Math.PI) / (g.stitchCm * g.rowCm);
  let total = disc(opening.length) + disc(body[body.length - 1].length);
  for (const r of [...yoke, ...body]) total += r.length;
  let above = disc(opening.length);
  for (const r of [...yoke, ...body]) {
    const z = 1 - (2 * (above + r.length / 2)) / total;
    for (let k = 0; k < r.length; k++) start.z[r.start + k] = z;
    above += r.length;
  }
  const divide = 1 - (2 * (disc(opening.length) + yoke.reduce((a, r) => a + r.length, 0))) / total;
  const step = (2 * g.counts.body) / total;
  for (const piece of [Piece.SleeveLeft, Piece.SleeveRight]) {
    fabricRounds(piece).forEach((r, j) => { for (let k = 0; k < r.length; k++) start.z[r.start + k] = divide - (j + 0.5) * step; });
  }
  options.onProgress?.(0.02);

  // The triangles, cut as the conformal fit cuts them, the longitude's whole turn across the back marker as offsets.
  const { tris, turns } = cutTriangles(g, start.lon);
  const T = tris.length / 3;

  // Each triangle in its own plane as it hangs: its corners' gradients, and its weight.
  const grad = new Float64Array(T * 6), weight = new Float64Array(T);
  const cell = g.stitchCm * g.rowCm;
  let fabricArea = 0;
  const flat = new Float64Array(8);
  for (let t = 0; t < T; t++) {
    inPlane(p, tris[3 * t], tris[3 * t + 1], tris[3 * t + 2], flat);
    const twice = flat[0], l1 = flat[1];
    if (twice < 1e-6 || l1 < 1e-6) continue;
    for (let j = 0; j < 3; j++) {
      // From the corner after it to the one after that.
      const a = 2 + 2 * ((j + 1) % 3), b = 2 + 2 * ((j + 2) % 3);
      grad[6 * t + 2 * j] = -(flat[b + 1] - flat[a + 1]) / twice;
      grad[6 * t + 2 * j + 1] = (flat[b] - flat[a]) / twice;
    }
    // A sliver weighs as a sixth of a stitch, or the fit leans on it.
    weight[t] = Math.max(twice / 2, cell / 6);
    if (!sleeveTriangle(g, tris, t)) fabricArea += twice / 2;
  }
  const perimeter = (r: { start: number; length: number; open?: boolean }) => {
    let l = 0;
    for (let k = 0; k < r.length; k++) {
      if (r.open && k === r.length - 1) continue;
      const a = r.start + k, b = r.start + ((k + 1) % r.length);
      l += Math.hypot(p[3 * b] - p[3 * a], p[3 * b + 1] - p[3 * a + 1], p[3 * b + 2] - p[3 * a + 2]);
    }
    return l;
  };
  const openings = (perimeter(opening) ** 2 + perimeter(body[body.length - 1]) ** 2) / (4 * Math.PI);
  const scale = Math.sqrt((4 * Math.PI) / (fabricArea + openings));

  // The system, the same for longitude and height: each triangle's gradient against its target, and the pull.
  const diag = new Float64Array(n);
  // Off the diagonal, each term by its row, in the order the triangles give them: counted, then laid out.
  const rowStart = new Int32Array(n + 1);
  for (let t = 0; t < T; t++) {
    if (!weight[t]) continue;
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) if (tris[3 * t + j] !== tris[3 * t + k]) rowStart[tris[3 * t + j] + 1]++;
  }
  for (let i = 0; i < n; i++) rowStart[i + 1] += rowStart[i];
  const at = rowStart.slice(0, n), termColumn = new Int32Array(rowStart[n]), term = new Float64Array(rowStart[n]);
  for (let t = 0; t < T; t++) {
    if (!weight[t]) continue;
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) {
      const w = weight[t] * (grad[6 * t + 2 * j] * grad[6 * t + 2 * k] + grad[6 * t + 2 * j + 1] * grad[6 * t + 2 * k + 1]);
      const a = tris[3 * t + j], b = tris[3 * t + k];
      if (a === b) diag[a] += w;
      else {
        termColumn[at[a]] = b;
        term[at[a]++] = w;
      }
    }
  }
  // Each row's terms in order of their columns, a column's in the order they came, and added up in that order.
  const col = new Int32Array(rowStart[n]), val = new Float64Array(rowStart[n]);
  let entries = 0;
  for (let i = 0; i < n; i++) {
    const first = rowStart[i], end = rowStart[i + 1];
    rowStart[i] = entries;
    for (let k = first + 1; k < end; k++) {
      const c = termColumn[k], w = term[k];
      let to = k;
      for (; to > first && termColumn[to - 1] > c; to--) {
        termColumn[to] = termColumn[to - 1];
        term[to] = term[to - 1];
      }
      termColumn[to] = c;
      term[to] = w;
    }
    for (let k = first; k < end; k++) {
      if (k === first || termColumn[k] !== termColumn[k - 1]) {
        col[entries] = termColumn[k];
        val[entries++] = 0;
      }
      val[entries - 1] += term[k];
    }
  }
  rowStart[n] = entries;
  const active = new Uint8Array(n);
  for (const s of tris) active[s] = 1;
  // Factored once by the kernel (kernel/src/solve.rs), its unknowns ordered by where the stitches hang: the same matrix
  // for the longitude and the height, in every round.
  const factored = (pull: number) => {
    const held = diag.slice();
    for (let s = 0; s < n; s++) if (active[s]) held[s] += pull;
    return kernel.symmetric(held, rowStart, col.subarray(0, entries), val.subarray(0, entries), active, p);
  };
  let pull = PULL * cell;
  let system: ReturnType<typeof factored>;
  try {
    system = factored(pull);
  } catch (e) {
    if (!(e instanceof NotPositiveDefinite)) throw e;
    pull *= FIRMER;
    system = factored(pull);
  }

  // How the map lays a triangle: the gradients of its longitude and height across it, to `J`.
  const J = new Float64Array(4);
  const jacobian = (lon: Float64Array, h: Float64Array, t: number) => {
    let a = 0, b = 0, c = 0, e = 0;
    for (let j = 0; j < 3; j++) {
      const s = tris[3 * t + j], gx = grad[6 * t + 2 * j], gy = grad[6 * t + 2 * j + 1];
      const l = lon[s] + turns[3 * t + j];
      a += l * gx; b += l * gy; c += h[s] * gx; e += h[s] * gy;
    }
    J[0] = a; J[1] = b; J[2] = c; J[3] = e;
  };
  // Which way round 1 lays the triangles, so the fit turns them and never flips them.
  let agree = 0;
  for (let t = 0; t < T; t++) if (weight[t]) { jacobian(start.lon, start.z, t); agree += J[0] * J[3] - J[1] * J[2] > 0 ? 1 : -1; }
  const sign = agree >= 0 ? 1 : -1;

  const lon = start.lon.slice(), h = start.z.slice();
  const rounds = options.rounds ?? ROUNDS;
  // What every round's right-hand sides start from: the pull, and the whole turn across the back marker, carried to the
  // right-hand side.
  const fixedL = new Float64Array(n), fixedH = new Float64Array(n);
  for (let s = 0; s < n; s++) if (active[s]) { fixedL[s] = pull * start.lon[s]; fixedH[s] = pull * start.z[s]; }
  for (let t = 0; t < T; t++) {
    const wt = weight[t];
    if (!wt) continue;
    for (let k = 0; k < 3; k++) {
      const o = turns[3 * t + k];
      if (!o) continue;
      for (let j = 0; j < 3; j++) fixedL[tris[3 * t + j]] -= wt * (grad[6 * t + 2 * j] * grad[6 * t + 2 * k] + grad[6 * t + 2 * j + 1] * grad[6 * t + 2 * k + 1]) * o;
    }
  }
  const bl = new Float64Array(n), bh = new Float64Array(n);
  // The system given back however the fit ends: it is in the kernel's memory, not the page's.
  try {
    for (let round = 0; round < rounds; round++) {
      bl.set(fixedL);
      bh.set(fixedH);
      for (let t = 0; t < T; t++) {
        const wt = weight[t];
        if (!wt) continue;
        jacobian(lon, h, t);
        // In the sky's own east and north at the triangle's latitude, the nearest turn to how the map lays it there, S, at
        // the even scale: its cosine and sine in proportion to S's trace, S0 + S3, and its skew, S2 - S1 (no turn where
        // both are 0).
        const zc = unfold((h[tris[3 * t]] + h[tris[3 * t + 1]] + h[tris[3 * t + 2]]) / 3);
        const cos = Math.max(0.08, Math.sqrt(Math.max(0, 1 - zc * zc)));
        const S0 = J[0] * cos, S1 = J[1] * cos, S2 = (J[2] / cos) * sign, S3 = (J[3] / cos) * sign;
        const trace = S0 + S3, skew = S2 - S1;
        let r = Math.sqrt(trace * trace + skew * skew);
        // Where the squares are too small or too large for a double, the slow way, that does not square them.
        if (!(r > 1e-150 && r < 1e150)) r = Math.hypot(trace, skew);
        const c = r ? (scale * trace) / r : scale, sn = r ? (scale * skew) / r : 0;
        // Back into the plane's longitude and height.
        const tl0 = c / cos, tl1 = -sn / cos, th0 = sn * cos * sign, th1 = c * cos * sign;
        for (let j = 0; j < 3; j++) {
          const s = tris[3 * t + j], gx = grad[6 * t + 2 * j], gy = grad[6 * t + 2 * j + 1];
          bl[s] += wt * (gx * tl0 + gy * tl1);
          bh[s] += wt * (gx * th0 + gy * th1);
        }
      }
      system.solveBoth(bl, lon, bh, h);
      options.onProgress?.(0.02 + (0.96 * (round + 1)) / rounds);
    }
  } finally {
    system.free();
  }

  // Onto the sphere; past a pole, over it to the other side.
  const directions = new Float32Array(n * 3);
  for (let s = 0; s < n; s++) {
    if (g.kind[s] === Kind.Rib) continue;
    let l = lon[s];
    if (Math.abs(h[s]) > 1) l += Math.PI;
    const y = Math.max(-1, Math.min(1, unfold(h[s])));
    const c = Math.sqrt(1 - y * y);
    // This site's frame: x the front, y the wearer's left, z up.
    directions[3 * s] = c * Math.cos(l);
    directions[3 * s + 1] = c * Math.sin(l);
    directions[3 * s + 2] = y;
  }
  options.onProgress?.(1);
  return directions;
};

/** A height past a pole, over it: as far down the other side. */
const unfold = (h: number) => (h > 1 ? 2 - h : h < -1 ? -2 - h : h);

const sleeveTriangle = (g: Garment, tris: Int32Array, t: number) =>
  isSleeve(g.piece[tris[3 * t]]) || isSleeve(g.piece[tris[3 * t + 1]]) || isSleeve(g.piece[tris[3 * t + 2]]);
