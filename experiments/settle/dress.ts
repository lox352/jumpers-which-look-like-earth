import { readFileSync } from "fs";
import type { Knitting } from "../../src/knitting/pattern/knitting";
import { type Stitch, isFabric, secondLoop, worksInto } from "../../src/knitting/pattern/Stitch";
import { adjacentStitchDistance } from "../../src/knitting/constants";
import { pose } from "../../src/knitting/physics/pose";
import { type Rope, ropesOf } from "../../src/knitting/physics/ropes";
import { ribsOf } from "../../src/earth/ribs";

/**
 * A jumper put on a body and left to settle: Sweat Shop's ropes (no link
 * further apart than its yarn allows), real gravity, and a body it cannot go
 * into, with friction where it touches. Nothing is pinned - the jumper hangs
 * on the shoulders and the neck as it would worn.
 *
 * Centimetres throughout, y up, z to the front, x to the wearer's left: the
 * body's frame (body.py) and the pose's, scaled.
 */

type V3 = [number, number, number];

export interface Body {
  /** The whole body, filled; the trunk alone; the arms alone - each a signed distance a cell. */
  sdf: Float32Array;
  trunk: Float32Array;
  arms: Float32Array;
  voxel: number;
  origin: V3;
  size: V3; // nx, ny, nz
  shoulders: Record<"L" | "R", V3>;
  elbows: Record<"L" | "R", V3>;
  wrists: Record<"L" | "R", V3>;
}

export const loadBody = (dir: string): Body => {
  const meta = JSON.parse(readFileSync(`${dir}/body.json`, "utf8"));
  const field = (name: string) => {
    const buf = readFileSync(`${dir}/${name}.f32`);
    return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  };
  return { ...meta, sdf: field("sdf"), trunk: field("sdf-trunk"), arms: field("sdf-arms") };
};

/** The body's distance at a point, outside positive, and which way is out. */
export const distanceAt = (b: Body, x: number, y: number, z: number, grad?: number[], field: Float32Array = b.sdf): number => {
  const [nx, ny, nz] = b.size;
  const fx = (x - b.origin[0]) / b.voxel;
  const fy = (y - b.origin[1]) / b.voxel;
  const fz = (z - b.origin[2]) / b.voxel;
  if (fx < 0 || fy < 0 || fz < 0 || fx >= nx - 1 || fy >= ny - 1 || fz >= nz - 1) return 99;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const iz = Math.floor(fz);
  const tx = fx - ix;
  const ty = fy - iy;
  const tz = fz - iz;
  const at = (a: number, c: number, d: number) => field[((iy + c) * nz + (iz + d)) * nx + (ix + a)];
  const c000 = at(0, 0, 0), c100 = at(1, 0, 0), c010 = at(0, 1, 0), c110 = at(1, 1, 0);
  const c001 = at(0, 0, 1), c101 = at(1, 0, 1), c011 = at(0, 1, 1), c111 = at(1, 1, 1);
  const x00 = c000 + (c100 - c000) * tx, x10 = c010 + (c110 - c010) * tx;
  const x01 = c001 + (c101 - c001) * tx, x11 = c011 + (c111 - c011) * tx;
  const y0 = x00 + (x10 - x00) * ty, y1 = x01 + (x11 - x01) * ty;
  if (grad) {
    // The trilinear field's own slope.
    const gx0 = (c100 - c000) * (1 - ty) + (c110 - c010) * ty;
    const gx1 = (c101 - c001) * (1 - ty) + (c111 - c011) * ty;
    const gy0 = (x10 - x00);
    const gy1 = (x11 - x01);
    grad[0] = gx0 * (1 - tz) + gx1 * tz;
    grad[1] = gy0 * (1 - tz) + gy1 * tz;
    grad[2] = y1 - y0;
    const l = Math.hypot(grad[0], grad[1], grad[2]) || 1;
    grad[0] /= l;
    grad[1] /= l;
    grad[2] /= l;
  }
  return y0 + (y1 - y0) * tz;
};

/** What each piece lies on: the yoke the whole body, the jumper's body the trunk, the sleeves the arms. */
const fieldOf = (b: Body, piece: string): Float32Array => (piece === "yoke" ? b.sdf : piece === "body" ? b.trunk : b.arms);

/** The middle of the trunk at a height, leaving out the arms. */
const trunkMiddle = (b: Body, y: number): V3 | undefined => {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let x = -15; x <= 15; x += 0.5)
    for (let z = -20; z <= 22; z += 0.5)
      if (distanceAt(b, x, y, z, undefined, b.trunk) < 0) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      }
  return Number.isFinite(x0) ? [(x0 + x1) / 2, y, (z0 + z1) / 2] : undefined;
};

/** A point along an arm, shoulder to elbow to wrist and on, by distance from the shoulder. */
const alongArm = (b: Body, side: "L" | "R", t: number): V3 => {
  const s = b.shoulders[side], e = b.elbows[side], w = b.wrists[side];
  const upper = Math.hypot(e[0] - s[0], e[1] - s[1], e[2] - s[2]);
  const [a, c, u] = t <= upper ? [s, e, t / upper] : [e, w, (t - upper) / Math.hypot(w[0] - e[0], w[1] - e[1], w[2] - e[2])];
  return [a[0] + (c[0] - a[0]) * u, a[1] + (c[1] - a[1]) * u, a[2] + (c[2] - a[2]) * u];
};

export interface DressOptions {
  /** Where the middle of the neck's cast-on starts, above the notch. */
  neckAt?: number;
  seconds?: number;
  onFrame?: (frame: number, moved: number) => void;
  /** How short a rope may be pushed, as a share of its length, along a round and down a column, before it pushes back. */
  bunch?: [number, number];
  /** How far each round is bent back towards its knitted curve a substep, over each of `spans` stitches either side (see the settle). 0: not at all. */
  smooth?: number;
  spans?: number[];
  /** The same up each column, over each of `columnSpans` rounds either side (see the settle). 0: not at all. */
  columnSmooth?: number;
  columnSpans?: number[];
  /** The width a rib draws in to, as a share of a plain stitch's, and how hard it pulls (see the settle). */
  ribPull?: number;
}

/** The jumper as it starts: the blocked pose, in centimetres, each round moved to sit round the part of the body it is for. */
export const dressed = (k: Knitting, b: Body, cmPerUnit: number, neckAt = Number(process.env.NECK_AT ?? 1.5)): Float32Array => {
  const P = pose(k, { armAngle: 9 });
  const x = Float32Array.from(P.positions, (v) => v * cmPerUnit);
  const { rounds, roundPieces, stitches } = k;
  const fabric = (r: number) => rounds[r].filter((id) => isFabric(stitches[id]));
  const middle = (ids: number[]): V3 => {
    const c: V3 = [0, 0, 0];
    for (const id of ids) for (let a = 0; a < 3; a++) c[a] += x[id * 3 + a] / ids.length;
    return c;
  };
  const neck = middle(fabric(0));
  const lift = neckAt - neck[1];
  for (let i = 1; i < x.length; i += 3) x[i] += lift;
  const divide = roundPieces.indexOf("body");
  const divideY = middle(fabric(divide))[1];
  const trunkAtDivide = trunkMiddle(b, divideY)!;
  const moves: V3[] = rounds.map(() => [0, 0, 0]);
  rounds.forEach((_, r) => {
    const ids = fabric(r);
    if (!ids.length) return;
    const c = middle(ids);
    const piece = roundPieces[r];
    if (piece === "yoke") {
      // From nothing at the neck to the trunk's middle at the divide.
      const f = Math.max(0, Math.min(1, (neckAt - c[1]) / (neckAt - divideY)));
      moves[r] = [trunkAtDivide[0] * f, 0, trunkAtDivide[2] * f];
    } else if (piece === "body") {
      const t = trunkMiddle(b, c[1]) ?? trunkAtDivide;
      moves[r] = [t[0] - c[0], 0, t[2] - c[2]];
    } else {
      const side = piece === "sleeve-left" ? "L" : "R";
      const axis = P.axes[piece];
      const o: V3 = [axis.origin[0] * cmPerUnit, axis.origin[1] * cmPerUnit + lift, axis.origin[2] * cmPerUnit];
      const d = axis.direction;
      const along = (p: V3) => (p[0] - o[0]) * d[0] + (p[1] - o[1]) * d[1] + (p[2] - o[2]) * d[2];
      const t = along(c);
      /*
       * Down the arm by its knitted length from the top of the sleeve, not by
       * where the pose has it: the pose's sleeve is bunched - 34cm of it for
       * a medium's 45 - and laid on the arm by the pose, every sleeve began
       * with its cuff just below the elbow. The settle then had to drag it
       * down over the forearm, a cuff narrower than the forearm's widest, and
       * whether it got there was chance: a 4XL's stuck, folded at the elbow,
       * where a 3XL's on the same arm went down. (Near the armhole the pose
       * has it further down than that, and is kept.)
       */
      const first = roundPieces.indexOf(piece);
      const down = Math.max(t, along(middle(fabric(first))) + (r - first) * k.roundHeight * cmPerUnit);
      // The pose's axis begins this far down the arm from the shoulder joint.
      const s = b.shoulders[side];
      const start = Math.max(0, s[1] - o[1]);
      const onAxis: V3 = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
      const arm = alongArm(b, side, start + Math.max(0, down));
      const full: V3 = [arm[0] - onAxis[0], arm[1] - onAxis[1], arm[2] - onAxis[2]];
      // Near the armhole, only part of the way: it is still joined to the yoke.
      const f = Math.min(1, (r - first) / 30) * (down >= 0 ? 1 : Math.max(0, 1 + down / 8));
      moves[r] = [full[0] * f, full[1] * f, full[2] * f];
    }
  });
  rounds.forEach((round, r) => {
    for (const id of round) for (let a = 0; a < 3; a++) x[id * 3 + a] += moves[r][a];
  });

  const clear = 0.6;
  /*
   * Tried (DRESS=blow), not used: each round blown out about its own middle
   * until the whole of it is clear of the skin, the rounds of a piece alike
   * over a few either side. Carried out stitch by stitch (below), a neck
   * caught on the shoulders is torn open - ropes along the cast-on at up to
   * eight times their length (stretch.run.ts on dressonly.run.ts's output).
   * Blown out, the neck is whole, but the short rows (whose middle is at the
   * back) and the tops of the sleeves (picked up from the body) tear instead.
   * NECK_AT puts the neck on higher, clear of the shoulders: that tears the
   * sleeves where they are moved onto the arms.
   */
  if (process.env.DRESS === "blow") {
    const scale = rounds.map((round, r) => {
      const ids = fabric(r);
      if (!ids.length) return 1;
      const c = middle(ids);
      const field = fieldOf(b, roundPieces[r]);
      for (let s = 1; s < 3; s += 0.02) {
        if (ids.every((id) => distanceAt(b, ...([0, 1, 2].map((a) => c[a] + (x[id * 3 + a] - c[a]) * s) as V3), undefined, field) >= clear)) return s;
      }
      return 3;
    });
    const near = 4;
    rounds.forEach((_, r) => {
      const ids = fabric(r);
      if (!ids.length) return;
      let s = 1;
      for (let q = Math.max(0, r - near); q <= Math.min(rounds.length - 1, r + near); q++) if (roundPieces[q] === roundPieces[r]) s = Math.max(s, scale[q]);
      const c = middle(ids);
      for (const id of ids) for (let a = 0; a < 3; a++) x[id * 3 + a] = c[a] + (x[id * 3 + a] - c[a]) * s;
    });
  }

  /*
   * Anything still inside the body is carried straight out from the middle
   * of the part it is round - the trunk, level, or the arm, square to it -
   * so that it comes out on its own side and not through the other.
   */
  rounds.forEach((round, r) => {
    const piece = roundPieces[r];
    for (const id of round) {
      if (!isFabric(stitches[id])) continue;
      const i = id * 3;
      const field = fieldOf(b, piece);
      if (distanceAt(b, x[i], x[i + 1], x[i + 2], undefined, field) >= clear) continue;
      let from: V3;
      if (piece === "yoke" || piece === "body") {
        from = trunkMiddle(b, Math.min(x[i + 1], -2)) ?? [0, x[i + 1], 0];
        from[1] = x[i + 1];
      } else {
        // The nearest point of the arm's line.
        const side = piece === "sleeve-left" ? "L" : "R";
        let best: V3 = b.shoulders[side];
        let bestD = Infinity;
        for (let t = 0; t < 70; t += 0.5) {
          const p = alongArm(b, side, t);
          const d = Math.hypot(p[0] - x[i], p[1] - x[i + 1], p[2] - x[i + 2]);
          if (d < bestD) [best, bestD] = [p, d];
        }
        from = best;
      }
      const d: V3 = [x[i] - from[0], x[i + 1] - from[1], x[i + 2] - from[2]];
      const l = Math.hypot(...d) || 1;
      for (let step = 0; step < 160 && distanceAt(b, x[i], x[i + 1], x[i + 2], undefined, field) < clear; step++) {
        x[i] += (d[0] / l) * 0.25;
        x[i + 1] += (d[1] / l) * 0.25;
        x[i + 2] += (d[2] / l) * 0.25;
      }
    }
  });
  return x;
};

/** The next stitch up a column: as Sweat Shop's solver has it (physics/solver.ts). */
const upFrom = (stitch: Stitch, byId: Stitch[]): { id: number; across: boolean } | undefined => {
  const worked = worksInto(stitch);
  if (worked.length > 0) return { id: worked[Math.floor(worked.length / 2)], across: false };
  if (stitch.from !== undefined) return { id: stitch.from, across: false };
  if (stitch.links.length > 1 && secondLoop(stitch, byId[stitch.id - 1])) return { id: stitch.links[0], across: false };
  const last = stitch.links[stitch.links.length - 1];
  return last === undefined ? undefined : { id: last, across: true };
};

/**
 * Each stitch with a stitch `span` before and after it along its round (not
 * across a turn), for each span: three stitches a straightening, and how far
 * the middle one is from the line of the other two in the jumper as knitted
 * (the blocked pose) - its round's own curve, which a round off the body
 * keeps.
 */
const straightsOf = (k: Knitting, ropes: Rope[], cmPerUnit: number, spans: number[]) => {
  const { stitches } = k;
  const n = stitches.length;
  const knitted = pose(k, { armAngle: 9 }).positions;
  const roundOf = new Int32Array(n).fill(-1);
  const fabric = k.rounds.map((round, r) => round.filter((id) => isFabric(stitches[id]) && ((roundOf[id] = r), true)));
  const prev = new Int32Array(n).fill(-1);
  const next = new Int32Array(n).fill(-1);
  for (const r of ropes) {
    if (r.kind === "before" && Math.abs(r.length - (stitches[r.a].width ?? adjacentStitchDistance)) < 1e-9) [prev[r.a], next[r.b]] = [r.b, r.a];
  }
  const walk = (from: number, step: Int32Array, span: number) => {
    let j = from;
    for (let s = 0; s < span && j >= 0; s++) j = step[j];
    return j;
  };
  const [a, b, c, rest, round]: number[][] = [[], [], [], [], []];
  for (const span of spans) {
    for (let i = 0; i < n; i++) {
      const [p, q] = [walk(i, prev, span), walk(i, next, span)];
      if (p < 0 || q < 0 || roundOf[i] < 0) continue;
      a.push(p * 3);
      b.push(i * 3);
      c.push(q * 3);
      round.push(roundOf[i]);
      rest.push(Math.hypot(...[0, 1, 2].map((d) => knitted[p * 3 + d] - 2 * knitted[i * 3 + d] + knitted[q * 3 + d])) * cmPerUnit);
    }
  }
  return { a: Int32Array.from(a), b: Int32Array.from(b), c: Int32Array.from(c), rest: Float64Array.from(rest), round: Int32Array.from(round), fabric, spans: spans.length };
};

/**
 * Each stitch with a stitch `span` rounds below it and `span` above it, up
 * its column (by what each is worked into, not along a round): three
 * stitches a straightening, as straightsOf's along the rounds, and how far
 * the middle one is from the line of the other two as knitted.
 */
const columnsOf = (k: Knitting, cmPerUnit: number, spans: number[]) => {
  const { stitches } = k;
  const n = stitches.length;
  const knitted = pose(k, { armAngle: 9 }).positions;
  const up = new Int32Array(n).fill(-1);
  for (const st of stitches) {
    if (!isFabric(st)) continue;
    const next = upFrom(st, stitches);
    if (next && !next.across && isFabric(stitches[next.id])) up[st.id] = next.id;
  }
  const walk = (from: number, span: number) => {
    let j = from;
    for (let s = 0; s < span && j >= 0; s++) j = up[j];
    return j;
  };
  const [a, b, c, rest]: number[][] = [[], [], [], []];
  for (const span of spans) {
    for (let low = 0; low < n; low++) {
      if (!isFabric(stitches[low])) continue;
      const mid = walk(low, span);
      const top = mid < 0 ? -1 : walk(mid, span);
      if (top < 0) continue;
      a.push(low * 3);
      b.push(mid * 3);
      c.push(top * 3);
      rest.push(Math.hypot(...[0, 1, 2].map((d) => knitted[low * 3 + d] - 2 * knitted[mid * 3 + d] + knitted[top * 3 + d])) * cmPerUnit);
    }
  }
  return { a: Int32Array.from(a), b: Int32Array.from(b), c: Int32Array.from(c), rest: Float64Array.from(rest), spans: spans.length };
};

/** Ropes in sets, each set touching any stitch once at most: each rope in the first set it fits, the sets one after another. */
const inSets = <R extends { a: number; b: number }>(ropes: R[], n: number): R[] => {
  // For each stitch, the sets it is in already, a bit each: a stitch has a handful of ropes, so a handful of sets.
  const inSet = new Int32Array(n);
  const sets: R[][] = [];
  for (const r of ropes) {
    const busy = inSet[r.a] | inSet[r.b];
    let s = 0;
    while (busy & (1 << s)) s++;
    if (s > 30) throw new Error("a stitch with more ropes than sets");
    inSet[r.a] |= 1 << s;
    inSet[r.b] |= 1 << s;
    (sets[s] ??= []).push(r);
  }
  return sets.flat();
};

export const settleOnBody = (k: Knitting, b: Body, cmPerUnit: number, options: DressOptions = {}): Float32Array => {
  const { stitches, roundHeight } = k;
  const start = dressed(k, b, cmPerUnit, options.neckAt);
  const n = stitches.length;
  const free: number[] = [];
  for (const s of stitches) if (isFabric(s)) free.push(s.id);
  const fieldById: Float32Array[] = [];
  k.rounds.forEach((round, r) => round.forEach((id) => (fieldById[id] = fieldOf(b, k.roundPieces[r]))));
  /*
   * The ropes are put right one after another, each from where the last left
   * its stitches. Taken in the order the stitches are knitted, a correction
   * is handed on along each round by the ropes between neighbours, always the
   * same way, and every round - the neck most - is turned round the body
   * that way. So those go in sets, no two ropes of a set at the same stitch:
   * within a set the order is nothing, and nothing is handed on round a
   * round. The ropes up the columns stay in the order they were knitted,
   * which hands a pull all the way down a column in one pass: in sets they
   * too took a pass a stitch, and the small sizes' sleeves tore apart under
   * their arms.
   */
  const knitted = ropesOf(stitches, roundHeight).filter((r) => isFabric(stitches[r.a]) && isFabric(stitches[r.b]));
  const ropes = [...inSets(knitted.filter((r) => r.kind !== "below"), n), ...knitted.filter((r) => r.kind === "below")];
  const ra = Int32Array.from(ropes.map((r) => r.a * 3));
  const rb = Int32Array.from(ropes.map((r) => r.b * 3));
  // Yarn gives a little: a rope may stretch five per cent.
  const rl = Float64Array.from(ropes.map((r) => r.length * cmPerUnit * 1.05));
  /*
   * Knitting bunches, but only so far: pushed shorter than seven tenths of a
   * stitch along a round, or most of a round's height down a column, a rope
   * pushes back (as the space jumpers' settle has it).
   */
  const [alongBunch, downBunch] = options.bunch ?? [Number(process.env.BUNCH_ALONG ?? 0.7), Number(process.env.BUNCH_DOWN ?? 0.85)];
  const rmin = Float64Array.from(ropes.map((r) => r.length * cmPerUnit * (r.kind === "before" ? alongBunch : downBunch)));
  /*
   * A rib pulls in: k1, p1 rib on finer needles lies about a quarter
   * narrower than the plain knitting it is worked from, as the space
   * jumpers' settle has it. But it is elastic - it stretches back to the
   * plain knitting's width, and over a head - so the pull is a soft one,
   * towards three quarters of a stitch along the round, with the ropes still
   * stopping it at the full width: a hem and a cuff draw in where nothing
   * holds them out, a neck rib stretches round the body where it must.
   */
  const { rib } = ribsOf(k, Int32Array.from({ length: n }, (_, i) => i), n);
  const ribPull = options.ribPull ?? Number(process.env.RIB_PULL ?? 0.75);
  /*
   * How far the rib gives to a pull, per unit of pull, as XPBD's compliance:
   * a fixed stiffness per pass made the rib's strength depend on how many
   * passes and substeps the settle took, so a hem drew in further the longer
   * it was solved, and never settled at any one width.
   */
  const ribCompliance = Number(process.env.RIB_COMPLIANCE ?? 2e-6);
  const rpull = Float64Array.from(ropes.map((r) => (r.kind === "before" && rib[r.a] >= 0 && rib[r.b] >= 0 ? r.length * cmPerUnit * ribPull : 0)));
  const smooth = options.smooth ?? Number(process.env.SMOOTH ?? 0.3);
  const straight = straightsOf(k, ropes, cmPerUnit, options.spans ?? (process.env.SPANS ?? "1,2,4").split(",").map(Number));
  const columnSmooth = options.columnSmooth ?? Number(process.env.COLUMN_SMOOTH ?? 0.3);
  const column = columnsOf(k, cmPerUnit, options.columnSpans ?? (process.env.COLUMN_SPANS ?? "1,2").split(",").map(Number));
  const columnShift = new Float64Array(n * 3);
  // A rib's round, drawn in, curves as much less as it is shorter.
  for (let t = 0; t < straight.b.length; t++) if (rib[straight.b[t] / 3] >= 0) straight.rest[t] *= ribPull;
  const shift = new Float64Array(n * 3);
  const centres = new Float64Array(k.rounds.length * 3);

  /*
   * Each stitch tethered to the cast-on at the top of its column, by the yarn
   * up the column between them: no rope can let it hang further than that,
   * but a few passes over the ropes alone let a long column stretch like
   * rubber. This is the long-range attachment of cloth simulations, but
   * with the pull shared: as only the lower end was moved, as if the neck
   * were held, nothing pulled back on the neck, and once the neck had turned
   * a little the tethers dragged the yoke and the body round after it with
   * nothing to stop them - the neck turned 45 degrees, and with the sleeves
   * held by the arms the turn became a tilt, the hem 1 to 2.5cm higher on
   * the wearer's left. So a taut tether moves its stitch half the way, and
   * the other half pulls its anchors the other way, shared among every
   * tether on them.
   *
   * A column that begins part way down - at a make-one, or an underarm cast
   * on - has nothing above it, and is drawn from the strand between the
   * stitches either side: it is tethered to the point halfway between their
   * anchors, by the longer of the two ways up.
   */
  const unit = (s: Stitch, across: boolean) => (across ? s.width ?? adjacentStitchDistance : s.rise ?? roundHeight) * cmPerUnit * 1.05;
  const anchor = new Int32Array(n).fill(-1);
  const other = new Int32Array(n).fill(-1);
  const reach = new Float64Array(n);
  for (const id of k.rounds[0]) if (isFabric(stitches[id])) anchor[id] = id;
  for (const st of stitches) {
    if (!isFabric(st) || anchor[st.id] === st.id) continue;
    const up = upFrom(st, stitches);
    if (!up || anchor[up.id] < 0) continue;
    if (!up.across) {
      [anchor[st.id], other[st.id], reach[st.id]] = [anchor[up.id], other[up.id], reach[up.id] + unit(st, false)];
      continue;
    }
    // The way up by the stitch before it, and by the stitch after it: along the round, over any more worked into nothing, to the first worked into one below.
    let along = unit(st, true);
    let after = -1;
    let afterReach = 0;
    for (let j = st.id + 1, seen = 0; j < n && seen < 400; j++) {
      const next = stitches[j];
      if (!isFabric(next)) {
        if (next.type === "turn") break;
        continue;
      }
      seen++;
      const nextUp = upFrom(next, stitches);
      if (!nextUp || anchor[nextUp.id] < 0) break;
      if (nextUp.across) {
        along += unit(next, true);
        continue;
      }
      [after, afterReach] = [anchor[nextUp.id], reach[nextUp.id] + unit(next, false) + along];
      break;
    }
    anchor[st.id] = anchor[up.id];
    reach[st.id] = reach[up.id] + unit(st, true);
    if (after >= 0 && after !== anchor[st.id]) [other[st.id], reach[st.id]] = [after, Math.max(reach[st.id], afterReach)];
  }
  const tethered = free.filter((id) => anchor[id] >= 0 && anchor[id] !== id);

  const thick = 0.3;
  const x = Float64Array.from(start);
  const prev = Float64Array.from(start);
  const before = new Float64Array(n * 3);
  const g = -981;
  const fps = 60;
  const substeps = Number(process.env.SUBSTEPS ?? 40);
  const iterations = Number(process.env.ITERATIONS ?? 8);
  const back = new Float64Array(n * 3);
  const backCount = new Float64Array(n);
  const anchors = [...new Set([...anchor, ...other].filter((q) => q >= 0))];
  const h = 1 / fps / substeps;
  // The same damping each second, however finely it is stepped: 0.985 a step at the original 600 steps a second.
  const damp = 0.985 ** (600 * h);
  const ribSoft = ribCompliance / (h * h);
  /*
   * The same bending and the same friction each second, however finely it is
   * stepped, as they were at 40 substeps of 8 passes: each was a share taken
   * a substep, or a touch, and so grew with the steps - at 40 substeps a round
   * was bent back four times as hard as at the 10 it was chosen at.
   */
  const perSecond = (share: number, times: number, at: number) => 1 - (1 - share) ** (at / times);
  const touches = Array.from({ length: iterations }, (_, pass) => pass % 4 === 3 || pass === iterations - 1).filter(Boolean).length * substeps;
  const keep = 1 - perSecond(1 - Number(process.env.KEEP ?? 0.25), touches, 2 * 40);
  const lambda = new Float64Array(ra.length);
  const grad = [0, 0, 0];
  const frames = Math.round((options.seconds ?? 6) * fps);
  for (let frame = 0; frame < frames; frame++) {
    before.set(x);
    for (let sub = 0; sub < substeps; sub++) {
      lambda.fill(0);
      // Verlet: on as it was going, a little damped, and gravity.
      for (const id of free) {
        const i = id * 3;
        for (let a = 0; a < 3; a++) {
          const v = (x[i + a] - prev[i + a]) * damp;
          prev[i + a] = x[i + a];
          x[i + a] += v + (a === 1 ? g * h * h : 0);
        }
      }
      for (let pass = 0; pass < iterations; pass++) {
        for (let r = 0; r < ra.length; r++) {
          const a = ra[r], c = rb[r];
          const dx = x[c] - x[a], dy = x[c + 1] - x[a + 1], dz = x[c + 2] - x[a + 2];
          const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
          let over = l > rl[r] ? l - rl[r] : l < rmin[r] ? l - rmin[r] : 0;
          if (over === 0 && rpull[r] > 0 && l > rpull[r]) {
            const dl = (-(l - rpull[r]) - ribSoft * lambda[r]) / (2 + ribSoft);
            lambda[r] += dl;
            over = -2 * dl;
          }
          if (over === 0 || l < 1e-9) continue;
          const s = (0.5 * over) / l;
          x[a] += s * dx; x[a + 1] += s * dy; x[a + 2] += s * dz;
          x[c] -= s * dx; x[c + 1] -= s * dy; x[c + 2] -= s * dz;
        }
        back.fill(0);
        backCount.fill(0);
        for (const id of tethered) {
          const i = id * 3, a = anchor[id] * 3, b = other[id] >= 0 ? other[id] * 3 : a;
          const ax = (x[a] + x[b]) / 2, ay = (x[a + 1] + x[b + 1]) / 2, az = (x[a + 2] + x[b + 2]) / 2;
          const dx = x[i] - ax, dy = x[i + 1] - ay, dz = x[i + 2] - az;
          const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (l <= reach[id]) continue;
          const f = reach[id] / l;
          const cx = (ax + dx * f - x[i]) / 2, cy = (ay + dy * f - x[i + 1]) / 2, cz = (az + dz * f - x[i + 2]) / 2;
          x[i] += cx; x[i + 1] += cy; x[i + 2] += cz;
          for (const q of b === a ? [a] : [a, b]) {
            back[q] -= cx; back[q + 1] -= cy; back[q + 2] -= cz;
            backCount[q / 3]++;
          }
        }
        for (const q of anchors) if (backCount[q]) for (let c = 0; c < 3; c++) x[q * 3 + c] += back[q * 3 + c] / backCount[q];
        // Out of the body, where any of it has gone in.
        if (pass % 4 === 3 || pass === iterations - 1) {
          for (const id of free) {
            const i = id * 3;
            const d = distanceAt(b, x[i], x[i + 1], x[i + 2], grad, fieldById[id]);
            if (d >= thick) continue;
            const push = thick - d;
            x[i] += grad[0] * push; x[i + 1] += grad[1] * push; x[i + 2] += grad[2] * push;
            // Wool on skin hardly slides: what it was doing along the surface, mostly undone.
            const vx = x[i] - prev[i], vy = x[i + 1] - prev[i + 1], vz = x[i + 2] - prev[i + 2];
            const vn = vx * grad[0] + vy * grad[1] + vz * grad[2];
            prev[i] = x[i] - (vx - vn * grad[0]) * keep - Math.max(0, vn) * grad[0];
            prev[i + 1] = x[i + 1] - (vy - vn * grad[1]) * keep - Math.max(0, vn) * grad[1];
            prev[i + 2] = x[i + 2] - (vz - vn * grad[2]) * keep - Math.max(0, vn) * grad[2];
          }
        }
      }
      /*
       * Knitting is springy: it curves round a body, but does not fold. Each
       * round is bent a little back towards its curve as knitted, all at once
       * (so nothing is handed on round it): a stitch moved towards where it
       * lay between the stitches 1, 2 and 4 either side of it, and they the
       * other way, as much as it moves. That unbends the round, hardly
       * changing its length, so it takes up its slack by its stitches
       * bunching, as knitting does, and not by pleating. Only the ropes held
       * it before - they stop a round stretching, nothing else - and it lay
       * in pleats down the back, the rounds sagging between them, wherever it
       * had more room than the body; the bending ties of the space jumpers'
       * settle (two stitches apart, which resist a round shortening as much
       * as folding) only made the pleats fewer and deeper.
       */
      if (smooth > 0) {
        shift.fill(0);
        centres.fill(0);
        k.rounds.forEach((_, r) => {
          const ids = straight.fabric[r];
          for (const id of ids) for (let d = 0; d < 3; d++) centres[r * 3 + d] += x[id * 3 + d] / ids.length;
        });
        const { a, b, c, rest, round } = straight;
        for (let t = 0; t < a.length; t++) {
          const i = a[t], j = b[t], q = c[t], o = round[t] * 3;
          // Towards the middle of its round, square to the round there: where the round as knitted curves.
          const tx = x[q] - x[i], ty = x[q + 1] - x[i + 1], tz = x[q + 2] - x[i + 2];
          let ix = centres[o] - x[j], iy = centres[o + 1] - x[j + 1], iz = centres[o + 2] - x[j + 2];
          const along = (ix * tx + iy * ty + iz * tz) / (tx * tx + ty * ty + tz * tz || 1);
          [ix, iy, iz] = [ix - along * tx, iy - along * ty, iz - along * tz];
          const l = Math.hypot(ix, iy, iz) || 1;
          const want = [(rest[t] * ix) / l, (rest[t] * iy) / l, (rest[t] * iz) / l];
          for (let d = 0; d < 3; d++) {
            const C = (x[i + d] - 2 * x[j + d] + x[q + d] - want[d]) / 6;
            shift[i + d] -= C;
            shift[j + d] += 2 * C;
            shift[q + d] -= C;
          }
        }
        const pull = perSecond(smooth / straight.spans, substeps, 40);
        for (const id of free) for (let d = 0; d < 3; d++) x[id * 3 + d] += pull * shift[id * 3 + d];
      }
      /*
       * And up each column. Bent only along its rounds, knitting folded
       * freely along a round - a crease round the jumper cost nothing - and
       * the neck's rib, held round the neck and pushed down at the front,
       * creased round by round into a pleat a few millimetres high, its
       * cast-on turned over and out. So each column too is bent back towards
       * its curve as knitted, the same way: as stiff up a column as round a
       * round. A column's curve is the middle stitch's distance from the
       * line of the other two, whichever way it is bent: knitted, the
       * columns are nearly straight.
       */
      if (columnSmooth > 0) {
        columnShift.fill(0);
        const { a, b, c, rest } = column;
        for (let t = 0; t < a.length; t++) {
          const i = a[t], j = b[t], q = c[t];
          const dx = x[i] - 2 * x[j] + x[q], dy = x[i + 1] - 2 * x[j + 1] + x[q + 1], dz = x[i + 2] - 2 * x[j + 2] + x[q + 2];
          const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (l <= rest[t]) continue;
          const f = (1 - rest[t] / l) / 6;
          const C = [dx * f, dy * f, dz * f];
          for (let d = 0; d < 3; d++) {
            columnShift[i + d] -= C[d];
            columnShift[j + d] += 2 * C[d];
            columnShift[q + d] -= C[d];
          }
        }
        const pull = perSecond(columnSmooth / column.spans, substeps, 40);
        for (const id of free) for (let d = 0; d < 3; d++) x[id * 3 + d] += pull * columnShift[id * 3 + d];
      }
    }
    let moved = 0;
    for (const id of free) moved += Math.hypot(x[id * 3] - before[id * 3], x[id * 3 + 1] - before[id * 3 + 1], x[id * 3 + 2] - before[id * 3 + 2]);
    options.onFrame?.(frame, moved / free.length);
    if (process.env.TRACE && frame % 15 === 0) {
      const neck = k.rounds[0].filter((id) => isFabric(stitches[id]));
      const front = neck[Math.floor(neck.length / 2)];
      const deg = (id: number) => (Math.atan2(x[id * 3], x[id * 3 + 2]) * 180) / Math.PI;
      const hemRound = k.rounds[k.roundPieces.lastIndexOf("body") - 2].filter((id) => isFabric(stitches[id]));
      const side = (sign: number) => {
        const ys = hemRound.filter((id) => sign * x[id * 3] > 10).map((id) => x[id * 3 + 1]);
        return ys.reduce((a, y) => a + y, 0) / ys.length;
      };
      const sleeve = (piece: string) => {
        const ids = k.rounds.flatMap((round, r) => (k.roundPieces[r] === piece ? round : [])).filter((id) => isFabric(stitches[id]));
        return ids.reduce((a, id) => a + x[id * 3 + 1], 0) / ids.length;
      };
      const divide = k.rounds[k.roundPieces.indexOf("body")].filter((id) => isFabric(stitches[id]));
      console.log(`t ${(frame / 60).toFixed(2)}s neck front at ${deg(front).toFixed(1)} deg, divide front at ${deg(divide[Math.floor(divide.length / 2)]).toFixed(1)}, hem left-right ${(side(1) - side(-1)).toFixed(2)}, sleeves L-R ${(sleeve("sleeve-left") - sleeve("sleeve-right")).toFixed(2)}`);
    }
    if (process.env.SLEEVE_TRACE && frame % 15 === 0) {
      // How far each sleeve's lower part reaches down the arm, against its knitted length: near 1, hanging; near 0, folded up on itself.
      const reach = (piece: string) => {
        const rs = k.rounds.map((_, r) => r).filter((r) => k.roundPieces[r] === piece);
        const cy = (r: number) => {
          const ids = k.rounds[r].filter((id) => isFabric(stitches[id]));
          return ids.reduce((a, id) => a + x[id * 3 + 1], 0) / ids.length;
        };
        const lower = rs.slice(Math.floor(rs.length * 0.6));
        return (cy(lower[0]) - cy(lower[lower.length - 1])) / (lower.length * roundHeight * cmPerUnit);
      };
      console.log(`t ${(frame / 60).toFixed(2)}s lower sleeve reach right ${reach("sleeve-right").toFixed(2)} left ${reach("sleeve-left").toFixed(2)}`);
    }
    if (process.env.DEBUG && frame % 6 === 0) {
      let inside = 0, deep = 0;
      for (const id of free) {
        const d = distanceAt(b, x[id * 3], x[id * 3 + 1], x[id * 3 + 2], undefined, fieldById[id]);
        if (d < 0) inside++;
        if (d < -1) deep++;
      }
      const neck = k.rounds[0].filter((id) => isFabric(stitches[id]));
      const ny = neck.reduce((a, id) => a + x[id * 3 + 1], 0) / neck.length;
      let maxStretch = 0;
      for (let r = 0; r < ra.length; r++) maxStretch = Math.max(maxStretch, Math.hypot(x[rb[r]] - x[ra[r]], x[rb[r] + 1] - x[ra[r] + 1], x[rb[r] + 2] - x[ra[r] + 2]) / rl[r]);
      if (frame === frames - 1 || frame === 0) {
        const worst = [...ra.keys()].map((r) => ({ r, s: Math.hypot(x[rb[r]] - x[ra[r]], x[rb[r] + 1] - x[ra[r] + 1], x[rb[r] + 2] - x[ra[r] + 2]) / rl[r] })).sort((p, q) => q.s - p.s).slice(0, 8);
        const pieceOf: string[] = [];
        k.rounds.forEach((round, r) => round.forEach((id) => (pieceOf[id] = k.roundPieces[r] + "@" + r)));
        for (const w of worst) console.log(`  rope ${ropes[w.r].kind} ${pieceOf[ropes[w.r].a]} - ${pieceOf[ropes[w.r].b]} x${w.s.toFixed(1)} at y ${x[ra[w.r] + 1].toFixed(1)}`);
      }
      console.log(`frame ${frame}: neck y ${ny.toFixed(2)} inside ${inside} deep ${deep} max stretch ${maxStretch.toFixed(2)}`);
    }
  }
  return Float32Array.from(x);
};
