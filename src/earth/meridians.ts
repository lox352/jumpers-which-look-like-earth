import type { Knitting } from "../knitting/pattern/knitting";
import { isFabric, worksInto } from "../knitting/pattern/Stitch";
import { adjacentStitchDistance } from "../knitting/constants";
import { sizes, type Construction } from "../design/grade";
import hangs from "./hangs.json";

/**
 * Latitudes laid down the jumper so that shapes keep true: a conformal map,
 * measured on the jumper as it hangs when worn.
 *
 * - The yoke is the northern hemisphere, the dividing round its equator.
 *   Going up a column, the Mercator ordinate grows by the distance climbed
 *   over the radius of the round - its length over the turn of longitude it
 *   covers. On a cone that is Lambert's conformal conic: the neck comes where
 *   it comes, around 70 degrees north.
 * - The body and each sleeve are the southern hemisphere, each round's radius
 *   its length over the longitudes it covers. Mercator never reaches the
 *   pole, so it is scaled to reach 65 south a few centimetres above the hem
 *   or cuff, and the rib and the rounds above it go on to the pole evenly:
 *   Antarctica all the way round every edge.
 * - "As it hangs": the distances up the columns and round the rounds are the
 *   fabric's, as knitted, times how much longer or shorter the jumper of that
 *   construction and size came out where it hung on a body (a Hang, made by
 *   experiments/settle). Without one, the fabric's own.
 */

/** How a jumper hangs, as ratios of its worn lengths to its knitted ones, at evenly spaced places down each piece. */
export interface Hang {
  /** Up the columns of the yoke, by place from the neck (rows) and longitude from -180 (columns). */
  yokeRise: number[][];
  /** Round each round of the yoke, by place from the neck. */
  yokeRound: number[];
  bodyRise: number[];
  bodyRound: number[];
  /** Both sleeves alike. */
  sleeveRise: number[];
  sleeveRound: number[];
}

/** How a construction hangs at a size - or, if that size was never settled, at the nearest that was. */
export const hangFor = (construction: Construction, size: string): Hang | undefined => {
  const settled = (hangs as Record<string, Record<string, Hang>>)[construction] ?? {};
  const order = sizes.map((one) => one.id);
  const at = order.indexOf(size);
  const near = Object.keys(settled).sort((a, b) => Math.abs(order.indexOf(a) - at) - Math.abs(order.indexOf(b) - at))[0];
  return near === undefined ? undefined : settled[near];
};

const D = Math.PI / 180;
/** The Gudermannian: the latitude a Mercator ordinate stands for, in degrees. */
const gd = (m: number) => (2 * Math.atan(Math.exp(m)) - Math.PI / 2) / D;
const mercator = (latDeg: number) => Math.log(Math.tan(Math.PI / 4 + (latDeg * D) / 2));
const wrap180 = (d: number) => d - 360 * Math.round(d / 360);

/** The latitude at which the ice begins, and how far above the end of a piece. */
export const ICE = 65;
const iceCm = (piece: string) => (piece === "body" ? 6 : 5);

/** A table's value at a place from 0 to 1, between its entries. */
export const along = (table: number[], t: number): number => {
  const x = Math.max(0, Math.min(1, t)) * (table.length - 1);
  const i = Math.min(table.length - 2, Math.floor(x));
  const f = x - i;
  return table[i] * (1 - f) + table[i + 1] * f;
};
/** A table's value at a place down it and a longitude round it. */
export const alongAround = (table: number[][], t: number, lon: number): number => {
  const n = table[0].length;
  const x = ((wrap180(lon) + 180) / 360) * n - 0.5;
  const i = Math.floor(x);
  const f = x - i;
  const col = (j: number) => along(table.map((row) => row[((j % n) + n) % n]), t);
  return col(i) * (1 - f) + col(i + 1) * f;
};

/**
 * Each stitch's latitude, in degrees, by stitch id (NaN for steps), given each
 * fabric stitch's longitude and the centimetres in one of the knitting's units.
 */
export const latitudes = (k: Knitting, lonOf: (id: number) => number, cmPerUnit: number, hang?: Hang): Float64Array => {
  const { stitches, rounds, roundPieces, roundKinds, roundHeight } = k;
  const fab = rounds.map((round) => round.filter((id) => isFabric(stitches[id])));
  const lastYoke = roundPieces.lastIndexOf("yoke");

  // Where each round is in its piece, from 0 at its first round to 1 at its last.
  const place = new Float64Array(rounds.length);
  const byPiece = new Map<string, number[]>();
  rounds.forEach((_, r) => {
    if (!fab[r].length) return;
    const piece = roundPieces[r];
    byPiece.set(piece, [...(byPiece.get(piece) ?? []), r]);
  });
  byPiece.forEach((list) => list.forEach((r, i) => (place[r] = list.length > 1 ? i / (list.length - 1) : 0)));
  const kind = (r: number) => (roundPieces[r] === "yoke" ? "yoke" : roundPieces[r] === "body" ? "body" : "sleeve");
  const roundRatio = (r: number) => {
    if (!hang) return 1;
    const which = kind(r);
    return along(which === "yoke" ? hang.yokeRound : which === "body" ? hang.bodyRound : hang.sleeveRound, place[r]);
  };
  const riseRatio = (r: number, lon: number) => {
    if (!hang) return 1;
    const which = kind(r);
    if (which === "yoke") return alongAround(hang.yokeRise, place[r], lon);
    return along(which === "body" ? hang.bodyRise : hang.sleeveRise, place[r]);
  };

  // Each round's radius: its length over the turn of longitude it covers - a short row, its last whole round's.
  const lengthOf = (r: number) => fab[r].reduce((a, id) => a + (stitches[id].width ?? adjacentStitchDistance), 0) * cmPerUnit;
  const spanOf = (r: number): number => {
    if (roundPieces[r] === "yoke") return 2 * Math.PI;
    const lons = fab[r].map(lonOf);
    const steps = lons.map((l, i) => Math.abs(wrap180(lons[(i + 1) % lons.length] - l)));
    const typical = [...steps].sort((a, b) => a - b)[Math.floor(steps.length / 2)];
    return steps.filter((d) => d < typical * 5).reduce((a, b) => a + b, 0) * D;
  };
  const radius = new Float64Array(rounds.length);
  let lastWhole = 0;
  rounds.forEach((_, r) => {
    if (!fab[r].length) return;
    if ((roundKinds[r] ?? "round") === "round") lastWhole = r;
    radius[r] = (lengthOf(lastWhole) * roundRatio(lastWhole)) / spanOf(lastWhole);
  });
  // How far up a column from its round to the one it is worked into.
  const rise = (id: number, r: number) => (stitches[id].rise ?? roundHeight) * cmPerUnit * riseRatio(r, lonOf(id));

  // The yoke: the Mercator ordinate down every column from the neck.
  const m = new Float64Array(stitches.length).fill(NaN);
  const lat = new Float64Array(stitches.length).fill(NaN);
  for (let r = 0; r <= lastYoke; r++) {
    for (const id of fab[r]) {
      const parents = worksInto(stitches[id]).filter((p) => Number.isFinite(m[p]));
      if (parents.length) m[id] = parents.reduce((a, p) => a + m[p], 0) / parents.length + rise(id, r) / radius[r];
    }
    fillBetween(fab[r], m);
  }
  // The divide's ordinate at each longitude - deeper at the back, for its short rows - is the equator.
  const edge = fab[lastYoke].map((id) => ({ lon: lonOf(id), m: m[id] })).sort((a, b) => a.lon - b.lon);
  const edgeAt = (lon: number) => {
    let hi = edge.findIndex((e) => e.lon >= lon);
    if (hi < 0) hi = 0;
    const lo = (hi - 1 + edge.length) % edge.length;
    const span = (edge[hi].lon - edge[lo].lon + 360) % 360 || 1;
    const t = Math.min(1, ((lon - edge[lo].lon + 360) % 360) / span);
    return edge[lo].m * (1 - t) + edge[hi].m * t;
  };
  for (let r = 0; r <= lastYoke; r++) {
    for (const id of fab[r]) lat[id] = gd(edgeAt(lonOf(id)) - m[id]);
    easeAlong(fab[r], lat, (roundKinds[r] ?? "round") === "round");
  }

  // Each piece below: Mercator down from the equator at its first round, scaled to reach the ice above its end.
  byPiece.forEach((list, piece) => {
    if (piece === "yoke") return;
    const ord: number[] = [];
    const len: number[] = [];
    let sum = 0;
    let cm = 0;
    for (const r of list) {
      const step = fab[r].reduce((a, id) => a + rise(id, r), 0) / fab[r].length;
      ord.push(sum + step / radius[r] / 2);
      len.push(cm + step / 2);
      sum += step / radius[r];
      cm += step;
    }
    let b = list.length - 1;
    while (b > 0 && cm - len[b] < iceCm(piece)) b--;
    const scale = mercator(ICE) / ord[b];
    list.forEach((r, i) => {
      const l = i <= b ? gd(ord[i] * scale) : ICE + ((90 - ICE) * (len[i] - len[b])) / (cm - len[b]);
      for (const id of fab[r]) lat[id] = -Math.min(90, l);
    });
  });
  return lat;
};

/**
 * A round's values averaged over a few stitches either side. Where the back's
 * short rows turn, the columns either side of the turn have a round more or
 * less between them and the divide, and the map would jog a round there;
 * eased, it slopes across a few stitches instead.
 */
const EASE = 3;
const easeAlong = (ids: number[], v: Float64Array, closed: boolean) => {
  const n = ids.length;
  if (n < 2 * EASE + 1) return;
  const was = ids.map((id) => v[id]);
  ids.forEach((id, i) => {
    let sum = 0;
    let count = 0;
    for (let d = -EASE; d <= EASE; d++) {
      const j = closed ? (i + d + n) % n : i + d;
      if (j < 0 || j >= n) continue;
      sum += was[j];
      count++;
    }
    v[id] = sum / count;
  });
};

/**
 * A round's stitches with no value yet - a yoke's increases, an underarm
 * cast on - given the values of the stitches either side of them, so a new
 * column starts level with its neighbours. (Level with the round's mean, a
 * new stitch on the back, where the short rows make the yoke deeper, would
 * start a column out of step with the ones beside it all the way down.)
 */
export const fillBetween = (fab: number[], v: Float64Array) => {
  const n = fab.length;
  const known = fab.map((id) => Number.isFinite(v[id]));
  if (!known.some(Boolean)) {
    for (const id of fab) v[id] = 0;
    return;
  }
  const before = new Float64Array(n);
  const after = new Float64Array(n);
  const dBefore = new Int32Array(n);
  const dAfter = new Int32Array(n);
  const start = known.indexOf(true);
  for (let k = 0, last = 0, d = 0; k <= n; k++) {
    const i = (start + k) % n;
    if (known[i]) [last, d] = [v[fab[i]], 0];
    else [before[i], dBefore[i]] = [last, ++d];
  }
  for (let k = 0, last = 0, d = 0; k <= n; k++) {
    const i = (start - k + n) % n;
    if (known[i]) [last, d] = [v[fab[i]], 0];
    else [after[i], dAfter[i]] = [last, ++d];
  }
  for (let i = 0; i < n; i++) {
    if (known[i]) continue;
    const t = dBefore[i] / (dBefore[i] + dAfter[i]);
    v[fab[i]] = before[i] * (1 - t) + after[i] * t;
  }
};
