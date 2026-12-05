import { type Stitch, isFabric } from "../../knitting/pattern/Stitch";
import { belowOf, neighboursOf } from "../../knitting/reading/neighbours";
import type { RowIndex } from "./column-window";

/**
 * Where a chart is torn: every edge of a stitch's cell beyond which the
 * knitting goes on and the chart does not.
 *
 * A view leaves stitches out: the Body view the sleeves' part of the yoke,
 * the view from the neck the underarms, a sleeve's view the body. One rule
 * says where that shows. A stitch with a neighbour in the knitting (see
 * reading/neighbours) that is not on the chart has the edge of its cell
 * that neighbour is beyond torn - pinked, as if cut apart from it: see
 * chart-painter.
 *
 * - A side, where the stitch worked just before it or just after is left
 *   out: whichever side that one would be on, the other way from the one
 *   that is on the chart beside it, or by the way its row is worked.
 * - The top, where the stitch knitted into it is.
 * - The bottom, where a stitch it is knitted into is, or the edge stitch it
 *   was picked up out of. And an underarm's cast-on, which the body knits on
 *   from and the sleeve picks up out of on its other side, has the one of
 *   them the chart leaves out beyond its bottom: the other stands over it.
 *
 * An edge the knitting ends at is not torn: nothing is below a cast-on,
 * above a bind-off or beyond the end of a short row. And where the chart
 * turns round, over a graft, a stitch's top is the bottom of its cell, and
 * its row runs the other way.
 */
export const tear = { right: 1, left: 2, top: 4, bottom: 8 } as const;

/** A chart's torn edges, each stitch's by its place in the chart's index. */
export interface Tears {
  /** Its torn edges: those of `tear`, added together. */
  edges: Uint8Array;
  /** The stitch left out beyond its left side, by id, and beyond its right: -1 where that side is whole. */
  left: Int32Array;
  right: Int32Array;
}

/**
 * Each stitch's torn edges on a chart. `rowOf` and `columnOf` are where each
 * stitch is on it, by id - no row, for one left out - `mirrored` whether
 * it is seen from the wrong side, its columns the other way about, and
 * `turnedAbove` the row the chart turns round above, if it does.
 */
export const tearsIn = (
  index: RowIndex,
  stitches: Stitch[],
  rowOf: ArrayLike<number>,
  columnOf: ArrayLike<number>,
  mirrored = false,
  turnedAbove?: number,
): Tears => {
  const near = neighboursOf(stitches);
  const shown = (id: number) => id >= 0 && rowOf[id] > 0;
  const tears = new Uint8Array(index.id.length);
  const beyond = { left: new Int32Array(index.id.length).fill(-1), right: new Int32Array(index.id.length).fill(-1) };
  for (let k = 0; k < index.id.length; k++) {
    const id = index.id[k];
    const stitch = stitches[id];
    if (!stitch) continue;
    let edges = 0;
    const turned = turnedAbove !== undefined && rowOf[id] > turnedAbove;
    // Worked from the right side a row runs leftwards, up the columns; from the wrong side, back; turned round, the other way.
    const leftwards = !stitch.wrongSide !== mirrored !== turned;
    const sides = [
      { one: near.before[id], other: near.after[id], onward: false },
      { one: near.after[id], other: near.before[id], onward: true },
    ];
    for (const { one, other, onward } of sides) {
      if (one < 0 || shown(one)) continue;
      // Beside the one that is on the chart in its row, the other is beyond its far side; a lower column is further right.
      const beside = shown(other) && rowOf[other] === rowOf[id] && columnOf[other] !== columnOf[id];
      const left = beside ? columnOf[other] < columnOf[id] : onward === leftwards;
      edges |= left ? tear.left : tear.right;
      (left ? beyond.left : beyond.right)[k] = one;
    }
    if (belowOf(stitches, id).some((one) => !shown(one))) edges |= tear.bottom;
    const worked = near.worked[id];
    const picked = near.picked.get(id) ?? [];
    // The other side of an edge from what stands over it on this chart.
    if (worked >= 0 && !shown(worked)) edges |= picked.some(shown) ? tear.bottom : tear.top;
    if (picked.some((one) => !shown(one))) edges |= worked >= 0 ? tear.bottom : tear.top;
    if (turned) edges = (edges & (tear.left | tear.right)) | (edges & tear.top ? tear.bottom : 0) | (edges & tear.bottom ? tear.top : 0);
    tears[k] = edges;
  }
  return { edges: tears, ...beyond };
};

/**
 * Where a chart puts two stitches side by side that are torn apart: the one
 * on the right torn on its left, the one on the left on its right, with
 * what the knitting has between them left out.
 *
 * Below the underarm, in the Body view, the back's last stitch and the
 * front's first stand next to each other on the chart, with a sleeve's worth
 * of stitches between them on the needles, and the colourwork looks as if it
 * runs straight across. Their torn edges say otherwise, and the chart keeps
 * the two a little apart so that they show: see tile-view's columnPlaces.
 */
export interface Break {
  /** The columns of the stitches either side: the one on the right, and the one on its left. */
  right: number;
  left: number;
  /** The rows it runs through, from the lowest. */
  from: number;
  to: number;
  /** How many stitches the knitting has between the two that the chart leaves out, in its lowest row. */
  between: number;
  /**
   * Whether the chart keeps the two a little apart, once the columns between
   * them close up: not where, in other rows, the stitches in those two
   * columns are worked one straight after the other. A column stands where
   * it stands for every row, and room kept between a body and a sleeve above
   * the divide would be a gap down the yoke below it, through stitches side
   * by side on the needles. There the two torn edges meet.
   */
  apart: boolean;
}

export const breaksIn = (index: RowIndex, tears: Tears, stitches: Stitch[], rowOf: ArrayLike<number>): Break[] => {
  const found: Break[] = [];
  const open = new Map<string, Break>();
  const near = neighboursOf(stitches);
  const leftOut = (id: number) => !isFabric(stitches[id]) || !(rowOf[id] > 0);
  // How many stitches left out are worked on from one, from the one `beyond` it, and the first on the chart after them.
  const run = (from: number, beyond: number) => {
    const way = beyond > from ? 1 : -1;
    let count = 0;
    let id = from + way;
    for (; stitches[id] && leftOut(id); id += way) if (isFabric(stitches[id])) count++;
    return { count, to: id };
  };
  for (let row = 1; row <= index.rows; row++) {
    for (let k = index.start[row]; k < index.start[row + 1] - 1; k++) {
      if (!(tears.edges[k] & tear.left) || !(tears.edges[k + 1] & tear.right)) continue;
      const [right, left] = [index.column[k], index.column[k + 1]];
      const key = `${right}:${left}`;
      const known = open.get(key);
      if (known && known.to === row - 1) {
        known.to = row;
        continue;
      }
      // Those worked between the two; or, where the two are of different pieces, on from the one and on from the other.
      const one = run(index.id[k], tears.left[k]);
      const between = one.to === index.id[k + 1] ? one.count : one.count + run(index.id[k + 1], tears.right[k + 1]).count;
      const fresh = { right, left, from: row, to: row, between, apart: true };
      open.set(key, fresh);
      found.push(fresh);
    }
  }
  if (found.length === 0) return found;
  // The pairs of columns that somewhere hold two stitches worked one straight after the other.
  const torn = new Set(found.map((one) => `${one.right}:${one.left}`));
  const joined = new Set<string>();
  for (let row = 1; row <= index.rows; row++) {
    for (let k = index.start[row]; k < index.start[row + 1] - 1; k++) {
      const key = `${index.column[k]}:${index.column[k + 1]}`;
      if (!torn.has(key) || joined.has(key)) continue;
      const [a, b] = [index.id[k], index.id[k + 1]];
      if (near.before[a] === b || near.before[b] === a) joined.add(key);
    }
  }
  for (const one of found) one.apart = !joined.has(`${one.right}:${one.left}`);
  return found;
};
