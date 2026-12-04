import type { Knitting } from "../knitting/pattern/knitting";
import { isFabric, worksInto } from "../knitting/pattern/Stitch";

/**
 * A jumper as it hangs when worn, settled on a body by experiments/settle,
 * kept small enough to send with the site: each piece as a surface, its
 * place in space by how far down the piece and how far round it - a grid
 * of points, in centimetres, read between them. A jumper of the same
 * construction and size at another tension has the same pieces with more
 * or fewer stitches, and takes its shape from the same surfaces.
 */

export const WORN_PIECES = ["yoke", "body", "sleeve-right", "sleeve-left"] as const;
/** Rows down and points round each piece's grid. */
const GRID: Record<(typeof WORN_PIECES)[number], [number, number]> = {
  yoke: [40, 96],
  body: [56, 96],
  "sleeve-right": [56, 48],
  "sleeve-left": [56, 48],
};
const MAGIC = 0x4e524f57; // "WORN"

/**
 * Where each fabric stitch is on its piece, by stitch id: `t` down it, from
 * 0 at its first round to 1 at its last, and `u` round it, from 0 to 1 from
 * the start of the round - a short row's stitch at the place of the stitch
 * it is worked into. `whole` marks the rounds that go all the way round.
 */
export const placesOf = (k: Pick<Knitting, "stitches" | "rounds" | "roundPieces" | "roundKinds">) => {
  const { stitches, rounds, roundPieces, roundKinds } = k;
  const n = stitches.length;
  const t = new Float32Array(n).fill(NaN);
  const u = new Float32Array(n).fill(NaN);
  const column = new Int32Array(n).fill(-1);
  const fab = rounds.map((round) => round.filter((id) => isFabric(stitches[id])));
  const rowsOf: Record<string, number> = {};
  const rowOf = fab.map((ids, r) => (ids.length ? (rowsOf[roundPieces[r]] = (rowsOf[roundPieces[r]] ?? 0) + 1) - 1 : -1));
  const whole = rounds.map((_, r) => (roundKinds[r] ?? "round") === "round");
  let width = 1;
  fab.forEach((ids, r) => {
    if (!ids.length) return;
    if (whole[r]) width = ids.length;
    const rows = rowsOf[roundPieces[r]];
    ids.forEach((id, c) => {
      const below = worksInto(stitches[id]).find((p) => column[p] >= 0);
      column[id] = whole[r] || below === undefined ? c : column[below];
      u[id] = (column[id] + 0.5) / width;
      t[id] = rows > 1 ? rowOf[r] / (rows - 1) : 0;
    });
  });
  return { t, u, fab, whole, rowOf, rowsOf };
};

/** The surfaces of a jumper settled at `cm` (three numbers a stitch, by id), packed to send. */
export const packWorn = (k: Knitting, cm: Float32Array): ArrayBuffer => {
  const { t, u, fab, whole } = placesOf(k);
  const grids = WORN_PIECES.map((piece) => {
    const [R, C] = GRID[piece];
    const list = fab.map((_, r) => r).filter((r) => k.roundPieces[r] === piece && whole[r] && fab[r].length > 2);
    const out = new Float32Array(R * C * 3);
    if (!list.length) return out;
    // Each whole round, read round at C evenly spaced places.
    const around = (r: number) => {
      const ids = fab[r];
      const at = new Float32Array(C * 3);
      for (let j = 0; j < C; j++) {
        const want = (j + 0.5) / C;
        let i = ids.findIndex((id) => u[id] > want);
        if (i < 0) i = ids.length;
        const [a, b] = [ids[(i - 1 + ids.length) % ids.length], ids[i % ids.length]];
        const [ua, ub] = [u[a] - (i === 0 ? 1 : 0), u[b] + (i === ids.length ? 1 : 0)];
        const f = ub > ua ? (want - ua) / (ub - ua) : 0;
        for (let x = 0; x < 3; x++) at[j * 3 + x] = cm[a * 3 + x] * (1 - f) + cm[b * 3 + x] * f;
      }
      return at;
    };
    const rows = list.map((r) => ({ t: t[fab[r][0]], at: around(r) }));
    for (let i = 0; i < R; i++) {
      const want = i / (R - 1);
      let hi = rows.findIndex((row) => row.t >= want);
      if (hi < 0) hi = rows.length - 1;
      const lo = Math.max(0, hi - 1);
      const span = rows[hi].t - rows[lo].t;
      const f = span > 0 ? Math.max(0, Math.min(1, (want - rows[lo].t) / span)) : 0;
      for (let v = 0; v < C * 3; v++) out[i * C * 3 + v] = rows[lo].at[v] * (1 - f) + rows[hi].at[v] * f;
    }
    return out;
  });
  symmetric(grids);
  // A header, then each grid as millimetres in sixteen bits.
  const header = 2 + WORN_PIECES.length * 2;
  const points = grids.reduce((a, g) => a + g.length, 0);
  const buffer = new ArrayBuffer(header * 4 + points * 2);
  const head = new Uint32Array(buffer, 0, header);
  head[0] = MAGIC;
  head[1] = WORN_PIECES.length;
  WORN_PIECES.forEach((piece, p) => [head[2 + p * 2], head[3 + p * 2]] = GRID[piece]);
  const body = new Int16Array(buffer, header * 4, points);
  let o = 0;
  for (const g of grids) for (let v = 0; v < g.length; v++) body[o++] = Math.round(g[v] * 10);
  return buffer;
};

/**
 * The jumper made the same on its left as its right, as the body it settled
 * on and the knitting are: each of the yoke and the body averaged with its
 * own mirror image, and each sleeve with the other's. Settled, it comes out
 * a little lopsided - its hem a centimetre or two higher on one side, more
 * the bigger it is - because the knitting goes round one way, and the
 * settle with it. Where each piece's middle line is (the start of its
 * rounds, at the back or under the arm) is found by looking: the mirror
 * that fits it best.
 */
const symmetric = (grids: Float32Array[]) => {
  const mirrorOf = (g: Float32Array, cols: number, s: number, i: number, j: number) => {
    const k = (i * cols + ((((s - j) % cols) + cols) % cols)) * 3;
    return [-g[k], g[k + 1], g[k + 2]];
  };
  // The mirror line, as the s for which column j's mirror is column s - j: the one that brings a's mirror closest to b.
  const bestMirror = (a: Float32Array, b: Float32Array, rows: number, cols: number) => {
    let best = 0;
    let bestErr = Infinity;
    for (let s = 0; s < cols; s++) {
      let err = 0;
      for (let i = 0; i < rows; i++)
        for (let j = 0; j < cols; j++) {
          const m = mirrorOf(a, cols, s, i, j);
          const k = (i * cols + j) * 3;
          err += Math.hypot(m[0] - b[k], m[1] - b[k + 1], m[2] - b[k + 2]);
        }
      if (err < bestErr) [best, bestErr] = [s, err];
    }
    return best;
  };
  const average = (a: Float32Array, b: Float32Array, rows: number, cols: number) => {
    const s = bestMirror(b, a, rows, cols);
    const out = new Float32Array(a.length);
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        const m = mirrorOf(b, cols, s, i, j);
        const k = (i * cols + j) * 3;
        for (let x = 0; x < 3; x++) out[k + x] = (a[k + x] + m[x]) / 2;
      }
    return { out, s };
  };
  const at = (piece: (typeof WORN_PIECES)[number]) => WORN_PIECES.indexOf(piece);
  for (const piece of ["yoke", "body"] as const) {
    const [rows, cols] = GRID[piece];
    const g = grids[at(piece)];
    if (g.some((v) => v !== 0)) grids[at(piece)] = average(g, g, rows, cols).out;
  }
  const [rows, cols] = GRID["sleeve-right"];
  const [r, l] = [grids[at("sleeve-right")], grids[at("sleeve-left")]];
  if (r.some((v) => v !== 0) && l.some((v) => v !== 0)) {
    const { out, s } = average(r, l, rows, cols);
    grids[at("sleeve-right")] = out;
    const left = new Float32Array(out.length);
    for (let i = 0; i < rows; i++)
      for (let j = 0; j < cols; j++) {
        const m = mirrorOf(out, cols, s, i, j);
        left.set(m, (i * cols + j) * 3);
      }
    grids[at("sleeve-left")] = left;
  }
};

export interface Worn {
  pieces: Record<string, { rows: number; cols: number; at: Float32Array }>;
}

export const unpackWorn = (buffer: ArrayBuffer): Worn => {
  const head = new Uint32Array(buffer, 0, 2);
  if (head[0] !== MAGIC) throw new Error("not a worn jumper");
  const count = head[1];
  const sizes = new Uint32Array(buffer, 8, count * 2);
  let offset = 8 + count * 8;
  const pieces: Worn["pieces"] = {};
  for (let p = 0; p < count; p++) {
    const [rows, cols] = [sizes[p * 2], sizes[p * 2 + 1]];
    const raw = new Int16Array(buffer, offset, rows * cols * 3);
    pieces[WORN_PIECES[p]] = { rows, cols, at: Float32Array.from(raw, (v) => v / 10) };
    offset += rows * cols * 3 * 2;
  }
  return { pieces };
};

/**
 * Every fabric stitch's place as worn, three numbers a stitch by id, in the
 * knitting's own units: its piece's surface read where the stitch is on it.
 * Anything else - a step, a stitch of a piece the surfaces do not have - is
 * left at `fallback`'s place.
 */
export const wornPositions = (k: Knitting, worn: Worn, cmPerUnit: number, fallback: Float32Array): Float32Array => {
  const { t, u } = placesOf(k);
  const out = Float32Array.from(fallback);
  k.stitches.forEach((_, id) => {
    const grid = worn.pieces[k.roundPieces[roundOfStitch(k, id)] ?? ""];
    if (!grid || !Number.isFinite(t[id])) return;
    const { rows, cols, at } = grid;
    const y = Math.max(0, Math.min(1, t[id])) * (rows - 1);
    const i = Math.min(rows - 2, Math.floor(y));
    const fy = y - i;
    const x = u[id] * cols - 0.5;
    const j = Math.floor(x);
    const fx = x - j;
    const [j0, j1] = [((j % cols) + cols) % cols, (((j + 1) % cols) + cols) % cols];
    for (let a = 0; a < 3; a++) {
      const p = (r: number, c: number) => at[(r * cols + c) * 3 + a];
      const top = p(i, j0) * (1 - fx) + p(i, j1) * fx;
      const bottom = p(i + 1, j0) * (1 - fx) + p(i + 1, j1) * fx;
      out[id * 3 + a] = (top * (1 - fy) + bottom * fy) / cmPerUnit;
    }
  });
  return out;
};

const roundOf = new WeakMap<object, Int32Array>();
const roundOfStitch = (k: Pick<Knitting, "stitches" | "rounds">, id: number): number => {
  let map = roundOf.get(k.stitches);
  if (!map) {
    map = new Int32Array(k.stitches.length).fill(-1);
    k.rounds.forEach((round, r) => round.forEach((s) => (map![s] = r)));
    roundOf.set(k.stitches, map);
  }
  return map[id];
};
