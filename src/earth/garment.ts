import type { Knitting } from "../knitting/pattern/knitting";
import { isFabric, worksInto } from "../knitting/pattern/Stitch";

/*
 * This site's knitting as the space site's maps read a jumper
 * (jumpers.whichlooklike.space, src/garment/garment.ts): its fabric stitches
 * numbered afresh, round by round, so that each round's stitches run on from
 * its first - a yoke's and the body's from the middle of the back, a
 * sleeve's from the middle of its underarm, as the knitting already has
 * them, and a short row's in order round the jumper whichever way it was
 * worked. Only what the maps (conformal.ts, spread.ts, fold.ts, transfer.ts)
 * read is here.
 */

/** As the space site numbers them: each rib a piece of its own, the neck's, the hem's and each cuff's. */
export const Piece = { Neck: 0, Yoke: 1, Body: 2, Hem: 3, SleeveRight: 4, CuffRight: 5, SleeveLeft: 6, CuffLeft: 7 } as const;
/** The rib knitted from each piece's edge, as its own piece. */
const ribPiece: Record<number, number> = { [Piece.Yoke]: Piece.Neck, [Piece.Body]: Piece.Hem, [Piece.SleeveRight]: Piece.CuffRight, [Piece.SleeveLeft]: Piece.CuffLeft };
export const Kind = { Knit: 0, Rib: 1, CastOn: 4, PickUp: 5 } as const;

export interface Round {
  piece: number;
  /** The first stitch's number: a round's stitches are numbered on from it. */
  start: number;
  length: number;
  rib: boolean;
  /** A short row: its ends do not meet. */
  open?: boolean;
}

export interface Garment {
  count: number;
  rounds: Round[];
  piece: Uint8Array;
  kind: Uint8Array;
  /** Each stitch's round, as an index into rounds. */
  round: Uint32Array;
  /** How far round its round each stitch is, rising from 0 to 1 (a short row's across the middle of the back from below 0). */
  fraction: Float32Array;
  /** What each stitch is worked into, -1 for nothing; `below` the same, but a make-one takes its neighbour's, so the fabric has no holes. */
  into: Int32Array;
  below: Int32Array;
  counts: { neck: number; body: number; back: number; underarm: number; sleeveTop: number };
  stitchCm: number;
  rowCm: number;
  /** Where each stitch hangs, in cm, y up: three numbers a stitch. */
  position: Float32Array;
  /** Each stitch's place in the site's fabric (its index there), and back. */
  fabric: Int32Array;
  ofFabric: Int32Array;
  /** Which way round each sleeve runs against the shoulder it is knitted from, and the middle of the body's side under it, in body stitches from the back marker. */
  sleeves: Map<number, { way: number; side: number }>;
}

const pieces: Record<string, number> = { yoke: Piece.Yoke, body: Piece.Body, "sleeve-right": Piece.SleeveRight, "sleeve-left": Piece.SleeveLeft };

/**
 * The garment of a knitting, given each stitch id's place in the fabric
 * (-1 for a step), each fabric stitch's rib (-1 for none) and longitude in
 * degrees (fabric.ts's: only to put a short row's stitches in order), where
 * each stitch id hangs in cm, and the tension.
 */
export const garmentOf = (
  knitting: Pick<Knitting, "stitches" | "rounds" | "roundPieces" | "roundKinds">,
  fabricIndex: ArrayLike<number>,
  rib: ArrayLike<number>,
  lon: ArrayLike<number>,
  positions: ArrayLike<number>,
  stitchCm: number,
  rowCm: number,
): Garment => {
  const { stitches, rounds: knitRounds, roundPieces, roundKinds } = knitting;
  const n = rib.length;
  const order: number[] = [];
  const rounds: Round[] = [];
  const fractions: number[] = [];
  knitRounds.forEach((round, r) => {
    let ids = round.filter((id) => isFabric(stitches[id]));
    if (!ids.length) return;
    const open = (roundKinds[r] ?? "round") !== "round";
    let f: number[];
    if (open) {
      // A short row: in order round the jumper, from its fabric longitude, unwrapped along it, the middle of the back at 0.
      const turn = (id: number) => Number(lon[fabricIndex[id]]) / 360 + 0.5;
      const raw = ids.map(turn);
      const unwrapped = [raw[0]];
      for (let i = 1; i < raw.length; i++) {
        const d = raw[i] - raw[i - 1];
        unwrapped.push(unwrapped[i - 1] + d - Math.round(d));
      }
      if (unwrapped[unwrapped.length - 1] < unwrapped[0]) {
        ids = [...ids].reverse();
        unwrapped.reverse();
      }
      const mean = unwrapped.reduce((a, b) => a + b, 0) / unwrapped.length;
      f = unwrapped.map((u) => u - Math.round(mean));
    } else f = ids.map((_, k) => (k + 0.5) / ids.length);
    const ribbed = ids.every((id) => rib[fabricIndex[id]] >= 0);
    const piece = pieces[roundPieces[r]] ?? Piece.Yoke;
    rounds.push({ piece: ribbed ? ribPiece[piece] : piece, start: order.length, length: ids.length, rib: ribbed, ...(open ? { open } : {}) });
    order.push(...ids);
    fractions.push(...f);
  });
  const count = order.length;
  const ofId = new Map<number, number>();
  order.forEach((id, s) => ofId.set(id, s));
  const g: Garment = {
    count,
    rounds,
    piece: new Uint8Array(count),
    kind: new Uint8Array(count),
    round: new Uint32Array(count),
    fraction: Float32Array.from(fractions),
    into: new Int32Array(count).fill(-1),
    below: new Int32Array(count).fill(-1),
    counts: { neck: 0, body: 0, back: 0, underarm: 0, sleeveTop: 0 },
    stitchCm,
    rowCm,
    position: new Float32Array(count * 3),
    fabric: new Int32Array(count),
    ofFabric: new Int32Array(n).fill(-1),
    sleeves: new Map(),
  };
  rounds.forEach((r, ri) => {
    for (let s = r.start; s < r.start + r.length; s++) {
      const id = order[s];
      const st = stitches[id];
      g.piece[s] = r.piece;
      g.round[s] = ri;
      g.kind[s] = rib[fabricIndex[id]] >= 0 ? Kind.Rib : st.type === "pickUp" ? Kind.PickUp : st.type === "castOn" ? Kind.CastOn : Kind.Knit;
      const parent = worksInto(st).find((p) => ofId.has(p));
      if (parent !== undefined) g.into[s] = g.below[s] = ofId.get(parent)!;
      for (let k = 0; k < 3; k++) g.position[s * 3 + k] = positions[id * 3 + k];
      g.fabric[s] = fabricIndex[id];
      g.ofFabric[fabricIndex[id]] = s;
    }
  });
  // A stitch made between two takes what its neighbour is worked into, so the fabric has no hole there.
  rounds.forEach((r, ri) => {
    if (ri === 0) return;
    for (let k = 0; k < r.length; k++) {
      const s = r.start + k;
      if (g.below[s] >= 0 || g.kind[s] === Kind.PickUp || g.kind[s] === Kind.CastOn) continue;
      for (let d = 1; d < r.length && g.below[s] < 0; d++) {
        const before = g.into[r.start + ((k - d + r.length) % r.length)];
        const after = g.into[r.start + ((k + d) % r.length)];
        g.below[s] = before >= 0 ? before : after;
      }
    }
  });

  // The counts the maps lay the body and sleeves out by: the neck's, the body's, and the body's own panels and underarms.
  const whole = (piece: number) => rounds.filter((r) => r.piece === piece && !r.rib && !r.open);
  const firstBody = whole(Piece.Body)[0];
  const neckRound = rounds.find((r) => r.piece === Piece.Yoke);
  let castOn = 0;
  for (let k = 0; k < firstBody.length; k++) if (g.kind[firstBody.start + k] === Kind.CastOn) castOn++;
  const underarm = castOn / 2;
  const body = firstBody.length;
  const back = (body - 2 * underarm) / 2;
  const yoke = whole(Piece.Yoke);
  const lastYoke = yoke[yoke.length - 1];
  for (const piece of [Piece.SleeveRight, Piece.SleeveLeft]) {
    const top = whole(piece)[0];
    // Its stitches knitted from the yoke: where they are in the yoke's last round, and which way round they run.
    const at: number[] = [];
    for (let k = 0; k < top.length; k++) {
      const p = g.into[top.start + k];
      if (p >= 0 && g.round[p] === rounds.indexOf(lastYoke)) at.push(p - lastYoke.start);
    }
    const middle = at.reduce((a, b) => a + b, 0) / Math.max(1, at.length);
    const way = at.length > 1 && at[at.length - 1] < at[0] ? -1 : 1;
    g.sleeves.set(piece, { way, side: middle < lastYoke.length / 2 ? back / 2 + underarm / 2 : back / 2 + underarm + back + underarm / 2 });
    g.counts.sleeveTop = at.length;
  }
  g.counts = { ...g.counts, neck: neckRound?.length ?? 0, body, back, underarm };
  return g;
};

/** Per garment stitch, three numbers a stitch, into per fabric stitch (`n` of them): a stitch not in the garment left at nothing. */
export const toFabric = (g: Garment, values: Float32Array, n: number): Float32Array => {
  const out = new Float32Array(n * 3);
  for (let s = 0; s < g.count; s++) for (let k = 0; k < 3; k++) out[g.fabric[s] * 3 + k] = values[s * 3 + k];
  return out;
};
