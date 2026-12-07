import type { Knitting } from "../knitting/pattern/knitting";
import { isFabric, seen, worksInto } from "../knitting/pattern/Stitch";

/**
 * A jumper as it hangs when worn, settled on a body by experiments/settle,
 * kept small enough to send with the site: each piece as a surface, its
 * place in space by how far down the piece and how far round it - a grid
 * of points, in centimetres, read between them. A jumper of the same
 * construction and size at another tension has the same pieces with more
 * or fewer stitches, and takes its shape from the same surfaces.
 *
 * A piece's place down it is counted in whole rounds, a short row's between
 * the whole rounds either side of it: counted in rows, the short rows at the
 * back pushed the front's rounds after them as far down, leaving a gap at the
 * front between those rounds and the ones they are worked into.
 *
 * The short rows rise two or three centimetres at the back between those
 * two whole rounds, so the yoke's surface has a row for every whole round:
 * fewer, and the rise was smoothed over the rounds either side, which stood
 * apart from each other and from the rib, the short rows bunched between.
 *
 * And read part by part: the yoke's neck, its short rows and the rest; the
 * body's and each sleeve's plain rounds and their rib - each part read off
 * the same part of the surface. Their shares of a piece's rounds change with
 * the tension: a rib has six rounds at least, so read as one, a loose
 * tension's neck rib was read off the top of its yoke, and the yoke below it
 * off further down.
 */

export const WORN_PIECES = ["yoke", "body", "sleeve-right", "sleeve-left"] as const;
/** Rows down and points round each piece's grid - but the yoke's rows, which are its whole rounds, one a round. */
const GRID: Record<(typeof WORN_PIECES)[number], [number, number]> = {
  yoke: [40, 96],
  body: [56, 96],
  "sleeve-right": [56, 48],
  "sleeve-left": [56, 48],
};
/** How far down a piece, as a share of its rounds, a stitch's place round it comes to its share of its round, from where the stitch it is worked into is. */
const LAG = 0.08;
const MAGIC = 0x4e524f57; // "WORN": the surfaces only, read as one
const MAGIC_PARTS = 0x3552574e; // "NWR5": round each piece by where each stitch's column comes from; in whole rounds, the yoke a row a round, with where each piece's parts meet

/**
 * Where each fabric stitch is on its piece, by stitch id: `t` down it, from
 * 0 at its first round to 1 at its last, counted in whole rounds - the short
 * rows between two whole rounds evenly up each column - and `u` round it,
 * from 0 to 1 from the start of the round, by where the stitch it is worked
 * into is (see below), a short row's stitch at that place. `whole` marks the rounds that go all the way
 * round; `rowOf` is each round's place in whole rounds, of `rowsOf` its
 * piece's.
 */
export const placesOf = (k: Pick<Knitting, "stitches" | "rounds" | "roundPieces" | "roundKinds">) => {
  const { stitches, rounds, roundPieces, roundKinds } = k;
  const n = stitches.length;
  const t = new Float32Array(n).fill(NaN);
  const u = new Float32Array(n).fill(NaN);
  const fab = rounds.map((round) => round.filter((id) => isFabric(stitches[id])));
  const whole = rounds.map((_, r) => (roundKinds[r] ?? "round") === "round");
  const rowsOf: Record<string, number> = {};
  const rowOf = fab.map((ids, r) => (ids.length && whole[r] ? (rowsOf[roundPieces[r]] = (rowsOf[roundPieces[r]] ?? 0) + 1) - 1 : -1));
  const roundOf = new Int32Array(n).fill(-1);
  fab.forEach((ids, r) => ids.forEach((id) => (roundOf[id] = r)));
  /*
   * Short rows between the whole rounds either side of them: evenly, round
   * by round - and then, stitch by stitch, evenly up each column, so that
   * where only a few short rows pass, near their turns, those few share the
   * way between the two rounds and do not leave most of it empty.
   */
  const rowAt = new Float64Array(n).fill(NaN);
  for (let r = 0; r < fab.length; r++) {
    if (!fab[r].length || whole[r]) continue;
    let end = r;
    while (end < fab.length && fab[end].length && !whole[end] && roundPieces[end] === roundPieces[r]) end++;
    let above = r - 1;
    while (above >= 0 && !(rowOf[above] >= 0 && whole[above] && roundPieces[above] === roundPieces[r])) above--;
    const from = above < 0 ? -1 : rowOf[above];
    for (let q = r; q < end; q++) rowOf[q] = from + (q - r + 1) / (end - r + 1);
    if (end < fab.length && whole[end] && roundPieces[end] === roundPieces[r]) {
      const inBlock = (id: number) => roundOf[id] >= r && roundOf[id] < end;
      for (const id of fab[end]) {
        const chain: number[] = [];
        for (let at = id; ; ) {
          const up = worksInto(stitches[at]).find(inBlock);
          if (up === undefined || chain.includes(up)) break;
          chain.push(up);
          at = up;
        }
        chain.forEach((c, i) => (rowAt[c] = from + (chain.length - i) / (chain.length + 1)));
      }
    }
    r = end - 1;
  }
  /*
   * Round the piece: where the stitch it is worked into is, eased towards its
   * own share of the way round its round over the next LAG of the piece's
   * rounds. Taken straight from its place in its round, a round that made
   * its increases bunched together - as a fitted yoke does, where the body
   * needs the room - moved every stitch after them round at once, and laid
   * on a surface whose rounds made theirs elsewhere (another tension's), a
   * stitch stood apart from the stitch it is worked into. A stitch worked
   * into nothing - a make-one, an underarm cast on - goes between its
   * neighbours; a piece's first round, by its share.
   */
  const ease = (piece: string) => Math.min(1, 1 / (LAG * Math.max(1, rowsOf[piece] ?? 1)));
  const wrap = (d: number) => d - Math.round(d);
  const fromBelow = (id: number, piece: string) => {
    let sx = 0, sy = 0, any = false;
    for (const q of worksInto(stitches[id])) {
      if (Number.isNaN(u[q]) || roundPieces[roundOf[q]] !== piece) continue;
      sx += Math.cos(2 * Math.PI * u[q]);
      sy += Math.sin(2 * Math.PI * u[q]);
      any = true;
    }
    return any ? (Math.atan2(sy, sx) / (2 * Math.PI) + 1) % 1 : NaN;
  };
  fab.forEach((ids, r) => {
    if (!ids.length) return;
    const piece = roundPieces[r];
    const rows = rowsOf[piece];
    const below = ids.map((id) => fromBelow(id, piece));
    if (!whole[r]) {
      // A short row: where the stitch below it is, or the stitch before it.
      ids.forEach((id, c) => (u[id] = Number.isNaN(below[c]) ? (c ? u[ids[c - 1]] : 0) : below[c]));
    } else if (below.every(Number.isNaN)) {
      ids.forEach((id, c) => (u[id] = (c + 0.5) / ids.length));
    } else {
      // Unwrapped round the round, the gaps filled in between the stitches either side.
      const known = below.map((v, c) => [c, v] as const).filter(([, v]) => !Number.isNaN(v));
      const line = new Float64Array(ids.length).fill(NaN);
      let last = known[0][1];
      for (const [c, v] of known) last = line[c] = last + wrap(v - last);
      const n = ids.length;
      known.forEach(([c], i) => {
        const [c2, v2] = i + 1 < known.length ? [known[i + 1][0], line[known[i + 1][0]]] : [known[0][0] + n, line[known[0][0]] + 1];
        for (let q = c + 1; q < c2; q++) line[q % n] = line[c] + ((q - c) / (c2 - c)) * (v2 - line[c]) - (q >= n ? 1 : 0);
      });
      const k = ease(piece);
      ids.forEach((id, c) => {
        const share = (c + 0.5) / n;
        u[id] = (((line[c] + k * wrap(share - line[c])) % 1) + 1) % 1;
      });
    }
    ids.forEach((id) => (t[id] = rows > 1 ? (Number.isNaN(rowAt[id]) ? rowOf[r] : rowAt[id]) / (rows - 1) : 0));
  });
  return { t, u, fab, whole, rowOf, rowsOf };
};

/**
 * Where each piece's parts meet, as places down it (as `t` in placesOf): two
 * a piece. The yoke's at the whole rounds either side of its short rows - the
 * last of its neck, rib or cast-on, and the first of the rest - so that its
 * short rows are read off the short rows' part of the surface, whatever the
 * tension; and a neck with no rib, its cast-on at the foot of the rib, as
 * its short rows come straight after it. The body's and the sleeves' both
 * where their rib begins, at the half round. NaN where a piece has no such
 * parts.
 */
export const partsOf = (k: Pick<Knitting, "stitches" | "rounds" | "roundPieces" | "roundKinds">, places = placesOf(k)): Float32Array => {
  const { fab, whole, rowOf, rowsOf } = places;
  const out = new Float32Array(WORN_PIECES.length * 2).fill(NaN);
  WORN_PIECES.forEach((piece, p) => {
    const rows = rowsOf[piece];
    if (!rows || rows < 2) return;
    const at = (row: number) => (row - 0.5) / (rows - 1);
    const mine = fab.map((_, r) => r).filter((r) => k.roundPieces[r] === piece && fab[r].length);
    if (piece === "yoke") {
      const first = mine.findIndex((r) => !whole[r]);
      if (first < 1) return;
      const above = rowOf[mine[first - 1]];
      out[p * 2] = above / (rows - 1);
      out[p * 2 + 1] = (above + 1) / (rows - 1);
    } else {
      const rib = mine.find((r) => fab[r].some((id) => seen(k.stitches[id]) === "p1"));
      if (rib === undefined) return;
      out[p * 2] = out[p * 2 + 1] = at(rowOf[rib]);
    }
  });
  return out;
};

/** A place down a piece, from its parts as one knitting has them (`from`) to its parts as another has them (`to`): linear within each part. */
const throughParts = (t: number, from: [number, number], to: [number, number]): number => {
  if (![...from, ...to].every(Number.isFinite)) return t;
  const knots = [[0, 0], [from[0], to[0]], [from[1], to[1]], [1, 1]];
  for (let i = 1; i < knots.length; i++) {
    const [a, A] = knots[i - 1];
    const [b, B] = knots[i];
    if (t > b && i < knots.length - 1) continue;
    return b > a ? A + ((t - a) / (b - a)) * (B - A) : B;
  }
  return t;
};

/** The surfaces of a jumper settled at `cm` (three numbers a stitch, by id), packed to send. */
export const packWorn = (k: Knitting, cm: Float32Array): ArrayBuffer => {
  const places = placesOf(k);
  const { t, u, fab, whole } = places;
  const grids = WORN_PIECES.map((piece) => {
    const list = fab.map((_, r) => r).filter((r) => k.roundPieces[r] === piece && whole[r] && fab[r].length > 2);
    // The yoke a row a whole round, so its short rows' rise at the back, all between two rounds, is not smoothed over the rounds either side.
    const [R, C] = piece === "yoke" ? [Math.max(2, list.length), GRID.yoke[1]] : GRID[piece];
    const out = new Float32Array(R * C * 3);
    if (!list.length) return out;
    // Each whole round, read round at C evenly spaced places.
    const around = (r: number) => {
      const ids = [...fab[r]].sort((a, b) => u[a] - u[b]);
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
  // A header - each grid's size, then where each piece's parts meet - then each grid as millimetres in sixteen bits.
  const header = 2 + WORN_PIECES.length * 4;
  const points = grids.reduce((a, g) => a + g.length, 0);
  const buffer = new ArrayBuffer(header * 4 + points * 2);
  const head = new Uint32Array(buffer, 0, 2 + WORN_PIECES.length * 2);
  head[0] = MAGIC_PARTS;
  head[1] = WORN_PIECES.length;
  WORN_PIECES.forEach((piece, p) => [head[2 + p * 2], head[3 + p * 2]] = [grids[p].length / (GRID[piece][1] * 3), GRID[piece][1]]);
  new Float32Array(buffer, (2 + WORN_PIECES.length * 2) * 4, WORN_PIECES.length * 2).set(partsOf(k, places));
  const body = new Int16Array(buffer, header * 4, points);
  let o = 0;
  for (const g of grids) for (let v = 0; v < g.length; v++) body[o++] = Math.round(g[v] * 10);
  return buffer;
};

export interface Worn {
  /** Each piece's surface, and where its parts meet down it (see partsOf), if the file says. */
  pieces: Record<string, { rows: number; cols: number; at: Float32Array; parts?: [number, number] }>;
}

export const unpackWorn = (buffer: ArrayBuffer): Worn => {
  const head = new Uint32Array(buffer, 0, 2);
  if (head[0] !== MAGIC && head[0] !== MAGIC_PARTS) throw new Error("not a worn jumper");
  const count = head[1];
  const sizes = new Uint32Array(buffer, 8, count * 2);
  let offset = 8 + count * 8;
  const parts = head[0] === MAGIC_PARTS ? new Float32Array(buffer, offset, count * 2) : undefined;
  if (parts) offset += count * 8;
  const pieces: Worn["pieces"] = {};
  for (let p = 0; p < count; p++) {
    const [rows, cols] = [sizes[p * 2], sizes[p * 2 + 1]];
    const raw = new Int16Array(buffer, offset, rows * cols * 3);
    pieces[WORN_PIECES[p]] = { rows, cols, at: Float32Array.from(raw, (v) => v / 10), parts: parts && [parts[p * 2], parts[p * 2 + 1]] };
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
  const places = placesOf(k);
  const { t, u } = places;
  const mine = partsOf(k, places);
  const out = Float32Array.from(fallback);
  k.stitches.forEach((_, id) => {
    const piece = k.roundPieces[roundOfStitch(k, id)] ?? "";
    const grid = worn.pieces[piece];
    if (!grid || !Number.isFinite(t[id])) return;
    const { rows, cols, at, parts } = grid;
    const p = WORN_PIECES.indexOf(piece as (typeof WORN_PIECES)[number]);
    const down = parts ? throughParts(t[id], [mine[p * 2], mine[p * 2 + 1]], parts) : t[id];
    const y = Math.max(0, Math.min(1, down)) * (rows - 1);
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

/**
 * Every stitch's place as worn, as wornPositions lays it, with the fallback -
 * the places to keep for what the surfaces do not place - worked out only if
 * they leave a fabric stitch without one: for none of the site's jumpers, at
 * any tension tried, and so, for the pose, two or three tenths of a second a
 * knit not spent. Else a step, which nothing reads but to pass it on, is
 * where the stitch before it is, as earth/twin puts a step.
 */
export const wornPositionsOr = (k: Knitting, worn: Worn, cmPerUnit: number, fallback: () => Float32Array): Float32Array => {
  const at = wornPositions(k, worn, cmPerUnit, new Float32Array(k.stitches.length * 3).fill(NaN));
  const placed = (id: number) => Number.isFinite(at[id * 3]) && Number.isFinite(at[id * 3 + 1]) && Number.isFinite(at[id * 3 + 2]);
  const otherwise = k.stitches.some((stitch, id) => isFabric(stitch) && !placed(id)) ? fallback() : undefined;
  for (let id = 0; id < k.stitches.length; id++) {
    if (placed(id)) continue;
    for (let a = 0; a < 3; a++) at[id * 3 + a] = otherwise ? otherwise[id * 3 + a] : id > 0 ? at[(id - 1) * 3 + a] : 0;
  }
  return at;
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
