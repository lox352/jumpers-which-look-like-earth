import type { Knitting } from "../../src/knitting/pattern/knitting";
import { isFabric, worksInto } from "../../src/knitting/pattern/Stitch";
import { fabricOf } from "../../src/earth/fabric";
import { fillBetween, latitudes, type Hang } from "../../src/earth/meridians";
import hangs from "../../src/earth/hangs.json";
import { adjacentStitchDistance } from "../../src/knitting/constants";

/**
 * Three ways to say where on the globe each stitch is, each a direction in
 * the jumper's frame (x the front, y the wearer's left, z up) by stitch id:
 *
 * - knitted: the site's own, laid on the fabric (src/earth/fabric.ts), the
 *   same however the jumper is held;
 * - radial: from the jumper as it hangs on the body, the direction of each
 *   stitch from one point inside it, on the trunk's middle level with the
 *   underarms - the hat's way, on a whole jumper;
 * - hybrid: radial above the underarms, as the hat's crown is; below them a
 *   cylinder round the same upright line, as the hat's sides are - longitude
 *   the way round it, the sine of latitude falling evenly with the height
 *   from the underarms to the hem (a Lambert cylinder), the cuffs that hang
 *   lower than the hem kept at the pole.
 */
export type Projection = "knitted" | "radial" | "hybrid" | "conformal" | "conformal-worn" | "equidistant" | "hung";
export const projections: Projection[] = (process.env.PROJ ?? "knitted,radial,hybrid,conformal,conformal-worn,equidistant,hung").split(",") as Projection[];

export const directions = (k: Knitting, worn: Float32Array, how: Projection): Float32Array => {
  const { stitches, rounds, roundPieces } = k;
  const out = new Float32Array(stitches.length * 3);
  if (how === "hung") {
    // The site's: conformal, from the fabric and how this construction hangs at size M (src/earth/hangs.json).
    const f = fabricOf(k);
    const construction = (process.env.CONSTRUCTION ?? "round") as keyof typeof hangs;
    const lat = latitudes(k, (id) => f.lon[f.index[id]], 10 / 28 / adjacentStitchDistance, hangs[construction].m as Hang);
    for (const id of f.ids) {
      const la = lat[id] * D;
      const lo = f.lon[f.index[id]] * D;
      out.set([Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)], id * 3);
    }
    return out;
  }
  if (how === "conformal" || how === "conformal-worn" || how === "equidistant") return meridians(k, how === "conformal-worn" ? worn : undefined, how === "equidistant" ? "equidistant" : "conformal");
  if (how === "knitted") {
    const f = fabricOf(k);
    f.ids.forEach((id, i) => out.set(f.dir.subarray(i * 3, i * 3 + 3), id * 3));
    return out;
  }
  const divide = rounds[roundPieces.indexOf("body")].filter((id) => isFabric(stitches[id]));
  const c = [0, 0, 0];
  for (const id of divide) for (let a = 0; a < 3; a++) c[a] += worn[id * 3 + a] / divide.length;
  const hem = rounds[roundPieces.lastIndexOf("body")].filter((id) => isFabric(stitches[id]));
  const hemY = hem.reduce((s, id) => s + worn[id * 3 + 1], 0) / hem.length;
  const depth = c[1] - hemY;
  rounds.forEach((round, r) => {
    const below = roundPieces[r] !== "yoke";
    for (const id of round) {
      if (!isFabric(stitches[id])) continue;
      // World: x the wearer's left, y up, z the front.
      const wx = worn[id * 3] - c[0];
      const wy = worn[id * 3 + 1] - c[1];
      const wz = worn[id * 3 + 2] - c[2];
      let x: number, y: number, z: number;
      if (how === "hybrid" && below) {
        const lon = Math.atan2(wx, wz);
        const s = Math.max(-1, Math.min(0, wy / depth));
        const lat = Math.asin(s);
        x = Math.cos(lat) * Math.cos(lon);
        y = Math.cos(lat) * Math.sin(lon);
        z = Math.sin(lat);
      } else {
        const l = Math.hypot(wx, wy, wz) || 1;
        [x, y, z] = [wz / l, wx / l, wy / l];
      }
      out[id * 3] = x;
      out[id * 3 + 1] = y;
      out[id * 3 + 2] = z;
    }
  });
  return out;
};

const D = Math.PI / 180;
/** The Gudermannian: the latitude a Mercator ordinate stands for, in degrees. */
const gd = (m: number) => (2 * Math.atan(Math.exp(m)) - Math.PI / 2) / D;
const wrap180 = (d: number) => d - 360 * Math.round(d / 360);

/**
 * Latitudes laid down each column of the fabric so that shapes keep true -
 * or, with "equidistant", so that each degree of latitude is as long as the
 * next - with the longitudes the site already gives (fabric.ts).
 *
 * - The yoke is the northern hemisphere, the dividing round its equator.
 *   Conformal: going up a column, latitude grows as cos(latitude) times the
 *   distance climbed over the round's radius - its length over the turn of
 *   longitude it covers, a whole turn on the yoke. On a cone that is the
 *   Lambert conformal conic; the neck comes where it comes, about 64 degrees
 *   north. Equidistant: latitude climbs evenly from the divide to the same
 *   neck latitude.
 * - The body and each sleeve are the southern hemisphere, each round's radius
 *   its length over the longitudes it covers (the body's less the sleeves'
 *   and the sleeves' their own). Conformal: Mercator down each piece, which
 *   never reaches the pole; so past 50 degrees south the rest of the piece is
 *   shared out evenly down to the pole at the hem or cuff, and Antarctica is
 *   there, squeezed, all the way round. Equidistant: evenly from the equator
 *   at the divide to the pole at the hem or cuff.
 * - Measured on the fabric as knitted, or on the jumper as it settled on the
 *   body: the worn distances up each column and round each round.
 */
const meridians = (k: Knitting, worn: Float32Array | undefined, mode: "conformal" | "equidistant"): Float32Array => {
  const { stitches, rounds, roundPieces, roundKinds, roundHeight } = k;
  const cm = 10 / 28 / adjacentStitchDistance; // 28 stitches to 10cm
  const f = fabricOf(k);
  const lonOf = (id: number) => f.lon[f.index[id]];
  const at = (id: number) => [worn![id * 3], worn![id * 3 + 1], worn![id * 3 + 2]];
  const dist = (a: number, b: number) => {
    const p = at(a), q = at(b);
    return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  };
  const fab = rounds.map((round) => round.filter((id) => isFabric(stitches[id])));
  // Each whole round's length, and the turn of longitude it covers, in radians.
  const lengthOf = (r: number): number => {
    const ids = fab[r];
    if (!worn) return ids.reduce((a, id) => a + (stitches[id].width ?? adjacentStitchDistance) * cm, 0);
    const c = [0, 0, 0];
    for (const id of ids) at(id).forEach((v, a) => (c[a] += v / ids.length));
    return 2 * Math.PI * ids.reduce((a, id) => { const p = at(id); return a + Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]); }, 0) / ids.length;
  };
  const spanOf = (r: number): number => {
    if (roundPieces[r] === "yoke") return 2 * Math.PI;
    const lons = fab[r].map(lonOf);
    const steps = lons.map((l, i) => Math.abs(wrap180(lons[(i + 1) % lons.length] - l)));
    const sorted = [...steps].sort((a, b) => a - b);
    const typical = sorted[Math.floor(sorted.length / 2)];
    return steps.filter((d) => d < typical * 5).reduce((a, b) => a + b, 0) * D;
  };
  const radius = new Float64Array(rounds.length);
  let lastWhole = 0;
  rounds.forEach((_, r) => {
    if (!fab[r].length) return;
    if ((roundKinds[r] ?? "round") === "round") lastWhole = r;
    radius[r] = lengthOf(lastWhole) / spanOf(lastWhole);
  });
  const rise = (id: number, parents: number[]) =>
    worn && parents.length ? parents.reduce((a, p) => a + dist(id, p), 0) / parents.length : (stitches[id].rise ?? roundHeight) * cm;

  // Down every column of the yoke from the neck: the Mercator ordinate (conformal) or the distance (equidistant), so far.
  const m = new Float64Array(stitches.length).fill(NaN);
  const lat = new Float64Array(stitches.length);
  const lastYoke = roundPieces.lastIndexOf("yoke");
  for (let r = 0; r <= lastYoke; r++) {
    for (const id of fab[r]) {
      const parents = worksInto(stitches[id]).filter((p) => Number.isFinite(m[p]));
      if (!parents.length) continue;
      const step = rise(id, parents);
      m[id] = parents.reduce((a, p) => a + m[p], 0) / parents.length + (mode === "conformal" ? step / radius[r] : step);
    }
    fillBetween(fab[r], m);
  }
  // The divide's ordinate at each longitude: the back's short rows make it deeper there.
  const edge = fab[lastYoke].map((id) => ({ lon: lonOf(id), m: m[id] })).sort((a, b) => a.lon - b.lon);
  const edgeAt = (lon: number) => {
    let hi = edge.findIndex((e) => e.lon >= lon);
    if (hi < 0) hi = 0;
    const lo = (hi - 1 + edge.length) % edge.length;
    const span = ((edge[hi].lon - edge[lo].lon + 360) % 360) || 1;
    const t = Math.min(1, ((lon - edge[lo].lon + 360) % 360) / span);
    return edge[lo].m * (1 - t) + edge[hi].m * t;
  };
  // Conformal from the divide up, by the ordinate; equidistant to the same neck latitude.
  const neckM = fab[0].reduce((a, id) => a + (edgeAt(lonOf(id)) - m[id]), 0) / fab[0].length;
  const neckLat = mode === "conformal" ? gd(neckM) : 0;
  let conformalNeck = neckLat;
  if (mode === "equidistant") {
    // The conformal neck's latitude, for the same yoke: worked out on its own ordinates.
    const mc = meridiansNeck(k);
    conformalNeck = mc;
  }
  for (let r = 0; r <= lastYoke; r++)
    for (const id of fab[r]) {
      const up = edgeAt(lonOf(id)) - m[id];
      const whole = edgeAt(lonOf(id)) - 0;
      lat[id] = mode === "conformal" ? gd(up) : (conformalNeck * up) / (whole || 1);
    }

  // Down each piece below: per round, from the equator at its first round to the pole at its last.
  const byPiece = new Map<string, number[]>();
  rounds.forEach((_, r) => {
    if (r <= lastYoke || !fab[r].length) return;
    byPiece.set(roundPieces[r], [...(byPiece.get(roundPieces[r]) ?? []), r]);
  });
  /*
   * Antarctica gets the last few centimetres of each piece, the ribbing and a
   * little more: the map runs down to 65 south at that line - conformal or
   * evenly, stretched up or down a little to land there - and from there to
   * the pole at the hem or cuff, evenly.
   */
  const ICE = 65;
  const iceCm = (piece: string) => (piece === "body" ? 6 : 5);
  const mOf = (latDeg: number) => Math.log(Math.tan(Math.PI / 4 + (latDeg * D) / 2));
  byPiece.forEach((list, piece) => {
    const ord: number[] = [];
    const len: number[] = [];
    let sum = 0;
    let cmSum = 0;
    for (const r of list) {
      const step = fab[r].reduce((a, id) => a + rise(id, worksInto(stitches[id]).filter((p) => isFabric(stitches[p]))), 0) / fab[r].length;
      const o = mode === "conformal" ? step / radius[r] : step;
      ord.push(sum + o / 2);
      len.push(cmSum + step / 2);
      sum += o;
      cmSum += step;
    }
    const total = cmSum;
    // The last round above the ice.
    let b = list.length - 1;
    while (b > 0 && total - len[b] < iceCm(piece)) b--;
    const ob = ord[b];
    const scale = (mode === "conformal" ? mOf(ICE) : ICE) / ob;
    list.forEach((r, i) => {
      let l: number;
      if (i <= b) l = mode === "conformal" ? gd(ord[i] * scale) : ord[i] * scale;
      else l = ICE + ((90 - ICE) * (len[i] - len[b])) / (total - len[b]);
      for (const id of fab[r]) lat[id] = -Math.min(90, l);
    });
    if (process.env.DEBUG) console.log(`${piece}: ${mode} stretched ${scale.toFixed(2)} to reach ${ICE}S ${iceCm(piece)}cm above its end`);
  });

  const out = new Float32Array(stitches.length * 3);
  for (const id of f.ids) {
    const la = lat[id] * D;
    const lo = lonOf(id) * D;
    out[id * 3] = Math.cos(la) * Math.cos(lo);
    out[id * 3 + 1] = Math.cos(la) * Math.sin(lo);
    out[id * 3 + 2] = Math.sin(la);
  }
  return out;
};

/** The conformal yoke's neck latitude, for the equidistant one to match. */
const meridiansNeck = (k: Knitting): number => {
  const d = meridians(k, undefined, "conformal");
  let top = -90;
  for (const id of k.rounds[0]) if (isFabric(k.stitches[id])) top = Math.max(top, Math.asin(d[id * 3 + 2]) / D);
  return top;
};
