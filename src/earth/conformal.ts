import type { Rows } from "../kernel/kernel";
import { kernel } from "../kernel/site";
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
 *    Solved in the kernel (kernel/src/solve.rs), by conjugate gradients on
 *    its normal equations, preconditioned by SSOR, started from 1.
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
/** A round's steps from each stitch to the next round it: a sleeve's not across its underarm cut. */
const stepsRound = (r: { piece: number; length: number }) => (isSleeve(r.piece) ? Math.max(0, r.length - 1) : r.length);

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

/**
 * The knitting's triangles as the fitted maps take them (fabricTriangles), cut where the Earth is cut: none under the
 * arm, where a sleeve meets the body, nor down a sleeve's underarm, where its rounds begin. With each corner's whole
 * turn of longitude across the back marker: 2 pi where a triangle spans it, at its corners whose longitude by the
 * knitting alone, `lon`, is short of it.
 */
export const cutTriangles = (g: Garment, lon: Float64Array) => {
  // Each stitch's place round its round, to find the sleeves' underarm cut.
  const along = new Float64Array(g.count);
  for (const r of g.rounds) for (let k = 0; k < r.length; k++) along[r.start + k] = k / r.length;
  const all = fabricTriangles(g);
  const tris = new Int32Array(all.length), turns = new Float64Array(all.length);
  let kept = 0;
  for (let t = 0; t < all.length; t += 3) {
    let sleeves = 0, body = false, low = Infinity, high = -Infinity, west = Infinity, east = -Infinity;
    for (let i = 0; i < 3; i++) {
      const s = all[t + i];
      if (isSleeve(g.piece[s])) {
        sleeves++;
        low = Math.min(low, along[s]);
        high = Math.max(high, along[s]);
      } else {
        if (g.piece[s] === Piece.Body) body = true;
        west = Math.min(west, lon[s]);
        east = Math.max(east, lon[s]);
      }
    }
    if (sleeves && body) continue; // under the arm: cut
    if (sleeves && high - low > 0.5) continue; // down the sleeve's underarm: cut
    const across = sleeves < 3 && east - west > Math.PI;
    for (let i = 0; i < 3; i++) {
      const s = all[t + i];
      tris[kept + i] = s;
      turns[kept + i] = across && !isSleeve(g.piece[s]) && lon[s] < 0 ? 2 * Math.PI : 0;
    }
    kept += 3;
  }
  return { tris: tris.subarray(0, kept), turns: turns.subarray(0, kept) };
};

/**
 * A triangle of the knitting in its own plane, as it hangs: its corners `a`, `b` and `c` of `positions` laid with the
 * first at the origin and the second along x. Written to `out`: twice its area, the length of its first side, then
 * each corner's x and y. Each fitted map's measure of a triangle's shape.
 */
export const inPlane = (positions: Float32Array, a: number, b: number, c: number, out: Float64Array) => {
  const p = positions;
  const q0x = p[3 * a], q0y = p[3 * a + 1], q0z = p[3 * a + 2];
  const e1x = p[3 * b] - q0x, e1y = p[3 * b + 1] - q0y, e1z = p[3 * b + 2] - q0z;
  const e2x = p[3 * c] - q0x, e2y = p[3 * c + 1] - q0y, e2z = p[3 * c + 2] - q0z;
  const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
  const twice = Math.hypot(nx, ny, nz), l1 = Math.hypot(e1x, e1y, e1z);
  const Xx = e1x / l1, Xy = e1y / l1, Xz = e1z / l1;
  const Yx = (ny * Xz - nz * Xy) / twice, Yy = (nz * Xx - nx * Xz) / twice, Yz = (nx * Xy - ny * Xx) / twice;
  // The first corner from itself, as the others are: nought, signed as they would make it.
  const w0x = q0x - q0x, w0y = q0y - q0y, w0z = q0z - q0z;
  out[0] = twice;
  out[1] = l1;
  out[2] = w0x * Xx + w0y * Xy + w0z * Xz;
  out[3] = w0x * Yx + w0y * Yy + w0z * Yz;
  out[4] = e1x * Xx + e1y * Xy + e1z * Xz;
  out[5] = e1x * Yx + e1y * Yy + e1z * Yz;
  out[6] = e2x * Xx + e2y * Xy + e2z * Xz;
  out[7] = e2x * Yx + e2y * Yy + e2z * Yz;
};

/** A least-squares system, laid out a row at a time with room to spare: `m` rows and `entries` entries so far. */
interface Laying { start: Uint32Array; column: Uint32Array; value: Float64Array; rhs: Float64Array; m: number; entries: number }

const laying = (rows: number, entries: number): Laying => ({
  start: new Uint32Array(rows),
  column: new Uint32Array(entries),
  value: new Float64Array(entries),
  rhs: new Float64Array(rows),
  m: 0,
  entries: 0,
});

/** The rows laid so far, as the kernel reads them: an error, not some of them, where there was not room for them all. */
const laid = (r: Laying): Rows => {
  if (r.m > r.rhs.length || r.entries > r.value.length) throw new Error(`room for ${r.rhs.length} rows and ${r.value.length} entries, ${r.m} and ${r.entries} laid`);
  return { start: r.start.subarray(0, r.m), column: r.column.subarray(0, r.entries), value: r.value.subarray(0, r.entries), rhs: r.rhs.subarray(0, r.m) };
};

const multiply = (r: Rows, x: Float64Array, out: Float64Array) => {
  const m = r.rhs.length;
  for (let i = 0; i < m; i++) {
    let s = 0;
    const end = i + 1 < m ? r.start[i + 1] : r.column.length;
    for (let k = r.start[i]; k < end; k++) s += r.value[k] * x[r.column[k]];
    out[i] = s;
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

  // The triangles fitted, cut as cutTriangles cuts them: oriented as 1 lays them, and none that 1 lays flat.
  const cut = cutTriangles(g, known.lon);
  const tris = new Int32Array(cut.tris.length), turns = new Float64Array(cut.tris.length);
  let kept = 0;
  for (let t = 0; t < cut.tris.length; t += 3) {
    const a = cut.tris[t], b = cut.tris[t + 1], c = cut.tris[t + 2];
    const L0 = known.lon[a] + cut.turns[t], L1 = known.lon[b] + cut.turns[t + 1], L2 = known.lon[c] + cut.turns[t + 2];
    const H0 = known.u[a], H1 = known.u[b], H2 = known.u[c];
    const area = (L1 - L0) * (H2 - H0) - (L2 - L0) * (H1 - H0);
    if (Math.abs(area) < 1e-12) continue;
    // Its second and third corners the other way round where 1 lays it the other way round.
    const swap = area < 0;
    tris[kept] = a;
    tris[kept + 1] = swap ? c : b;
    tris[kept + 2] = swap ? b : c;
    turns[kept] = cut.turns[t];
    turns[kept + 1] = cut.turns[swap ? t + 2 : t + 1];
    turns[kept + 2] = cut.turns[swap ? t + 1 : t + 2];
    kept += 3;
  }

  const fabric: number[] = [];
  const column = new Int32Array(g.count).fill(-1);
  for (let s = 0; s < g.count; s++) if (g.kind[s] !== Kind.Rib) { column[s] = fabric.length; fabric.push(s); }
  const n = 2 * fabric.length;
  const cell = Math.sqrt(g.stitchCm * g.rowCm);
  const radius = (g.counts.body * g.stitchCm) / (2 * Math.PI);
  // Room for every row: two for each triangle, one for each stitch's step round its round, and one for each unknown.
  let steps = 0;
  for (const r of g.rounds) if (!r.rib) steps += stepsRound(r);
  const most = (2 * kept) / 3 + steps + n;
  const mostEntries = 4 * kept + 2 * steps + n;

  // The conformal rows: in each triangle's own plane, the longitude and height's
  // Cauchy-Riemann equations, weighted by the triangle's size. `flip` says which way round the plane is laid.
  const flat = new Float64Array(8);
  const conformalRows = (flip: number) => {
    const rows = laying(most, mostEntries);
    // A sliver - fabric crumpled edge-on as it hangs - counts as at least a third of a stitch's area, so it can't outweigh the rest.
    const least = (g.stitchCm * g.rowCm) / 3;
    for (let t = 0; t < kept; t += 3) {
      inPlane(positions, tris[t], tris[t + 1], tris[t + 2], flat);
      const twice = flat[0], l1 = flat[1];
      if (twice < 1e-9 || l1 < 1e-9) continue;
      const size = Math.sqrt(Math.max(twice, least));
      // Real part: sum a lon - b u; imaginary: sum a u + b lon. The turns across the back marker go to the right-hand side.
      let re = 0, im = 0;
      rows.start[rows.m] = rows.entries;
      for (let j = 0; j < 3; j++) {
        // Corner j's a and b: the corners after it, the one after next less the next.
        const next = 2 + 2 * ((j + 1) % 3), after = 2 + 2 * ((j + 2) % 3);
        const a = (flat[after] - flat[next]) / size, b = (flip * (flat[after + 1] - flat[next + 1])) / size;
        const s = column[tris[t + j]];
        rows.column[rows.entries] = 2 * s;
        rows.column[rows.entries + 1] = 2 * s + 1;
        rows.value[rows.entries] = a;
        rows.value[rows.entries + 1] = -b;
        rows.entries += 2;
        re += a * turns[t + j];
      }
      rows.rhs[rows.m++] = -re;
      rows.start[rows.m] = rows.entries;
      for (let j = 0; j < 3; j++) {
        const next = 2 + 2 * ((j + 1) % 3), after = 2 + 2 * ((j + 2) % 3);
        const a = (flat[after] - flat[next]) / size, b = (flip * (flat[after + 1] - flat[next + 1])) / size;
        const s = column[tris[t + j]];
        rows.column[rows.entries] = 2 * s + 1;
        rows.column[rows.entries + 1] = 2 * s;
        rows.value[rows.entries] = a;
        rows.value[rows.entries + 1] = b;
        rows.entries += 2;
        im += b * turns[t + j];
      }
      rows.rhs[rows.m++] = -im;
    }
    return rows;
  };
  const start = new Float64Array(n);
  fabric.forEach((s, i) => { start[2 * i] = known.lon[s]; start[2 * i + 1] = known.u[s]; });
  // Which way round: the one under which 1, near enough conformal by its making, fits well, not mirrored.
  let rows = conformalRows(1);
  const mirrored = conformalRows(-1);
  if (residual(laid(mirrored), start) < residual(laid(rows), start)) rows = mirrored;

  // Each round towards level; a sleeve's not across its underarm cut.
  const level = (Math.sqrt(LEVEL) * cell) / g.stitchCm;
  for (const r of g.rounds) {
    if (r.rib) continue;
    const last = stepsRound(r);
    for (let k = 0; k < last; k++) {
      const a = r.start + k, b = r.start + ((k + 1) % r.length);
      rows.start[rows.m] = rows.entries;
      rows.column[rows.entries] = 2 * column[b] + 1;
      rows.column[rows.entries + 1] = 2 * column[a] + 1;
      rows.value[rows.entries] = level;
      rows.value[rows.entries + 1] = -level;
      rows.entries += 2;
      rows.rhs[rows.m++] = 0;
    }
  }
  // Each stitch towards 1.
  const pull = (Math.sqrt(TOWARD_KNITTING) * cell) / radius;
  for (let i = 0; i < n; i++) {
    rows.start[rows.m] = rows.entries;
    rows.column[rows.entries] = i;
    rows.value[rows.entries++] = pull;
    rows.rhs[rows.m++] = pull * start[i];
  }

  // Each column scaled to unit length, started from 1.
  const entries = rows.entries;
  const norm = new Float64Array(n);
  for (let k = 0; k < entries; k++) norm[rows.column[k]] += rows.value[k] ** 2;
  const scale = norm.map((v) => 1 / Math.sqrt(v || 1));
  for (let k = 0; k < entries; k++) rows.value[k] *= scale[rows.column[k]];
  const x = start.map((v, i) => v / scale[i]);
  // Solved by the kernel (kernel/src/solve.rs), how far it has got said every ten steps.
  const tolerance = options.tolerance ?? 1e-12;
  const iterations = kernel.leastSquares(laid(rows), x, tolerance, 20000, 10, (gamma, gamma0) =>
    options.onProgress?.(0.02 + 0.96 * Math.min(1, Math.log(gamma0 / gamma) / Math.log(1 / tolerance))),
  );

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
