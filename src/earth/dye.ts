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

const isLand = (y: number) => y !== Yarn.Ocean;

/**
 * The same, kept to Fair Isle's two yarns a round.
 *
 * The desert is knitted as land: with four yarns to choose two from, the
 * sand took the desert belts' rounds from the green and broke up the
 * continents, so it is left out, and the choice is among sea, land and ice.
 * Each round's ground is its commonest yarn. Its pattern yarn is the
 * commonest of the others over that round and the three either side of it, so
 * that it changes in bands rather than flickering from round to round; and
 * every stitch in neither takes whichever of the two is its own kind - land
 * for land, sea for sea. On the Earth that comes out as bands: ice round the
 * poles, and land and sea between.
 */
export const twoARound = (fabric: Pick<Fabric, "round" | "rounds">, yarns: Uint8Array, out = new Uint8Array(yarns.length)): Uint8Array => {
  const R = fabric.rounds;
  const as = (y: number) => (y === Yarn.Desert ? Yarn.Land : y);
  const counts = new Int32Array(R * 4);
  for (let i = 0; i < yarns.length; i++) counts[fabric.round[i] * 4 + as(yarns[i])]++;
  const ground = new Int8Array(R).fill(-1);
  const figure = new Int8Array(R).fill(-1);
  for (let r = 0; r < R; r++) {
    let best = -1;
    for (let c = 0; c < 4; c++) if (counts[r * 4 + c] > 0 && (best < 0 || counts[r * 4 + c] > counts[r * 4 + best])) best = c;
    ground[r] = best;
  }
  for (let r = 0; r < R; r++) {
    if (ground[r] < 0) continue;
    const near = [0, 0, 0, 0];
    for (let q = Math.max(0, r - 3); q <= Math.min(R - 1, r + 3); q++) for (let c = 0; c < 4; c++) near[c] += counts[q * 4 + c] * (q === r ? 4 : 1);
    let best = -1;
    for (let c = 0; c < 4; c++) if (c !== ground[r] && counts[r * 4 + c] > 0 && (best < 0 || near[c] > near[best])) best = c;
    figure[r] = best;
  }
  for (let i = 0; i < yarns.length; i++) {
    const r = fabric.round[i];
    const y = as(yarns[i]);
    const g = ground[r];
    const f = figure[r];
    out[i] = y === g || y === f ? y : f >= 0 && isLand(y) === isLand(f) ? f : g;
  }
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
