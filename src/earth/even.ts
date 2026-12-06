import { fabricTriangles, fromTheKnitting } from "./conformal";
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
 *    them best, all at once, by conjugate gradients. The body is cut at the
 *    back marker, the longitude running on by a whole turn across it, and
 *    each sleeve down its underarm; a sleeve is joined to the yoke at the
 *    shoulder, not to the body under the arm.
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
/** Conjugate gradient steps in each round's solve, for each of longitude and height. */
const STEPS = 60;
/** How hard each stitch is held to where 1 put it, against the fit: only enough to pin the map down. */
const PULL = 1e-3;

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
  const along = new Float64Array(n);
  for (const r of g.rounds) for (let k = 0; k < r.length; k++) along[r.start + k] = k / r.length;
  const all = fabricTriangles(g);
  const tris: number[] = [], turns: number[] = [];
  for (let t = 0; t < all.length; t += 3) {
    const v = [all[t], all[t + 1], all[t + 2]];
    const sleeve = v.filter((s) => isSleeve(g.piece[s]));
    if (sleeve.length && v.some((s) => g.piece[s] === Piece.Body)) continue;
    if (sleeve.length) { const f = sleeve.map((s) => along[s]); if (Math.max(...f) - Math.min(...f) > 0.5) continue; }
    const turn = [0, 0, 0];
    const lons = v.filter((s) => !isSleeve(g.piece[s])).map((s) => start.lon[s]);
    if (lons.length && Math.max(...lons) - Math.min(...lons) > Math.PI) v.forEach((s, i) => { if (!isSleeve(g.piece[s]) && start.lon[s] < 0) turn[i] = 2 * Math.PI; });
    tris.push(...v); turns.push(...turn);
  }
  const T = tris.length / 3;

  // Each triangle in its own plane as it hangs: its corners' gradients, and its weight.
  const grad = new Float64Array(T * 6), weight = new Float64Array(T);
  const cell = g.stitchCm * g.rowCm;
  let fabricArea = 0;
  for (let t = 0; t < T; t++) {
    const q = [0, 1, 2].map((j) => { const s = tris[3 * t + j]; return [p[3 * s], p[3 * s + 1], p[3 * s + 2]]; });
    const e1 = [0, 1, 2].map((k) => q[1][k] - q[0][k]), e2 = [0, 1, 2].map((k) => q[2][k] - q[0][k]);
    const nn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const twice = Math.hypot(...nn), l1 = Math.hypot(...e1);
    if (twice < 1e-6 || l1 < 1e-6) continue;
    const X = e1.map((x) => x / l1);
    const Y = [nn[1] * X[2] - nn[2] * X[1], nn[2] * X[0] - nn[0] * X[2], nn[0] * X[1] - nn[1] * X[0]].map((x) => x / twice);
    const xy = q.map((pt) => { const w = [0, 1, 2].map((k) => pt[k] - q[0][k]); return [w[0] * X[0] + w[1] * X[1] + w[2] * X[2], w[0] * Y[0] + w[1] * Y[1] + w[2] * Y[2]]; });
    for (let j = 0; j < 3; j++) {
      const a = xy[(j + 1) % 3], b = xy[(j + 2) % 3];
      grad[6 * t + 2 * j] = -(b[1] - a[1]) / twice;
      grad[6 * t + 2 * j + 1] = (b[0] - a[0]) / twice;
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
  const pull = PULL * cell;
  const diag = new Float64Array(n);
  const off = new Map<number, number>();
  for (let t = 0; t < T; t++) {
    if (!weight[t]) continue;
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) {
      const w = weight[t] * (grad[6 * t + 2 * j] * grad[6 * t + 2 * k] + grad[6 * t + 2 * j + 1] * grad[6 * t + 2 * k + 1]);
      const a = tris[3 * t + j], b = tris[3 * t + k];
      if (a === b) diag[a] += w;
      else off.set(a * n + b, (off.get(a * n + b) ?? 0) + w);
    }
  }
  const active = new Uint8Array(n);
  for (const s of tris) active[s] = 1;
  for (let s = 0; s < n; s++) if (active[s]) diag[s] += pull;
  const rowStart = new Int32Array(n + 1);
  const entries = [...off.entries()].sort((x, y) => x[0] - y[0]);
  for (const [k] of entries) rowStart[Math.floor(k / n) + 1]++;
  for (let i = 0; i < n; i++) rowStart[i + 1] += rowStart[i];
  const col = Int32Array.from(entries, ([k]) => k % n), val = Float64Array.from(entries, ([, w]) => w);
  const multiply = (x: Float64Array, out: Float64Array) => {
    for (let i = 0; i < n; i++) {
      let s = diag[i] * x[i];
      for (let k = rowStart[i]; k < rowStart[i + 1]; k++) s += val[k] * x[col[k]];
      out[i] = s;
    }
  };
  const r = new Float64Array(n), z = new Float64Array(n), q = new Float64Array(n), d = new Float64Array(n);
  const solve = (b: Float64Array, x: Float64Array) => {
    multiply(x, q);
    let rz = 0;
    for (let i = 0; i < n; i++) {
      r[i] = active[i] ? b[i] - q[i] : 0;
      z[i] = active[i] ? r[i] / diag[i] : 0;
      d[i] = z[i];
      rz += r[i] * z[i];
    }
    for (let it = 0; it < STEPS && rz > 0; it++) {
      multiply(d, q);
      let dq = 0;
      for (let i = 0; i < n; i++) if (active[i]) dq += d[i] * q[i];
      if (dq <= 0) break;
      const a = rz / dq;
      let next = 0;
      for (let i = 0; i < n; i++) {
        if (!active[i]) continue;
        x[i] += a * d[i]; r[i] -= a * q[i];
        z[i] = r[i] / diag[i];
        next += r[i] * z[i];
      }
      const beta = next / rz;
      rz = next;
      for (let i = 0; i < n; i++) d[i] = z[i] + beta * d[i];
    }
  };

  // How the map lays a triangle: the gradients of its longitude and height across it.
  const jacobian = (lon: Float64Array, h: Float64Array, t: number) => {
    let a = 0, b = 0, c = 0, e = 0;
    for (let j = 0; j < 3; j++) {
      const s = tris[3 * t + j], gx = grad[6 * t + 2 * j], gy = grad[6 * t + 2 * j + 1];
      const l = lon[s] + turns[3 * t + j];
      a += l * gx; b += l * gy; c += h[s] * gx; e += h[s] * gy;
    }
    return [a, b, c, e];
  };
  // Which way round 1 lays the triangles, so the fit turns them and never flips them.
  let agree = 0;
  for (let t = 0; t < T; t++) if (weight[t]) { const J = jacobian(start.lon, start.z, t); agree += J[0] * J[3] - J[1] * J[2] > 0 ? 1 : -1; }
  const sign = agree >= 0 ? 1 : -1;

  const lon = start.lon.slice(), h = start.z.slice();
  const rounds = options.rounds ?? ROUNDS;
  const bl = new Float64Array(n), bh = new Float64Array(n);
  for (let round = 0; round < rounds; round++) {
    for (let s = 0; s < n; s++) { bl[s] = active[s] ? pull * start.lon[s] : 0; bh[s] = active[s] ? pull * start.z[s] : 0; }
    for (let t = 0; t < T; t++) {
      if (!weight[t]) continue;
      const J = jacobian(lon, h, t);
      // In the sky's own east and north at the triangle's latitude, the nearest turn to how the map lays it, at the even scale.
      const zc = unfold((h[tris[3 * t]] + h[tris[3 * t + 1]] + h[tris[3 * t + 2]]) / 3);
      const cos = Math.max(0.08, Math.sqrt(Math.max(0, 1 - zc * zc)));
      const S = [J[0] * cos, J[1] * cos, (J[2] / cos) * sign, (J[3] / cos) * sign];
      const angle = Math.atan2(S[2] - S[1], S[0] + S[3]);
      const c = scale * Math.cos(angle), sn = scale * Math.sin(angle);
      // Back into the plane's longitude and height.
      const tl = [c / cos, -sn / cos], th = [sn * cos * sign, c * cos * sign];
      for (let j = 0; j < 3; j++) {
        const s = tris[3 * t + j], gx = grad[6 * t + 2 * j], gy = grad[6 * t + 2 * j + 1];
        bl[s] += weight[t] * (gx * tl[0] + gy * tl[1]);
        bh[s] += weight[t] * (gx * th[0] + gy * th[1]);
        // The whole turn across the back marker, carried to the right-hand side.
        for (let k = 0; k < 3; k++) {
          const o = turns[3 * t + k];
          if (o) bl[s] -= weight[t] * (gx * grad[6 * t + 2 * k] + gy * grad[6 * t + 2 * k + 1]) * o;
        }
      }
    }
    solve(bl, lon);
    solve(bh, h);
    options.onProgress?.(0.02 + (0.96 * (round + 1)) / rounds);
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

const sleeveTriangle = (g: Garment, tris: number[], t: number) =>
  isSleeve(g.piece[tris[3 * t]]) || isSleeve(g.piece[tris[3 * t + 1]]) || isSleeve(g.piece[tris[3 * t + 2]]);
