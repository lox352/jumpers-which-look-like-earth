import type { Knitting } from "../knitting/pattern/knitting";
import { isFabric, worksInto } from "../knitting/pattern/Stitch";
import { kinds } from "../knitting/pattern/kinds";
import { respread, uniform } from "../knitting/fitted/body";
import { type Hang, latitudes } from "./meridians";

/**
 * Where on a globe each stitch of a jumper lies, before the Earth is turned:
 * the jumper's own latitude and longitude for every stitch.
 *
 * The hat did this from the settled hat's shape: spherical above its
 * equator, cylindrical below. A jumper can't be read off its shape like that,
 * because its sleeves stick out sideways - every stitch of an arm is in much
 * the same direction from the middle of the chest, so an arm would be one
 * smear of one place. So the same projection is laid on the fabric instead,
 * which is what the knitter knits anyway:
 *
 * - **Round the jumper**, a stitch's longitude is where its column comes from
 *   at the neck, as seen from above. A stitch worked into another stays over
 *   it; a stitch made between two pushes its neighbours aside over a few
 *   centimetres (Sweat Shop's respread, which places a fitted yoke's
 *   increases), and each round is evened out a little (evenOut). The middle of the front is 0, and longitude grows the way
 *   the rounds run, left to right as the jumper is seen from outside.
 * - **Up and down the jumper, latitude is conformal**, so that a continent
 *   keeps its shape: the yoke is the northern hemisphere, the dividing round
 *   its equator, the body and the sleeves the southern, Antarctica round
 *   every hem and cuff. It is measured as the jumper hangs when worn: see
 *   meridians.ts. The sleeves take the longitudes that are over the
 *   shoulders; the body the rest. Under each arm the map is cut: the body's
 *   underarm stitches and the sleeve's picked-up ones carry on the longitudes
 *   beside them rather than squeezing the sleeve's into a few stitches.
 */

export const PIECES = ["yoke", "body", "sleeve-right", "sleeve-left"] as const;

export interface Fabric {
  /** The fabric stitches - not steps - by id, in the order they are worked. */
  ids: Int32Array;
  /** Each stitch's direction in the jumper's frame, three numbers a stitch: see rotation.ts. */
  dir: Float32Array;
  /** Each stitch's latitude and longitude in the jumper's frame, in degrees. */
  lat: Float32Array;
  lon: Float32Array;
  /** Which round, of the knitting's rounds from the seam, and which piece (an index into PIECES). */
  round: Int32Array;
  piece: Uint8Array;
  /** A stitch id's place in `ids`, or -1 for a step. */
  index: Int32Array;
  rounds: number;
}

const wrap = (u: number) => u - Math.floor(u);
/** A circular mean of fractions of a turn. */
const meanTurn = (us: number[]): number => {
  let x = 0;
  let y = 0;
  for (const u of us) {
    x += Math.cos(2 * Math.PI * u);
    y += Math.sin(2 * Math.PI * u);
  }
  return wrap(Math.atan2(y, x) / (2 * Math.PI));
};

/** Whether a stitch is made between two, out of nothing on the needle: a make-one, or the second loop of a KFB. */
const isMade = (type: keyof typeof kinds): boolean => kinds[type].takes === 0 && kinds[type].family === "increase";

/**
 * Where each stitch of a knitting is on the globe, given the centimetres in
 * one of its units (a stitch is two: see engine) and how this construction and
 * size hang (hangFor); without one, as the fabric lies flat.
 */
export const fabricOf = (knitting: Knitting, cmPerUnit = 10 / 28 / 2, hang?: Hang): Fabric => {
  const { stitches, rounds, roundPieces, roundKinds } = knitting;
  const N = stitches.length;
  const u = new Float64Array(N).fill(NaN);
  const roundOf = new Int32Array(N).fill(-1);

  // The yoke's division of the way round, from the cast-on: see body.ts's respread.
  let B: Float64Array | undefined;
  let firstYoke: number[] | undefined;
  let lastYoke: number[] | undefined;

  rounds.forEach((round, r) => {
    const fab = round.filter((id) => isFabric(stitches[id]));
    if (fab.length === 0) return;
    fab.forEach((id) => (roundOf[id] = r));
    const piece = roundPieces[r];

    if (piece === "yoke" && roundKinds[r] === "round") {
      // A whole round of the yoke: divided round the neck as respread has it.
      const made = fab.map((id) => (isMade(stitches[id].type) ? 1 : 0));
      const kept = made.length - made.reduce((a: number, b) => a + b, 0);
      B = B === undefined || kept !== B.length - 1 ? uniform(fab.length) : evenOut(respread(B, made));
      fab.forEach((id, i) => (u[id] = wrap((B![i] + B![i + 1]) / 2)));
      firstYoke ??= fab;
      lastYoke = fab;
      return;
    }

    // Anything else - a short row, the body, a sleeve - stands over what it is worked into.
    fab.forEach((id) => {
      const parents = worksInto(stitches[id]).filter((p) => Number.isFinite(u[p]));
      if (parents.length) u[id] = meanTurn(parents.map((p) => u[p]));
    });
    fillRound(fab, u);
  });

  if (!firstYoke || !lastYoke) throw new Error("a jumper needs a yoke");

  const ids: number[] = [];
  for (let id = 0; id < N; id++) if (roundOf[id] >= 0) ids.push(id);
  const n = ids.length;
  const fabric: Fabric = {
    ids: Int32Array.from(ids),
    dir: new Float32Array(n * 3),
    lat: new Float32Array(n),
    lon: new Float32Array(n),
    round: new Int32Array(n),
    piece: new Uint8Array(n),
    index: new Int32Array(N).fill(-1),
    rounds: rounds.length,
  };
  const lonOf = (id: number) => (wrap(u[id]) - 0.5) * 360;
  const lats = latitudes(knitting, lonOf, cmPerUnit, hang);
  ids.forEach((id, i) => {
    const r = roundOf[id];
    const piece = roundPieces[r];
    const lon = lonOf(id);
    const lat = Math.max(-90, Math.min(90, lats[id]));
    fabric.index[id] = i;
    fabric.lat[i] = lat;
    fabric.lon[i] = lon;
    fabric.round[i] = r;
    fabric.piece[i] = Math.max(0, PIECES.indexOf(piece as (typeof PIECES)[number]));
    const la = (lat * Math.PI) / 180;
    const lo = (lon * Math.PI) / 180;
    fabric.dir[i * 3] = Math.cos(la) * Math.cos(lo);
    fabric.dir[i * 3 + 1] = Math.cos(la) * Math.sin(lo);
    fabric.dir[i * 3 + 2] = Math.sin(la);
  });
  return fabric;
};

/**
 * A round's division pulled a quarter of the way to even. Left to itself,
 * respread keeps a raglan's neck columns at the angle they began at and
 * crowds its new stitches into the lines - true to the fabric seen from
 * above, but a map drawn on it would be squeezed into the middle of each
 * panel. Evened out a little each round, every stitch of a round covers
 * about as much of the world as the next, and a column still never jumps.
 */
const EVEN = 0.25;
const evenOut = (B: Float64Array): Float64Array => {
  const n = B.length - 1;
  const start = B[0];
  return B.map((b, i) => b * (1 - EVEN) + (start + i / n) * EVEN);
};

/**
 * The stitches of a round worked into nothing - an underarm cast on, a
 * sleeve's picked-up stitches - given places round the jumper from their
 * neighbours. A gap about as wide as the stitches in it is shared out
 * between them; a wider one - the sleeve's longitudes, seen from the body's
 * underarm, or the rest of the world, seen from a sleeve's - is not theirs
 * to show, and each half of them carries on from the stitches its side.
 */
const fillRound = (fab: number[], u: Float64Array) => {
  const n = fab.length;
  const knownAt = fab.map((id) => Number.isFinite(u[id]));
  const first = knownAt.indexOf(true);
  if (first < 0) {
    fab.forEach((id, i) => (u[id] = (i + 0.5) / n));
    return;
  }
  // The usual step between neighbours known on both sides.
  const steps: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (knownAt[i] && knownAt[j]) {
      const d = wrap(u[fab[j]] - u[fab[i]]);
      if (d < 0.5) steps.push(d);
    }
  }
  steps.sort((a, b) => a - b);
  const step = steps.length ? steps[Math.floor(steps.length / 2)] : 1 / n;
  for (let k = 0; k < n; k++) {
    const i = (first + k) % n;
    if (knownAt[i]) continue;
    // A run of unknowns from i to j - 1, between a known before and a known after.
    let len = 0;
    while (!knownAt[(i + len) % n]) len++;
    const a = u[fab[(i - 1 + n) % n]];
    const b = u[fab[(i + len) % n]];
    const gap = wrap(b - a);
    for (let m = 0; m < len; m++) {
      const id = fab[(i + m) % n];
      if (gap <= (len + 1) * step * 2.5) u[id] = wrap(a + (gap * (m + 1)) / (len + 1));
      else u[id] = m < len / 2 ? wrap(a + step * (m + 1)) : wrap(b - step * (len - m));
    }
    for (let m = 0; m < len; m++) knownAt[(i + m) % n] = true;
    k += len - 1;
  }
};
