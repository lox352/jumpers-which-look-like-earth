import type { SweaterStitches } from "../knitting/pattern/knitted";
import { isFabric } from "../knitting/pattern/Stitch";
import { PIECES, type Fabric } from "../earth/fabric";

/**
 * A jumper knitted bottom up and its twin, the same jumper knitted top down:
 * each stitch of the one paired with the stitch of the other in its place.
 * Where the bottom-up jumper hangs, and what the Earth puts on each of its
 * stitches, is the twin's: see docs/bottom-up.md.
 *
 * - Whole rounds pair by piece, counted from the edge the two share - the
 *   cuffs, the hem and the neck - so the top-down rounds in reverse. Paired
 *   rounds have as many stitches, and run opposite ways round from the same
 *   place: stitch k of the one is stitch n - 1 - k of the other.
 * - Short-row stitches pair by place round the back (place p, from the
 *   beginning of the round, with -1 - p) and by rank from the neck: the r-th
 *   row from the neck to cover a place with the r-th to cover its twin. The
 *   two cover every place as often, so every stitch has one twin.
 * - A graft stitch has none. It is placed between the twins of the two
 *   stitches it joins, a body underarm stitch and the sleeve stitch facing it.
 */
export interface Twins {
  /** By bottom-up stitch id: its twin's id in the top-down knitting; -1 for a step, or a graft stitch. */
  of: Int32Array;
  /** By bottom-up stitch id, for a graft stitch: the twins of the body's stitch it joins, and the sleeve's; else -1. */
  body: Int32Array;
  sleeve: Int32Array;
}

/** Whole rounds by piece, in the order knitted. */
const wholeRounds = (k: SweaterStitches) => {
  const by = new Map<string, number[][]>();
  k.rounds.forEach((round, i) => {
    if (k.roundKinds[i] !== "round") return;
    const piece = k.roundPieces[i];
    if (!by.has(piece)) by.set(piece, []);
    by.get(piece)!.push(round);
  });
  return by;
};

/** The short rows' stitches by place, counted from the beginning of the round either way (0 past it, -1 before it), each place's in the order worked. */
const shortRowPlaces = (k: SweaterStitches): Map<number, number[]> => {
  const rows = k.rounds.flatMap((_, i) => (k.roundPieces[i] === "yoke" && k.roundKinds[i] !== "round" ? [i] : []));
  const out = new Map<number, number[]>();
  if (!rows.length) return out;
  // The whole round before them: their places are its stitches'.
  const ring = k.rounds[rows[0] - 1];
  const place = new Map(ring.map((id, i) => [id, i < ring.length / 2 ? i : i - ring.length]));
  for (const id of rows.flatMap((i) => k.rounds[i])) {
    const p = place.get(k.stitches[id].links[0]);
    if (p === undefined) throw new Error(`short-row stitch ${id} is worked into nothing on the ring`);
    place.set(id, p);
    if (!out.has(p)) out.set(p, []);
    out.get(p)!.push(id);
  }
  return out;
};

export const twinsOf = (up: SweaterStitches, down: SweaterStitches): Twins => {
  const n = up.stitches.length;
  const of = new Int32Array(n).fill(-1);
  // The phantom stitch before the first cast-on: see Needles.castOn.
  of[0] = 0;
  const theirs = wholeRounds(down);
  for (const [piece, rounds] of wholeRounds(up)) {
    const twins = theirs.get(piece);
    if (twins?.length !== rounds.length) throw new Error(`${piece}: ${rounds.length} whole rounds, and ${twins?.length ?? 0} in its twin`);
    rounds.forEach((round, j) => {
      const twin = twins[twins.length - 1 - j];
      if (twin.length !== round.length) throw new Error(`${piece}: a round of ${round.length} stitches is twinned with one of ${twin.length}`);
      round.forEach((id, k) => (of[id] = twin[round.length - 1 - k]));
    });
  }
  // Short rows: bottom-up ones are worked away from the neck's, so their rank from the neck runs back from the last.
  const ours = shortRowPlaces(up);
  const theirPlaces = shortRowPlaces(down);
  for (const [p, ids] of ours) {
    const twins = theirPlaces.get(-1 - p) ?? [];
    if (twins.length !== ids.length) throw new Error(`short rows: place ${p} has ${ids.length} stitches, and its twin's ${twins.length}`);
    ids.forEach((id, r) => (of[id] = twins[ids.length - 1 - r]));
  }
  const body = new Int32Array(n).fill(-1);
  const sleeve = new Int32Array(n).fill(-1);
  for (const stitch of up.stitches) {
    if (stitch.type !== "graft") continue;
    body[stitch.id] = of[stitch.links[0]];
    sleeve[stitch.id] = of[stitch.links[1]];
  }
  return { of, body, sleeve };
};

/**
 * A bottom-up jumper where its twin is, and with its twin's Earth: given the
 * twin laid out (its fabric, and where each of its stitches is), where each
 * stitch is, and the fabric of the bottom-up knitting - each stitch's place
 * on the globe its twin's, a graft stitch's the body's it joins, and its
 * round and piece its own (a graft's, the body's).
 */
export const fromTwin = (
  twins: Twins,
  up: Pick<SweaterStitches["knitting"], "stitches" | "rounds" | "roundPieces">,
  down: { fabric: Fabric; positions: Float32Array },
): { fabric: Fabric; positions: Float32Array; twinOf: Int32Array } => {
  const { stitches, rounds, roundPieces } = up;
  const N = stitches.length;
  const positions = new Float32Array(N * 3);
  for (let id = 0; id < N; id++) {
    const twin = twins.of[id];
    for (let k = 0; k < 3; k++) {
      if (twin >= 0) positions[id * 3 + k] = down.positions[twin * 3 + k];
      else if (twins.body[id] >= 0) positions[id * 3 + k] = (down.positions[twins.body[id] * 3 + k] + down.positions[twins.sleeve[id] * 3 + k]) / 2;
      // A step: where the stitch before it is, though nothing reads it.
      else if (id > 0) positions[id * 3 + k] = positions[(id - 1) * 3 + k];
    }
  }
  const roundOf = new Int32Array(N).fill(-1);
  rounds.forEach((round, r) => round.forEach((id) => isFabric(stitches[id]) && (roundOf[id] = r)));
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
  // By place in this fabric: the place in the twin's whose Earth it takes.
  const twinOf = new Int32Array(n);
  ids.forEach((id, i) => {
    const twin = twins.of[id] >= 0 ? twins.of[id] : twins.body[id];
    const j = down.fabric.index[twin];
    if (j === undefined || j < 0) throw new Error(`stitch ${id} has no twin in the fabric`);
    twinOf[i] = j;
    fabric.index[id] = i;
    fabric.lat[i] = down.fabric.lat[j];
    fabric.lon[i] = down.fabric.lon[j];
    for (let k = 0; k < 3; k++) fabric.dir[i * 3 + k] = down.fabric.dir[j * 3 + k];
    fabric.round[i] = roundOf[id];
    const piece = twins.of[id] >= 0 ? roundPieces[roundOf[id]] : "body";
    fabric.piece[i] = Math.max(0, PIECES.indexOf(piece as (typeof PIECES)[number]));
  });
  return { fabric, positions, twinOf };
};
