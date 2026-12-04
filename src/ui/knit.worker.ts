/// <reference lib="webworker" />
import { knit, type Choice } from "../design/grade";
import { fabricOf } from "../earth/fabric";
import { hangFor } from "../earth/meridians";
import { adjacentStitchDistance } from "../knitting/constants";
import { pose } from "../knitting/physics/pose";
import { isFabric } from "../knitting/pattern/Stitch";
import type { Knitted } from "./knitted";

/**
 * Knits a choice and lays it out, off the page's thread: the knitting
 * (Sweat Shop's engine), where each stitch is on the globe (earth/fabric),
 * and the jumper blocked out in space with its arms held out (the pose). Half
 * a second for a medium; done again only when the counts change.
 */
self.onmessage = (event: MessageEvent<{ id: number; choice: Choice }>) => {
  const { id, choice } = event.data;
  try {
    const { knitted, counts } = knit(choice);
    const { knitting } = knitted;
    // Laid on the globe as the jumper hangs when worn: see earth/meridians.
    const cmPerUnit = 10 / choice.tension.stitchesPer10cm / adjacentStitchDistance;
    const fabric = fabricOf(knitting, cmPerUnit, hangFor(choice.construction, choice.size));
    const { positions } = pose(knitting, { armAngle: 8 });
    const n = fabric.ids.length;
    const { stitches, rounds, roundPieces } = knitting;

    // Each stitch's place and its way round and up the fabric, for drawing it as a stitch.
    const at = new Float32Array(n * 3);
    const across = new Float32Array(n * 3);
    const up = new Float32Array(n * 3);
    // Each stitch's row and column in its piece's chart: rounds from the seam, stitches from the seam.
    const row = new Int32Array(n);
    const column = new Int32Array(n);
    const roundLength: number[] = [];
    const roundRow: number[] = [];
    const rowsOf: Record<string, number> = {};
    rounds.forEach((round, r) => {
      const fab = round.filter((s) => isFabric(stitches[s]));
      roundLength.push(fab.length);
      const piece = roundPieces[r];
      roundRow.push(fab.length ? (rowsOf[piece] = (rowsOf[piece] ?? 0) + 1) - 1 : -1);
      fab.forEach((s, c) => {
        const i = fabric.index[s];
        row[i] = roundRow[r];
        column[i] = c;
        const prev = fab[(c - 1 + fab.length) % fab.length];
        const next = fab[(c + 1) % fab.length];
        for (let k = 0; k < 3; k++) {
          at[i * 3 + k] = positions[s * 3 + k];
          across[i * 3 + k] = fab.length > 2 ? positions[next * 3 + k] - positions[prev * 3 + k] : 0;
        }
        // Up the fabric: from this stitch to what it is worked into, or the stitch before it.
        const parent = stitches[s].links.find((l) => fabric.index[l] >= 0);
        if (parent !== undefined) for (let k = 0; k < 3; k++) up[i * 3 + k] = positions[parent * 3 + k] - positions[s * 3 + k];
      });
    });
    const result: Knitted = {
      id,
      choice,
      counts,
      roundHeight: knitting.roundHeight,
      fabric: { ids: fabric.ids, dir: fabric.dir, lat: fabric.lat, lon: fabric.lon, round: fabric.round, piece: fabric.piece, rounds: fabric.rounds },
      at,
      across,
      up,
      row,
      column,
      roundLength,
      roundRow,
      roundPieces,
      rows: rowsOf,
      stitchCount: n,
    };
    (self as unknown as Worker).postMessage(result, [at.buffer, across.buffer, up.buffer, row.buffer, column.buffer]);
  } catch (error) {
    (self as unknown as Worker).postMessage({ id, error: String(error) });
  }
};
