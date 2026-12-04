import type { Knitting } from "../knitting/pattern/knitting";
import { isFabric, worksInto } from "../knitting/pattern/Stitch";

/*
 * Two projections read off the jumper as it hangs on a body, rather than off
 * the fabric (fabric.ts's, the site's own). Both give a direction a fabric
 * stitch in the jumper's frame - x the front, y the wearer's left, z up.
 *
 * - From the chest: each stitch's direction from the middle of the trunk,
 *   level with the underarms - the hat's way, as if the wearer stood at the
 *   middle of the Earth. A jumper is not round: the sleeves hang down beside
 *   the body, so each sleeve shows the same places as the side of the body
 *   under it, drawn out along the arm.
 * - Evenly spread: the jumper blown up like a balloon until it fills the
 *   sphere, so that every place on the Earth lands on one place on the
 *   jumper and equal areas of knitting hold equal areas of the Earth -
 *   countries their true sizes, against each other, where the conformal map
 *   keeps their shapes. Worked out by letting a coarse net of stitches,
 *   evenly spaced over the knitting and tied to their neighbours in it,
 *   spread over the sphere - ties pulling like springs, every point pushing
 *   every other away - and carrying each stitch smoothly along with the
 *   points of the net round it. The space site's (jumpers.whichlooklike.space),
 *   on this site's knitting.
 */

/** The knitting as a net of fabric stitches, by their place in the fabric: each one's neighbours, and its openings. */
export interface Net {
  n: number;
  /** Each stitch's neighbours - either side along its round, the ones it is worked into and the ones worked into it - as start, next. */
  start: Int32Array;
  next: Int32Array;
  /** How far each neighbour is, in cm: a stitch's width along a round, a round's height up a column. */
  length: Float32Array;
  /** The rounds, short rows too, each its stitches in order. */
  rounds: Int32Array[];
  /** The stitches round each opening: the neck, the hem, each cuff. */
  openings: Int32Array[];
  stitchCm: number;
  rowCm: number;
}

/** The net of a knitting's fabric stitches, given each stitch id's place in the fabric (-1 for a step) and the tension. */
export const netOf = (knitting: Pick<Knitting, "stitches" | "rounds" | "roundPieces" | "roundKinds">, index: ArrayLike<number>, n: number, stitchCm: number, rowCm: number): Net => {
  const { stitches, rounds, roundPieces, roundKinds } = knitting;
  const lists: number[][] = Array.from({ length: n }, () => []);
  const lengths: number[][] = Array.from({ length: n }, () => []);
  const link = (a: number, b: number, cm: number) => {
    if (a < 0 || b < 0 || a === b) return;
    lists[a].push(b);
    lengths[a].push(cm);
    lists[b].push(a);
    lengths[b].push(cm);
  };
  const fabricRounds: Int32Array[] = [];
  const lastOf = new Map<string, number>();
  let first = -1;
  rounds.forEach((round, r) => {
    const fab = Int32Array.from(round.filter((id) => isFabric(stitches[id])).map((id) => index[id]));
    if (!fab.length) return;
    fabricRounds.push(fab);
    if (first < 0) first = fabricRounds.length - 1;
    const closed = (roundKinds[r] ?? "round") === "round";
    for (let k = 0; k + 1 < fab.length; k++) link(fab[k], fab[k + 1], stitchCm);
    if (closed && fab.length > 2) link(fab[fab.length - 1], fab[0], stitchCm);
    for (const id of round) {
      if (!isFabric(stitches[id])) continue;
      for (const p of worksInto(stitches[id])) if (index[p] >= 0) link(index[id], index[p], rowCm);
    }
    lastOf.set(roundPieces[r], fabricRounds.length - 1);
  });
  const start = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) start[i + 1] = start[i] + lists[i].length;
  const next = new Int32Array(start[n]);
  const length = new Float32Array(start[n]);
  for (let i = 0; i < n; i++) {
    next.set(lists[i], start[i]);
    length.set(lengths[i], start[i]);
  }
  // The neck is the first round; the hem and the cuffs the last of their pieces.
  const openings = [fabricRounds[first], ...[...lastOf].filter(([piece]) => piece !== "yoke").map(([, r]) => fabricRounds[r])];
  return { n, start, next, length, rounds: fabricRounds, openings, stitchCm, rowCm };
};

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

/** A binary heap of (distance, stitch), nearest first. */
class Queue {
  private d: number[] = [];
  private s: number[] = [];
  get size() {
    return this.d.length;
  }
  push(distance: number, stitch: number) {
    const { d, s } = this;
    let k = d.length;
    d.push(distance);
    s.push(stitch);
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (d[p] <= d[k]) break;
      [d[p], d[k]] = [d[k], d[p]];
      [s[p], s[k]] = [s[k], s[p]];
      k = p;
    }
  }
  pop(): [number, number] {
    const { d, s } = this;
    const top: [number, number] = [d[0], s[0]];
    const ld = d.pop()!;
    const ls = s.pop()!;
    if (d.length) {
      d[0] = ld;
      s[0] = ls;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1;
        const r = l + 1;
        let m = k;
        if (l < d.length && d[l] < d[m]) m = l;
        if (r < d.length && d[r] < d[m]) m = r;
        if (m === k) break;
        [d[m], d[k]] = [d[k], d[m]];
        [s[m], s[k]] = [s[k], s[m]];
        k = m;
      }
    }
    return top;
  }
}

const normaliseAt = (x: Float64Array, k: number) => {
  const l = Math.hypot(x[3 * k], x[3 * k + 1], x[3 * k + 2]) || 1;
  x[3 * k] /= l;
  x[3 * k + 1] /= l;
  x[3 * k + 2] /= l;
};

export interface EvenOptions {
  nodes?: number;
  iterations?: number;
  onProgress?: (fraction: number) => void;
}

/** The even projection: each stitch's direction, three numbers a stitch, starting from `start` (from the chest). */
export const even = (net: Net, start: Float32Array, options: EvenOptions = {}): Float32Array => {
  const want = options.nodes ?? 1100;
  const iterations = options.iterations ?? 360;
  const { n: count, stitchCm, rowCm } = net;

  // The net: stitches on an even, staggered grid over the knitting itself - so many rounds apart, and so many
  // stitches apart along a round, as make the same distance in the fabric each way.
  const spacing = Math.sqrt((count * stitchCm * rowCm) / want);
  const everyRounds = Math.max(1, Math.round(spacing / rowCm));
  const everyStitches = Math.max(1, Math.round(spacing / stitchCm));
  const nodeStitch: number[] = [];
  let row = 0;
  net.rounds.forEach((round, r) => {
    if (r % everyRounds !== 0) return;
    const offset = row++ % 2 ? Math.floor(everyStitches / 2) : 0;
    for (let k = offset; k < round.length; k += everyStitches) nodeStitch.push(round[k]);
  });
  const n = nodeStitch.length;

  // Each stitch belongs to the node nearest it through the knitting; nodes whose stitches meet are tied.
  const owner = new Int32Array(count).fill(-1);
  const reached = new Float64Array(count).fill(Infinity);
  const queue = new Queue();
  nodeStitch.forEach((s, k) => {
    owner[s] = k;
    reached[s] = 0;
    queue.push(0, s);
  });
  while (queue.size) {
    const [d, s] = queue.pop();
    if (d > reached[s]) continue;
    for (let e = net.start[s]; e < net.start[s + 1]; e++) {
      const t = net.next[e];
      const dt = d + net.length[e];
      if (dt < reached[t]) {
        reached[t] = dt;
        owner[t] = owner[s];
        queue.push(dt, t);
      }
    }
  }
  const tied = new Set<number>();
  for (let s = 0; s < count; s++) {
    if (owner[s] < 0) continue;
    for (let e = net.start[s]; e < net.start[s + 1]; e++) {
      const a = owner[s];
      const b = owner[net.next[e]];
      if (b >= 0 && a !== b) tied.add(a < b ? a * n + b : b * n + a);
    }
  }
  const edges: (readonly [number, number])[] = [...tied].map((key) => [Math.floor(key / n), key % n] as const);

  // The knitting is open at the neck, the hem and the cuffs. Left open, the nodes round each opening, pulled
  // from one side only, would stretch it over a great part of the globe. Each opening is closed by one more
  // node, tied to every node round its edge: the edge draws in to as many nodes' spacing as it has nodes, and
  // the Earth inside it, which falls in the opening, is about as much as the opening's own area would hold.
  const openings = net.openings.map((edge) => new Set([...edge].map((s) => owner[s]).filter((k) => k >= 0)));
  const N = n + openings.length;
  const x = new Float64Array(N * 3);
  nodeStitch.forEach((s, k) => x.set([start[3 * s], start[3 * s + 1], start[3 * s + 2]], 3 * k));
  openings.forEach((edge, h) => {
    const c = n + h;
    for (const k of edge) {
      edges.push([k, c]);
      for (let a = 0; a < 3; a++) x[3 * c + a] += x[3 * k + a];
    }
    normaliseAt(x, c);
  });
  // A gentle spread to begin from, so no two nodes start on top of each other.
  for (let k = 0; k < N; k++) {
    const jitter = 1e-3 * Math.sin(k * 12.9898);
    x[3 * k] += jitter;
    x[3 * k + 1] -= jitter;
    normaliseAt(x, k);
  }

  // Fruchterman-Reingold on the sphere: spacing K is what N points evenly spread would have.
  const K = Math.sqrt((4 * Math.PI) / N);
  const force = new Float64Array(N * 3);
  for (let it = 0; it < iterations; it++) {
    force.fill(0);
    for (let a = 0; a < N; a++) {
      const ax = x[3 * a];
      const ay = x[3 * a + 1];
      const az = x[3 * a + 2];
      for (let b = a + 1; b < N; b++) {
        const dx = ax - x[3 * b];
        const dy = ay - x[3 * b + 1];
        const dz = az - x[3 * b + 2];
        const f = (K * K) / (dx * dx + dy * dy + dz * dz + 1e-9);
        force[3 * a] += dx * f;
        force[3 * a + 1] += dy * f;
        force[3 * a + 2] += dz * f;
        force[3 * b] -= dx * f;
        force[3 * b + 1] -= dy * f;
        force[3 * b + 2] -= dz * f;
      }
    }
    for (const [a, b] of edges) {
      const dx = x[3 * b] - x[3 * a];
      const dy = x[3 * b + 1] - x[3 * a + 1];
      const dz = x[3 * b + 2] - x[3 * a + 2];
      const f = (Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9) / K;
      force[3 * a] += dx * f;
      force[3 * a + 1] += dy * f;
      force[3 * a + 2] += dz * f;
      force[3 * b] -= dx * f;
      force[3 * b + 1] -= dy * f;
      force[3 * b + 2] -= dz * f;
    }
    const temperature = 0.08 * K * (1 - it / iterations) + 0.004 * K;
    for (let k = 0; k < N; k++) {
      let fx = force[3 * k];
      let fy = force[3 * k + 1];
      let fz = force[3 * k + 2];
      // Only the part along the sphere moves a point.
      const radial = fx * x[3 * k] + fy * x[3 * k + 1] + fz * x[3 * k + 2];
      fx -= radial * x[3 * k];
      fy -= radial * x[3 * k + 1];
      fz -= radial * x[3 * k + 2];
      const f = Math.hypot(fx, fy, fz) || 1;
      const step = Math.min(f, temperature) / f;
      x[3 * k] += fx * step;
      x[3 * k + 1] += fy * step;
      x[3 * k + 2] += fz * step;
      normaliseAt(x, k);
    }
    if (options.onProgress && it % 20 === 0) options.onProgress((0.9 * it) / iterations);
  }

  // The spread has no reason to keep the jumper's frame: turn it back, as nearly as a rotation can, onto
  // where it started, so that the neck is still up and the chest still forward.
  alignTo(x, nodeStitch.map((s) => [start[3 * s], start[3 * s + 1], start[3 * s + 2]] as const));

  // Every stitch follows the net smoothly: each node reaches out through the knitting to twice the net's
  // spacing, its pull fading to nothing there, and a stitch looks the way of the nodes that reach it, weighted.
  const reach = 2 * spacing;
  const sum = new Float64Array(count * 3);
  const weight = new Float64Array(count);
  const seen = new Float64Array(count).fill(Infinity);
  const touched: number[] = [];
  for (let k = 0; k < n; k++) {
    const s0 = nodeStitch[k];
    seen[s0] = 0;
    touched.push(s0);
    queue.push(0, s0);
    while (queue.size) {
      const [d, s] = queue.pop();
      if (d > seen[s]) continue;
      const u = d / reach;
      const w = (1 - u * u) ** 2;
      for (let a = 0; a < 3; a++) sum[3 * s + a] += w * x[3 * k + a];
      weight[s] += w;
      for (let e = net.start[s]; e < net.start[s + 1]; e++) {
        const t = net.next[e];
        const dt = d + net.length[e];
        if (dt < reach && dt < seen[t]) {
          if (seen[t] === Infinity) touched.push(t);
          seen[t] = dt;
          queue.push(dt, t);
        }
      }
    }
    for (const s of touched) seen[s] = Infinity;
    touched.length = 0;
  }

  const out = new Float32Array(count * 3);
  for (let s = 0; s < count; s++) {
    let [vx, vy, vz] = [sum[3 * s], sum[3 * s + 1], sum[3 * s + 2]];
    if (!weight[s]) {
      // Nothing near enough through the knitting: the node it belongs to, or where it started.
      const k = owner[s];
      [vx, vy, vz] = k >= 0 ? [x[3 * k], x[3 * k + 1], x[3 * k + 2]] : [start[3 * s], start[3 * s + 1], start[3 * s + 2]];
    }
    const len = Math.hypot(vx, vy, vz) || 1;
    out[3 * s] = vx / len;
    out[3 * s + 1] = vy / len;
    out[3 * s + 2] = vz / len;
  }
  options.onProgress?.(1);
  return out;
};

type M3 = number[];
const det3 = (m: M3) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
const inverseTranspose = (m: M3): M3 => {
  const d = det3(m);
  return [
    (m[4] * m[8] - m[5] * m[7]) / d,
    -(m[3] * m[8] - m[5] * m[6]) / d,
    (m[3] * m[7] - m[4] * m[6]) / d,
    -(m[1] * m[8] - m[2] * m[7]) / d,
    (m[0] * m[8] - m[2] * m[6]) / d,
    -(m[0] * m[7] - m[1] * m[6]) / d,
    (m[1] * m[5] - m[2] * m[4]) / d,
    -(m[0] * m[5] - m[2] * m[3]) / d,
    (m[0] * m[4] - m[1] * m[3]) / d,
  ];
};

/**
 * Turns the points so they lie as near their targets as a rotation allows: the rotation part of
 * sum(target x point), by Newton's iteration for the polar decomposition. A spread that came out
 * mirrored is mirrored back first, or every map on it would read backwards.
 */
export const alignTo = (x: Float64Array, targets: (readonly [number, number, number])[]) => {
  const n = targets.length;
  const covariance = (): M3 => {
    const h = new Array(9).fill(0);
    for (let k = 0; k < n; k++) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) h[3 * i + j] += targets[k][i] * x[3 * k + j];
    return h;
  };
  let h = covariance();
  if (det3(h) < 0) {
    for (let k = 0; k < x.length / 3; k++) x[3 * k] = -x[3 * k];
    h = covariance();
  }
  let r = h.map((v) => v / n);
  for (let it = 0; it < 30; it++) {
    const t = inverseTranspose(r);
    r = r.map((v, i) => (v + t[i]) / 2);
  }
  for (let k = 0; k < x.length / 3; k++) {
    const p = [x[3 * k], x[3 * k + 1], x[3 * k + 2]];
    for (let i = 0; i < 3; i++) x[3 * k + i] = r[3 * i] * p[0] + r[3 * i + 1] * p[1] + r[3 * i + 2] * p[2];
  }
};
