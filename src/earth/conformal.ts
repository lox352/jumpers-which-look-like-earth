import { type Garment, Kind, Piece } from "./garment";
import { transferShape } from "./transfer";

/*
 * The conformal projection, the space site's (jumpers.whichlooklike.space,
 * src/sky/conformal.ts) on this site's knitting (see garment.ts): each
 * stitch given a longitude and a latitude so that a small shape - a
 * coastline's corner, a country's outline - comes out as nearly as it can
 * the same shape on the jumper, as it hangs, as on the globe. Its sky is
 * the Earth here.
 *
 * A sleeve is a long, narrow tube, and no map of the sky onto one can show
 * each star once, keep every shape and spread the sky evenly: a tube's
 * conformal map is a Mercator chart, its sky crowded into the middle. So a
 * sleeve shows the sky beside it instead: the stretch the body's side under
 * it shows, carried on down the arm at the body's scale. A star near the
 * side can be on the jumper twice, on the body and on the sleeve.
 *
 * How:
 *
 * 1. From the knitting alone, as the hat site does it. Every round of the
 *    yoke and body is a line of latitude, its stitches spaced evenly from
 *    the middle of the front, the back marker at 180 degrees. Each round is
 *    as far below the last as a Mercator chart puts it - a round's height
 *    against its length - so a stitch's patch of sky is the stitch's shape.
 *    Below the divide the round is shorter: the front and back ease from
 *    the yoke's spacing to the body's over 8cm, and the cast-on under each
 *    arm takes up the rest. Each sleeve copies the body's side round for
 *    round at the body's scale, either side of the side's middle, cut down
 *    the underarm where its rounds start.
 * 2. Fitted to the settled jumper: every stitch's longitude and latitude
 *    moved, all at once, to wherever the settled shape's angles are kept
 *    best - a least-squares conformal map (Lévy, Petitjean, Ray and
 *    Maillot, 2002) over the knitting's triangles as they hang. Held to the
 *    knitting by two gentler pulls: each stitch towards where 1 put it,
 *    which keeps each sleeve its share of the sky (fitted freely, a sleeve
 *    shrinks to the width of the cast-on it meets at the armhole), and each
 *    round towards level, so the sleeves meet the yoke they are knitted
 *    from. The body is cut at the back marker, the longitude running on by
 *    a whole turn across it, and each sleeve down its underarm; a sleeve is
 *    joined to the yoke at the shoulder, not to the body under the arm.
 *    Solved by conjugate gradients on the least-squares problem, started
 *    from 1.
 * 3. Onto the sphere as a Mercator chart: the latitude from the fitted
 *    height by the Gudermannian, the equator halfway between the neck and
 *    the hem.
 */

export interface ConformalOptions {
  positions?: Float32Array;
  onProgress?: (fraction: number) => void;
  /** How closely the fit is solved: its gradient, squared, as a share of where it started. */
  tolerance?: number;
  /**
   * The same jumper knitted at a coarse tension, to work the map out on and
   * carry back: the map is smooth from stitch to stitch, so a quarter of
   * the stitches find it as well, in a fraction of the time.
   */
  coarse?: Garment;
}

export interface ConformalResult {
  directions: Float32Array;
  /** How many steps the fit's solve took. */
  iterations: number;
}

/** How hard each stitch is pulled towards its place from the knitting alone, against the fit to the settled shape. */
const TOWARD_KNITTING = 3;
/** How hard each round is pulled towards level. */
const LEVEL = 1;
/** Over how far below the divide the front and back ease from the yoke's spacing to the body's, in cm. */
const EASE_CM = 8;

const isSleeve = (piece: number) => piece === Piece.SleeveLeft || piece === Piece.SleeveRight;

/** The Gudermannian: a Mercator chart's height to latitude. */
const gd = (u: number) => Math.atan(Math.sinh(u));

/**
 * 1 above: each fabric stitch's longitude (radians, 0 at the middle of the
 * front, growing towards the wearer's left) and Mercator height u (growing
 * down from the neck), from the knitting alone.
 */
export const fromTheKnitting = (g: Garment) => {
  const lon = new Float64Array(g.count), u = new Float64Array(g.count);
  const bodyLength = g.counts.body * g.stitchCm;
  const height = new Float64Array(g.rounds.length).fill(NaN);
  let down = 0, divide = 0;
  for (const piece of [Piece.Yoke, Piece.Body]) {
    for (const r of g.rounds) {
      if (r.piece !== piece || r.rib || r.open) continue;
      down += (2 * Math.PI * g.rowCm) / (r.length * g.stitchCm);
      height[g.rounds.indexOf(r)] = down;
    }
    if (piece === Piece.Yoke) divide = down;
  }
  // The back neck's short rows, above the yoke's first round, a neck's round apart.
  const shortRows = g.rounds.filter((r) => r.open);
  shortRows.forEach((r, k) => {
    height[g.rounds.indexOf(r)] = ((k + 1 - shortRows.length) * 2 * Math.PI * g.rowCm) / (g.counts.neck * g.stitchCm);
  });
  for (const piece of [Piece.SleeveLeft, Piece.SleeveRight]) {
    let s = divide;
    for (const r of g.rounds) {
      if (r.piece !== piece || r.rib) continue;
      s += (2 * Math.PI * g.rowCm) / bodyLength;
      height[g.rounds.indexOf(r)] = s;
    }
  }

  const { back: B, underarm: U, sleeveTop: S, body: bodyCount } = g.counts;
  const half = B / 2, yokeCount = 2 * B + 2 * S;
  const bodyRounds = g.rounds.filter((r) => r.piece === Piece.Body && !r.rib && !r.open);
  // A body round's stitches from the back marker: half the back, an underarm, the front, an underarm, half the back.
  const bodyLon = (j: number, k: number) => {
    const t = Math.min(1, ((j + 0.5) * g.rowCm) / EASE_CM);
    const d = (1 - t) * ((2 * Math.PI) / yokeCount) + t * ((2 * Math.PI) / bodyCount);
    const under = (2 * Math.PI - 2 * B * d) / (2 * U);
    let at = -Math.PI, left = k;
    for (const [n, w] of [[half, d], [U, under], [B, d], [U, under], [half, d]]) {
      if (left < n) return at + (left + 0.5) * w;
      at += n * w;
      left -= n;
    }
    return at;
  };
  // The middle of the body's side under each sleeve, in stitches from the back marker, and which way round its rounds run against it: by lineage (garment.ts).
  const sideOf = (piece: number) => g.sleeves.get(piece)!.side;
  const way = new Map([...g.sleeves].map(([piece, { way }]) => [piece, way]));
  g.rounds.forEach((r, ri) => {
    if (r.rib) return;
    const j = r.piece === Piece.Body ? bodyRounds.indexOf(r) : -1;
    for (let k = 0; k < r.length; k++) {
      const s = r.start + k;
      u[s] = height[ri];
      if (isSleeve(r.piece)) {
        const centre = (2 * Math.PI * (sideOf(r.piece) - bodyCount / 2)) / bodyCount;
        lon[s] = centre + (way.get(r.piece)! * 2 * Math.PI * (k - r.length / 2)) / bodyCount;
      } else if (r.piece === Piece.Body) lon[s] = bodyLon(j, k);
      else if (r.open) lon[s] = 2 * Math.PI * ((((g.fraction[s] % 1) + 1) % 1) - 0.5);
      else lon[s] = (2 * Math.PI * (k - r.length / 2 + 0.5)) / r.length;
    }
  });
  return { lon, u };
};

/** The furthest along the round before that one stitch's triangles reach to the next stitch's. */
const FAN = 10;

/** The knitting's triangles, ribs left out: each round's stitches joined to the stitches of the round before that they were worked into. */
export const fabricTriangles = (g: Garment) => {
  const fabric = (i: number) => i >= 0 && g.kind[i] !== Kind.Rib;
  const tris: number[] = [];
  for (const round of g.rounds) {
    if (round.rib) continue;
    const n = round.length;
    for (let k = 0; k < n; k++) {
      if (round.open && k === n - 1) continue;
      const a = round.start + k, b = round.start + ((k + 1) % n);
      const c = g.below[a], d = g.below[b];
      if (!fabric(a) || !fabric(c) || !fabric(d) || g.round[c] !== g.round[d]) continue;
      const below = g.rounds[g.round[c]];
      const m = below.length;
      const ci = c - below.start, di = d - below.start;
      const forward = (di - ci + m) % m, backward = (ci - di + m) % m;
      const step = forward <= backward ? 1 : -1;
      const steps = Math.min(forward, backward);
      if (steps > FAN) continue;
      let j = ci;
      for (let s = 0; s < steps; s++) {
        const next = (j + step + m) % m;
        tris.push(a, below.start + j, below.start + next);
        j = next;
      }
      tris.push(a, d, b);
    }
  }
  return tris;
};

/** A sparse matrix by rows, for least squares. */
interface Rows { start: number[]; column: number[]; value: number[]; rhs: number[] }

const multiply = (r: Rows, x: Float64Array, out: Float64Array) => {
  const m = r.rhs.length;
  for (let i = 0; i < m; i++) {
    let s = 0;
    const end = i + 1 < m ? r.start[i + 1] : r.column.length;
    for (let k = r.start[i]; k < end; k++) s += r.value[k] * x[r.column[k]];
    out[i] = s;
  }
};
const multiplyTransposed = (r: Rows, y: Float64Array, out: Float64Array) => {
  out.fill(0);
  const m = r.rhs.length;
  for (let i = 0; i < m; i++) {
    const end = i + 1 < m ? r.start[i + 1] : r.column.length;
    for (let k = r.start[i]; k < end; k++) out[r.column[k]] += r.value[k] * y[i];
  }
};
const residual = (r: Rows, x: Float64Array) => {
  const y = new Float64Array(r.rhs.length);
  multiply(r, x, y);
  let e = 0;
  for (let i = 0; i < y.length; i++) e += (y[i] - r.rhs[i]) ** 2;
  return e;
};

export const conformal = (g: Garment, options: ConformalOptions = {}): ConformalResult => {
  const positions = options.positions ?? g.position;
  if (options.coarse && options.coarse.count < g.count) {
    const coarse = options.coarse;
    const found = conformal(coarse, { ...options, coarse: undefined, positions: transferShape(coarse, g, positions) });
    // The Earth cut down each sleeve's underarm, where its rounds begin: nothing taken across it.
    const directions = transferShape(g, coarse, found.directions, (piece) => piece === Piece.SleeveLeft || piece === Piece.SleeveRight);
    for (let s = 0; s < g.count; s++) {
      if (g.kind[s] === Kind.Rib) { directions[3 * s] = directions[3 * s + 1] = directions[3 * s + 2] = 0; continue; }
      const l = Math.hypot(directions[3 * s], directions[3 * s + 1], directions[3 * s + 2]) || 1;
      for (let k = 0; k < 3; k++) directions[3 * s + k] /= l;
    }
    return { directions, iterations: found.iterations };
  }

  const known = fromTheKnitting(g);
  options.onProgress?.(0.02);

  // Each stitch's place round its round, to find the sleeves' underarm cut.
  const along = new Float64Array(g.count);
  for (const r of g.rounds) for (let k = 0; k < r.length; k++) along[r.start + k] = k / r.length;
  // The triangles fitted: oriented as 1 lays them, with the longitude's whole turn across the back marker.
  const all = fabricTriangles(g);
  const tris: number[] = [], turns: number[] = [];
  for (let t = 0; t < all.length; t += 3) {
    const v = [all[t], all[t + 1], all[t + 2]];
    const sleeve = v.filter((s) => isSleeve(g.piece[s]));
    if (sleeve.length && v.some((s) => g.piece[s] === Piece.Body)) continue; // under the arm: cut
    if (sleeve.length) {
      const f = sleeve.map((s) => along[s]);
      if (Math.max(...f) - Math.min(...f) > 0.5) continue; // down the sleeve's underarm: cut
    }
    const turn = [0, 0, 0];
    const lons = v.filter((s) => !isSleeve(g.piece[s])).map((s) => known.lon[s]);
    if (lons.length && Math.max(...lons) - Math.min(...lons) > Math.PI) {
      v.forEach((s, i) => { if (!isSleeve(g.piece[s]) && known.lon[s] < 0) turn[i] = 2 * Math.PI; });
    }
    const L = v.map((s, i) => known.lon[s] + turn[i]), H = v.map((s) => known.u[s]);
    const area = (L[1] - L[0]) * (H[2] - H[0]) - (L[2] - L[0]) * (H[1] - H[0]);
    if (Math.abs(area) < 1e-12) continue;
    const order = area < 0 ? [0, 2, 1] : [0, 1, 2];
    for (const i of order) { tris.push(v[i]); turns.push(turn[i]); }
  }

  const fabric: number[] = [];
  const column = new Int32Array(g.count).fill(-1);
  for (let s = 0; s < g.count; s++) if (g.kind[s] !== Kind.Rib) { column[s] = fabric.length; fabric.push(s); }
  const n = 2 * fabric.length;
  const cell = Math.sqrt(g.stitchCm * g.rowCm);
  const radius = (g.counts.body * g.stitchCm) / (2 * Math.PI);

  // The conformal rows: in each triangle's own plane, the longitude and height's
  // Cauchy-Riemann equations, weighted by the triangle's size. `flip` says which way round the plane is laid.
  const conformalRows = (flip: number) => {
    const rows: Rows = { start: [], column: [], value: [], rhs: [] };
    const p = positions;
    for (let t = 0; t < tris.length; t += 3) {
      const v = [tris[t], tris[t + 1], tris[t + 2]];
      const q = v.map((s) => [p[3 * s], p[3 * s + 1], p[3 * s + 2]]);
      const e1 = [0, 1, 2].map((k) => q[1][k] - q[0][k]), e2 = [0, 1, 2].map((k) => q[2][k] - q[0][k]);
      const normal = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const twice = Math.hypot(...normal), l1 = Math.hypot(...e1);
      if (twice < 1e-9 || l1 < 1e-9) continue;
      const X = e1.map((x) => x / l1);
      const Y = [normal[1] * X[2] - normal[2] * X[1], normal[2] * X[0] - normal[0] * X[2], normal[0] * X[1] - normal[1] * X[0]].map((x) => x / twice);
      const flat = q.map((pt) => {
        const w = [0, 1, 2].map((k) => pt[k] - q[0][k]);
        return [w[0] * X[0] + w[1] * X[1] + w[2] * X[2], w[0] * Y[0] + w[1] * Y[1] + w[2] * Y[2]];
      });
      // A sliver - fabric crumpled edge-on as it hangs - counts as at least a third of a stitch's area, so it can't outweigh the rest.
      const size = Math.sqrt(Math.max(twice, (g.stitchCm * g.rowCm) / 3));
      const W = [0, 1, 2].map((j) => {
        const a = flat[(j + 2) % 3], b = flat[(j + 1) % 3];
        return [(a[0] - b[0]) / size, (flip * (a[1] - b[1])) / size];
      });
      // Real part: sum a lon - b u; imaginary: sum a u + b lon. The turns across the back marker go to the right-hand side.
      let re = 0, im = 0;
      rows.start.push(rows.column.length);
      for (let j = 0; j < 3; j++) {
        rows.column.push(2 * column[v[j]], 2 * column[v[j]] + 1);
        rows.value.push(W[j][0], -W[j][1]);
        re += W[j][0] * turns[t + j];
      }
      rows.rhs.push(-re);
      rows.start.push(rows.column.length);
      for (let j = 0; j < 3; j++) {
        rows.column.push(2 * column[v[j]] + 1, 2 * column[v[j]]);
        rows.value.push(W[j][0], W[j][1]);
        im += W[j][1] * turns[t + j];
      }
      rows.rhs.push(-im);
    }
    return rows;
  };
  const start = new Float64Array(n);
  fabric.forEach((s, i) => { start[2 * i] = known.lon[s]; start[2 * i + 1] = known.u[s]; });
  // Which way round: the one under which 1, near enough conformal by its making, fits well, not mirrored.
  let rows = conformalRows(1);
  const mirrored = conformalRows(-1);
  if (residual(mirrored, start) < residual(rows, start)) rows = mirrored;

  // Each round towards level; a sleeve's not across its underarm cut.
  const level = (Math.sqrt(LEVEL) * cell) / g.stitchCm;
  for (const r of g.rounds) {
    if (r.rib) continue;
    const last = isSleeve(r.piece) ? r.length - 1 : r.length;
    for (let k = 0; k < last; k++) {
      const a = r.start + k, b = r.start + ((k + 1) % r.length);
      rows.start.push(rows.column.length);
      rows.column.push(2 * column[b] + 1, 2 * column[a] + 1);
      rows.value.push(level, -level);
      rows.rhs.push(0);
    }
  }
  // Each stitch towards 1.
  const pull = (Math.sqrt(TOWARD_KNITTING) * cell) / radius;
  for (let i = 0; i < fabric.length; i++) {
    for (const x of [0, 1]) {
      rows.start.push(rows.column.length);
      rows.column.push(2 * i + x);
      rows.value.push(pull);
      rows.rhs.push(pull * start[2 * i + x]);
    }
  }

  // Conjugate gradients on the least-squares problem, each column scaled to unit length, started from 1.
  const norm = new Float64Array(n);
  for (let k = 0; k < rows.column.length; k++) norm[rows.column[k]] += rows.value[k] ** 2;
  const scale = norm.map((v) => 1 / Math.sqrt(v || 1));
  for (let k = 0; k < rows.column.length; k++) rows.value[k] *= scale[rows.column[k]];
  const x = start.map((v, i) => v / scale[i]);
  const m = rows.rhs.length;
  const r = new Float64Array(m), q = new Float64Array(m), s = new Float64Array(n);
  multiply(rows, x, r);
  for (let i = 0; i < m; i++) r[i] = rows.rhs[i] - r[i];
  multiplyTransposed(rows, r, s);
  const dir = s.slice();
  let gamma = 0;
  for (let i = 0; i < n; i++) gamma += s[i] * s[i];
  const gamma0 = gamma, tolerance = options.tolerance ?? 1e-12;
  let iterations = 0;
  for (; iterations < 20000 && gamma > tolerance * gamma0; iterations++) {
    multiply(rows, dir, q);
    let qq = 0;
    for (let i = 0; i < m; i++) qq += q[i] * q[i];
    const alpha = gamma / qq;
    for (let i = 0; i < n; i++) x[i] += alpha * dir[i];
    for (let i = 0; i < m; i++) r[i] -= alpha * q[i];
    multiplyTransposed(rows, r, s);
    let next = 0;
    for (let i = 0; i < n; i++) next += s[i] * s[i];
    const beta = next / gamma;
    gamma = next;
    for (let i = 0; i < n; i++) dir[i] = s[i] + beta * dir[i];
    if (iterations % 50 === 0) options.onProgress?.(0.02 + 0.96 * Math.min(1, Math.log(gamma0 / gamma) / Math.log(1 / tolerance)));
  }

  // 3 above.
  const lon = new Float64Array(g.count), u = new Float64Array(g.count);
  fabric.forEach((st, i) => { lon[st] = x[2 * i] * scale[2 * i]; u[st] = x[2 * i + 1] * scale[2 * i + 1]; });
  const meanHeight = (piece: number, first: boolean) => {
    const rs = g.rounds.filter((x) => x.piece === piece && !x.rib);
    const rr = first ? rs[0] : rs[rs.length - 1];
    let a = 0;
    for (let k = 0; k < rr.length; k++) a += u[rr.start + k] / rr.length;
    return a;
  };
  const equator = (meanHeight(Piece.Yoke, true) + meanHeight(Piece.Body, false)) / 2;
  const directions = new Float32Array(g.count * 3);
  for (const st of fabric) {
    const lat = gd(equator - u[st]);
    // This site's frame: x the front, y the wearer's left, z up.
    directions[3 * st] = Math.cos(lat) * Math.cos(lon[st]);
    directions[3 * st + 1] = Math.cos(lat) * Math.sin(lon[st]);
    directions[3 * st + 2] = Math.sin(lat);
  }
  options.onProgress?.(1);
  return { directions, iterations };
};
