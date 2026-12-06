import type { Fabric } from "./fabric";
import { HEIGHT, WIDTH, Yarn } from "./globe";
import type { Mat3 } from "./rotation";

/**
 * Each stitch's yarn, for the Earth turned by M: the point of the Earth under
 * each stitch's direction, looked up in the globe. Fast enough to run every
 * frame of a drag - a hundred thousand stitches in a few milliseconds - so
 * the jumper follows the globe as it turns.
 */
export const dye = (fabric: Pick<Fabric, "dir" | "ids">, m: Mat3, cells: Uint8Array, out = new Uint8Array(fabric.ids.length)): Uint8Array => {
  const d = fabric.dir;
  const toRow = HEIGHT / Math.PI;
  const toCol = WIDTH / (2 * Math.PI);
  for (let i = 0, n = fabric.ids.length; i < n; i++) {
    const x = d[i * 3];
    const y = d[i * 3 + 1];
    const z = d[i * 3 + 2];
    const ex = m[0] * x + m[1] * y + m[2] * z;
    const ey = m[3] * x + m[4] * y + m[5] * z;
    const ez = m[6] * x + m[7] * y + m[8] * z;
    let row = Math.floor((Math.PI / 2 - Math.asin(ez > 1 ? 1 : ez < -1 ? -1 : ez)) * toRow);
    if (row >= HEIGHT) row = HEIGHT - 1;
    let col = Math.floor((Math.atan2(ey, ex) + Math.PI) * toCol);
    if (col >= WIDTH) col -= WIDTH;
    out[i] = cells[row * WIDTH + col];
  }
  return out;
};

/** Which stitches touch which: each stitch's next along its round, and the one it is worked into, -1 for none; and its rib, -1 for none. */
export interface Links {
  next: Int32Array;
  below: Int32Array;
  rib: Int32Array;
}

/**
 * How much worse it is to knit land as ice than ice as land: Antarctica is
 * given up for a continent on its rounds, and only a scrap of land - an
 * island off it - goes to the ice.
 */
const LAND_AS_ICE = 8;

/**
 * The same, kept to Fair Isle's two yarns a round, and every patch of the
 * Earth in one yarn.
 *
 * The desert is knitted as land: with four yarns to choose two from, the
 * sand took the desert belts' rounds from the green and broke up the
 * continents, so it is left out, and the choice is among sea, land and ice.
 *
 * Choosing each round's two by itself striped whatever crossed a round that
 * chose differently: the Cape knitted white where Antarctica, round the back,
 * shared its rounds. So the jumper is taken a patch at a time - each run of
 * one yarn, stitch touching stitch along the rounds and up them - and a patch
 * changes yarn whole or not at all. Where a round has all three, one of its
 * yarns goes, every patch of it in the round: the ice to land, mostly, as
 * Antarctica turns green where a continent is level with it; the land to ice
 * where that costs less, counting a stitch of land as LAND_AS_ICE of ice - an
 * island in the ice; or a lake, never the open sea, to land. A patch, once
 * changed, is not turned to ice again, so it ends. Each rib is a patch of its
 * own, its yarn as oneYarnARib gave it.
 */
export const twoARound = (fabric: Pick<Fabric, "round" | "rounds">, yarns: Uint8Array, links: Links, out = new Uint8Array(yarns.length)): Uint8Array => {
  const N = yarns.length;
  const R = fabric.rounds;
  const as = (y: number) => (y === Yarn.Desert ? Yarn.Land : y);
  const { next, below, rib } = links;

  // The patches: stitches of a yarn touching along the round or up it, a rib never joined to what is not.
  const parent = new Int32Array(N);
  for (let i = 0; i < N; i++) parent[i] = i;
  const find = (i: number) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const join = (i: number, j: number) => {
    if (j < 0 || as(yarns[i]) !== as(yarns[j]) || rib[i] !== rib[j]) return;
    const [a, b] = [find(i), find(j)];
    if (a !== b) parent[a < b ? b : a] = a < b ? a : b;
  };
  for (let i = 0; i < N; i++) {
    join(i, next[i]);
    join(i, below[i]);
  }
  const patchOf = new Int32Array(N);
  const ofRoot = new Int32Array(N).fill(-1);
  let P = 0;
  for (let i = 0; i < N; i++) {
    const root = find(i);
    if (ofRoot[root] < 0) ofRoot[root] = P++;
    patchOf[i] = ofRoot[root];
  }
  const colour = new Uint8Array(P);
  const size = new Int32Array(P);
  const fixed = new Uint8Array(P);
  for (let i = 0; i < N; i++) {
    colour[patchOf[i]] = as(yarns[i]);
    size[patchOf[i]]++;
    if (rib[i] >= 0) fixed[patchOf[i]] = 1;
  }
  // The open sea, which never changes: the biggest patch of it.
  let sea = -1;
  for (let p = 0; p < P; p++) if (colour[p] === Yarn.Ocean && (sea < 0 || size[p] > size[sea])) sea = p;

  // Each patch's rounds and its stitches in each (its pairs, from patchPairs[p]), and each round's patches.
  const byPatch = new Int32Array(P + 1);
  for (let i = 0; i < N; i++) byPatch[patchOf[i] + 1]++;
  for (let p = 0; p < P; p++) byPatch[p + 1] += byPatch[p];
  const order = new Int32Array(N);
  const fill = byPatch.slice(0, P);
  for (let i = 0; i < N; i++) order[fill[patchOf[i]]++] = i;
  const seen = new Int32Array(R).fill(-1);
  const inRound = new Int32Array(N);
  const pairPatch = new Int32Array(N);
  const pairCount = new Int32Array(N);
  const patchPairs = new Int32Array(P + 1);
  const byRound = new Int32Array(R + 1);
  let pairs = 0;
  for (let p = 0; p < P; p++) {
    patchPairs[p] = pairs;
    for (let k = byPatch[p]; k < byPatch[p + 1]; k++) {
      const r = fabric.round[order[k]];
      if (seen[r] < 0) {
        seen[r] = pairs;
        pairPatch[pairs] = p;
        inRound[pairs++] = r;
        byRound[r + 1]++;
      }
      pairCount[seen[r]]++;
    }
    for (let k = byPatch[p]; k < byPatch[p + 1]; k++) seen[fabric.round[order[k]]] = -1;
  }
  patchPairs[P] = pairs;
  for (let r = 0; r < R; r++) byRound[r + 1] += byRound[r];
  const roundPatch = new Int32Array(pairs);
  const placed = byRound.slice(0, R);
  for (let k = 0; k < pairs; k++) roundPatch[placed[inRound[k]]++] = pairPatch[k];

  const counts = new Int32Array(R * 3);
  for (let k = 0; k < pairs; k++) counts[inRound[k] * 3 + colour[pairPatch[k]]] += pairCount[k];
  const three = (r: number) => counts[r * 3] > 0 && counts[r * 3 + 1] > 0 && counts[r * 3 + 2] > 0;

  const changed = new Uint8Array(P);
  const queue: number[] = [];
  const queued = new Uint8Array(R);
  for (let r = 0; r < R; r++)
    if (three(r)) {
      queue.push(r);
      queued[r] = 1;
    }
  const recolour = (p: number, c: number) => {
    for (let k = patchPairs[p]; k < patchPairs[p + 1]; k++) {
      const r = inRound[k];
      counts[r * 3 + colour[p]] -= pairCount[k];
      counts[r * 3 + c] += pairCount[k];
      if (!queued[r] && three(r)) {
        queue.push(r);
        queued[r] = 1;
      }
    }
    colour[p] = c;
    changed[p] = 1;
  };
  // What it costs to turn every patch of a yarn in a round to another, or Infinity where one may not be.
  const cost = (r: number, from: number, to: number) => {
    let total = 0;
    for (let k = byRound[r]; k < byRound[r + 1]; k++) {
      const p = roundPatch[k];
      if (colour[p] !== from) continue;
      if (fixed[p] || p === sea || (to === Yarn.Ice && changed[p])) return Infinity;
      total += size[p] * (from === Yarn.Land && to === Yarn.Ice ? LAND_AS_ICE : 1);
    }
    return total;
  };
  for (let q = 0; q < queue.length; q++) {
    const r = queue[q];
    queued[r] = 0;
    if (!three(r)) continue;
    const ways = [
      [Yarn.Ice, Yarn.Land],
      [Yarn.Land, Yarn.Ice],
      [Yarn.Ocean, Yarn.Land],
    ] as const;
    let best = -1;
    let least = Infinity;
    ways.forEach(([from, to], w) => {
      const c = cost(r, from, to);
      if (c < least) [best, least] = [w, c];
    });
    if (best < 0) continue;
    const [from, to] = ways[best];
    for (let k = byRound[r]; k < byRound[r + 1]; k++) if (colour[roundPatch[k]] === from) recolour(roundPatch[k], to);
  }
  for (let i = 0; i < N; i++) out[i] = colour[patchOf[i]];
  return out;
};

/** How many rounds want more than two yarns, and how many stitches keeping to two changes. */
export const yarnStats = (fabric: Pick<Fabric, "round" | "rounds">, raw: Uint8Array, kept?: Uint8Array) => {
  const R = fabric.rounds;
  const seen = new Uint8Array(R);
  const rounds = new Uint8Array(R);
  for (let i = 0; i < raw.length; i++) {
    seen[fabric.round[i]] |= 1 << raw[i];
    rounds[fabric.round[i]] = 1;
  }
  let many = 0;
  let total = 0;
  for (let r = 0; r < R; r++) {
    if (!rounds[r]) continue;
    total++;
    let bits = seen[r];
    let k = 0;
    while (bits) {
      k += bits & 1;
      bits >>= 1;
    }
    if (k > 2) many++;
  }
  let changed = 0;
  if (kept) for (let i = 0; i < raw.length; i++) if (kept[i] !== raw[i]) changed++;
  return { rounds: total, manyYarnRounds: many, changed };
};

/**
 * Each rib - the neck's, the hem's, each cuff's - in one yarn: the one the
 * Earth puts under most of it. `groups` gives each stitch's rib, or -1 for a
 * stitch in none, which keeps its own. `holes`, if given, are what the ribs
 * take their yarn from besides (see ribHoles), each point's yarn and rib: a
 * rib with a hole takes the yarn commonest over the two, each counting for
 * half - so the hem of an Earth with its ice cap is the ice's, though the ice
 * only just reaches the rib round it - and a rib `alone` the yarn commonest
 * over its points alone: the neck, from the Arctic circle's cap.
 */
export const oneYarnARib = (
  yarns: Uint8Array,
  groups: Int32Array,
  out = new Uint8Array(yarns.length),
  holes?: { yarns: Uint8Array; groups: Int32Array; alone?: Uint8Array },
): Uint8Array => {
  let n = 0;
  for (let i = 0; i < groups.length; i++) n = Math.max(n, groups[i] + 1);
  const counts = new Float64Array(n * 4);
  for (let i = 0; i < yarns.length; i++) if (groups[i] >= 0) counts[groups[i] * 4 + yarns[i]]++;
  if (holes) {
    const hole = new Float64Array(n * 4);
    for (let i = 0; i < holes.yarns.length; i++) if (holes.groups[i] >= 0 && holes.groups[i] < n) hole[holes.groups[i] * 4 + holes.yarns[i]]++;
    for (let g = 0; g < n; g++) {
      const total = (a: Float64Array) => a[g * 4] + a[g * 4 + 1] + a[g * 4 + 2] + a[g * 4 + 3];
      const [r, h] = [total(counts), total(hole)];
      if (h > 0 && holes.alone?.[g]) for (let y = 0; y < 4; y++) counts[g * 4 + y] = hole[g * 4 + y];
      else if (r > 0 && h > 0) for (let y = 0; y < 4; y++) counts[g * 4 + y] = counts[g * 4 + y] / r + hole[g * 4 + y] / h;
    }
  }
  const modal = new Uint8Array(n);
  for (let g = 0; g < n; g++) {
    let best = 0;
    for (let y = 1; y < 4; y++) if (counts[g * 4 + y] > counts[g * 4 + best]) best = y;
    modal[g] = best;
  }
  for (let i = 0; i < yarns.length; i++) out[i] = groups[i] >= 0 ? modal[groups[i]] : yarns[i];
  return out;
};
