import type { Twins } from "../design/twin";
import type { SweaterStitches } from "../knitting/pattern/knitted";
import { isFabric } from "../knitting/pattern/Stitch";
import { PIECES, type Fabric } from "./fabric";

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
