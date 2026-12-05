import type { SeamKind } from "../pattern/rounds";
import { Stitch, isFabric, worksInto, secondLoop, isMakeOne, seen } from "../pattern/Stitch";
import { makesTwo } from "../pattern/kinds";

export interface Cell {
  /** The row of the chart it is drawn in, 1-based, counting up from the cast-on. */
  row: number;
  /**
   * Which of the chart's rounds it belongs to, 1-based. On a chart of one
   * piece that is its row as well; on the whole sweater's, the body and the
   * sleeves share the rows above the divide, each in its own columns.
   */
  round: number;
  /**
   * Where the stitch sits across the chart, counting from the right-hand edge
   * where stitch 1 is.
   *
   * Fractional, because a stitch sits over the middle of what it was worked
   * into: a k2tog takes two columns together and so lands on the half column
   * between them, and every stitch above it inherits that half.
   */
  column: number;
  /** 1-based stitch number within its round, for counting and for the rules. */
  index: number;
  /** The piece of the sweater it belongs to. */
  piece: string;
}

export interface ChartLayout {
  cells: Map<number, Cell>;
  /** How many rows the chart has. */
  rows: number;
  columns: number;
  /** The row each round is drawn in, by its place among the chart's rounds from 0: see chartRows. */
  roundRows: number[];
  /**
   * The row the chart turns round above, where it does: a graft's view, its
   * rows over the grafted row the sleeve's, the other way up, the cuff at the
   * top (see layOutView). Each keeps its round's number: see rowNumbers.
   */
  turnedAbove?: number;
  /** What each row is called, by its place from 1, where that is not its own number: see turnedAbove. */
  rowNumbers?: number[];
}

/** What a row of the chart is called, down its edge: its own number, or its round's, where the chart turns round. */
export const rowNumber = (layout: Pick<ChartLayout, "rowNumbers">, row: number): number => layout.rowNumbers?.[row] ?? row;

/** Whether a row of the chart is the other way up, its round worked downwards: see ChartLayout.turnedAbove. */
export const isTurned = (layout: Pick<ChartLayout, "turnedAbove">, row: number): boolean =>
  layout.turnedAbove !== undefined && row > layout.turnedAbove;

/** The pieces of a knitting, in the order they are begun, each with the places of its rounds from 0. */
export const piecesOf = (roundPieces: string[]): { piece: string; indices: number[] }[] => {
  const byPiece = new Map<string, number[]>();
  roundPieces.forEach((piece, index) => {
    const indices = byPiece.get(piece);
    if (indices) indices.push(index);
    else byPiece.set(piece, [index]);
  });
  return [...byPiece].map(([piece, indices]) => ({ piece, indices }));
};

/** A stitch by its id: found at its place, as a sweater's are, or looked for. */
const finder = (stitches: Stitch[]) => {
  let all: Map<number, Stitch> | undefined;
  return (id: number): Stitch | undefined => {
    const stitch = stitches[id];
    return stitch?.id === id ? stitch : (all ??= new Map(stitches.map((one) => [one.id, one]))).get(id);
  };
};

/**
 * The row of the chart each round is drawn in, by its place among the
 * rounds from 0 - and what the knitting calls it, so that the chart's margin
 * and the knitting panel say the same.
 *
 * Each piece's rounds stand one above another in the order they are worked.
 * A piece begun from stitches of another begins in the row above the highest
 * of them, as every stitch stands over what it was worked into: top down,
 * the body and both sleeves from the yoke's last round, side by side, each
 * from the row after it; bottom up, the yoke from the body's last round and
 * the sleeves', and each underarm's graft from the body's and the sleeve's.
 * A piece cast on from nothing ends in the row under the first round worked
 * out of it: top down, the yoke under the body; bottom up, each sleeve and
 * the body under the yoke, so that each reaches the joining round however
 * long it is, and the longest begins in the chart's first row.
 *
 * So the rows are counted from the bottom of the chart, and a pattern that
 * counts a piece's rounds from 1 again is only renaming them: counted on, a
 * round's number is where it is.
 */
export const chartRows = (knitting: { stitches: Stitch[]; rounds: number[][]; roundPieces: string[] }): number[] =>
  rowsOf(knitting.rounds, knitting.roundPieces, finder(knitting.stitches));

const rowsOf = (rounds: number[][], roundPieces: string[], stitchOf: (id: number) => Stitch | undefined): number[] => {
  const pieces = piecesOf(roundPieces);
  // Each round's row in its own piece, from 0, and each stitch's round.
  const within = new Map<number, number>();
  pieces.forEach(({ indices }) => indices.forEach((index, k) => within.set(index, k)));
  const roundOf = new Map<number, number>();
  rounds.forEach((round, index) => round.forEach((id) => roundOf.set(id, index)));
  // Where each piece's first round is, once known, counting from wherever the first piece placed is.
  const offset = new Map<string, number>();
  for (const { piece, indices } of pieces) {
    // The highest row of each other piece its first round is worked into.
    const into = new Map<string, number>();
    for (const id of rounds[indices[0]] ?? []) {
      const stitch = stitchOf(id);
      if (!stitch) continue;
      for (const below of worksInto(stitch)) {
        const index = roundOf.get(below);
        const from = index === undefined ? undefined : roundPieces[index];
        if (index === undefined || from === undefined || from === piece) continue;
        into.set(from, Math.max(into.get(from) ?? -Infinity, within.get(index) ?? 0));
      }
    }
    // Cast on from nothing: placed once something is worked out of it.
    if (into.size === 0) continue;
    let start = -Infinity;
    into.forEach((row, from) => {
      const at = offset.get(from);
      if (at !== undefined) start = Math.max(start, at + row + 1);
    });
    if (start === -Infinity) start = 0;
    offset.set(piece, start);
    into.forEach((row, from) => {
      if (!offset.has(from)) offset.set(from, start - 1 - row);
    });
  }
  const rows = roundPieces.map((piece, index) => (offset.get(piece) ?? 0) + (within.get(index) ?? index));
  const lowest = rows.reduce((least, row) => Math.min(least, row), Infinity);
  return rows.map((row) => row - lowest + 1);
};

/**
 * Which of a family's columns the other side of it lines up with.
 *
 * "middle" is a symmetric stitch: a centred double decrease stands on the
 * middle of its three, and a stitch that becomes two straddles it. The other
 * two are the leaning ones, named by where on the chart they sit, which reads
 * right to left from column 1: a right-leaning k2tog stands on the right-hand
 * (lower) of its two columns and leaves a gap on its left, and a KFB keeps
 * its own column and puts the new stitch in a gap to its left - a KBF, its
 * mirror, in a gap to its right.
 */
export type Lean = "right" | "middle" | "left";

/**
 * A family's columns in order across the chart, right to left.
 *
 * A chart is a cylinder cut open, and one family a round straddles the cut:
 * a centred decrease worked as a round's first stitch takes the last stitch
 * of the round below with it, which is the stitch to its right and is drawn
 * at the far left. Left as it lies it drags the family right across the
 * chart. So anything more than half a chart away from the nearest of them
 * has come round the seam, and belongs just off the other end.
 */
const unwrapped = (columns: number[], width: number): number[] => {
  const near = Math.min(...columns);
  return columns
    .map((at) => (at - near > width / 2 ? at - width : at))
    .sort((a, b) => a - b);
};

/**
 * The column of these that a family lines up with, counted by stitch rather
 * than by distance.
 *
 * For "middle" that is the middle one of three exactly, and with two the half
 * column between them. Which is not the same as averaging their positions,
 * and the difference is the whole of why a crown's decrease line runs
 * straight: the stitches a decrease takes together stop being evenly spaced
 * the moment the crown has opened a wedge beside them, so their average
 * creeps a fraction of a column towards the wider side every round, and
 * sixteen rounds of that is a decrease line you can see bending. Counting
 * instead ignores how wide the gaps either side have grown, so a decrease
 * inherits the column of the stitch below it exactly, round after round, and
 * never moves.
 */
const pick = (columns: number[], width: number, lean: Lean): number => {
  // One for one, as most of a sweater is: nothing to choose between.
  if (columns.length === 1) return columns[0] < 1 ? columns[0] + width : columns[0];
  const sorted = unwrapped(columns, width);
  const half = Math.floor(sorted.length / 2);
  const at =
    lean === "right"
      ? sorted[0]
      : lean === "left"
        ? sorted[sorted.length - 1]
        : sorted.length % 2 === 1
          ? sorted[half]
          : (sorted[half - 1] + sorted[half]) / 2;
  return at < 1 ? at + width : at;
};

/**
 * A group of stitches and the stitches of the round below they came out of.
 *
 * Usually one and one - a knit is worked into a single stitch and leaves a
 * single stitch. A decrease has several below it and one above; an increase
 * has one below and several above, because a make-one is worked into nothing
 * at all and so belongs with the stitch beside it rather than on its own.
 * Grouping them is what lets both be laid out by the same rule.
 */
interface Family {
  below: number[];
  above: number[];
}

/**
 * Whether a make-one is the second loop of the KFB or KBF worked just before
 * it, rather than a stitch picked up on its own between two others.
 */
export const isSecondLoop = (stitch: Stitch, byId: Map<number, Stitch>): boolean =>
  secondLoop(stitch, byId.get(stitch.id - 1));

/**
 * How a family lines up with the round below.
 *
 * Decreases by the way they lean. An increase by what made it: a KFB keeps
 * its stitch over the one it was worked into and puts the new one beside it,
 * to its left; a KBF is its mirror, the new one to its right, so the two
 * either side of a raglan line make their new stitches away from it. Of a
 * KBF's two loops the left-hand one stands over the stitch below: worked from
 * the right side its second, with the first, worked first, to the right of it;
 * a PFB purled back from the wrong side, which looks like a KBF from the right
 * side, its first. Anything else that makes two of one -
 * a make-one only ever joins a family when there is nowhere else to put it -
 * straddles it.
 *
 * Each stitch is taken as it looks from the right side, as the chart is laid
 * out, so this is the lean on the chart whichever side it was worked from.
 */
const leanOf = (family: Family, byId: Map<number, Stitch>): Lean => {
  if (family.above.length > 1) {
    const types = family.above.map((id) => { const stitch = byId.get(id); return stitch && seen(stitch); });
    if (types.includes("kbf")) return "left";
    return types.some(makesTwo) ? "right" : "middle";
  }
  const only = byId.get(family.above[0]);
  switch (only && seen(only)) {
    case "k2tog":
      return "right";
    case "ssk":
    case "sk2p":
      return "left";
    default:
      return "middle";
  }
};

const familiesOf = (
  above: number[],
  byId: Map<number, Stitch>,
  /**
   * Leave a make-one picked up between two stitches out of any family, so it
   * keeps whatever column the round above gave it and the round below simply
   * has no stitch under it. Only possible working down from the widest round;
   * working up there is no column for it yet, and it straddles the stitch
   * before it instead.
   */
  standalone = false,
): Family[] => {
  const families: Family[] = [];
  /** Increases seen before any stitch that has something below it. */
  let orphans: number[] = [];

  for (const id of above) {
    const stitch = byId.get(id);
    if (!stitch) continue;
    const below = worksInto(stitch);
    if (below.length === 0) {
      if (standalone && !isSecondLoop(stitch, byId)) continue;
      const last = families[families.length - 1];
      if (last) last.above.push(id);
      else orphans.push(id);
      continue;
    }
    families.push({ below, above: [id] });
  }

  if (orphans.length > 0 && families.length > 0) {
    families[0].above.unshift(...orphans);
    orphans = [];
  }
  return families;
};

/**
 * Lay out one side of a family against a column on the other side of it.
 *
 * Its stitches go in a row, one column apart, with the one at `anchor` on
 * the column: a symmetric family is centred on it, a k2tog's right-hand
 * stitch below it stands under it, and a KFB's own stitch above it stands
 * over it with the new stitch in the gap beside. It is the same rule read in
 * either direction, which is what makes a decrease and an increase mirror
 * images of each other on the chart rather than two separate special cases.
 *
 * Which of them stands on the column is a matter of where they are on the
 * chart, as it is for pick: the right-hand one for "right". A row worked back
 * from the wrong side runs left to right, so there that is the last one worked.
 */
const place = (
  ids: number[],
  on: number,
  lean: Lean,
  column: Map<number, number>,
  /** 1 for a round worked right to left on the chart, -1 left to right. */
  way = 1,
) => {
  const right = way === 1 ? 0 : ids.length - 1;
  const anchor = lean === "right" ? right : lean === "left" ? ids.length - 1 - right : (ids.length - 1) / 2;
  ids.forEach((id, index) => {
    column.set(id, on + way * (index - anchor));
  });
};

const columnsOf = (ids: number[], column: Map<number, number>): number[] =>
  ids.map((id) => column.get(id)).filter((at): at is number => at !== undefined);

/**
 * The stitches of these rounds, by id. A sweater's stitches are listed in the
 * order they are worked, each at the place its id gives, so every stitch is
 * found there directly, and only the piece being laid out is indexed rather
 * than every stitch of the sweater - which, at eighty thousand, cost more than
 * laying the piece out.
 */
const indexOf = (stitches: Stitch[], rounds: number[][]): Map<number, Stitch> => {
  let all: Map<number, Stitch> | undefined;
  const byId = new Map<number, Stitch>();
  for (const round of rounds) {
    for (const id of round) {
      let stitch: Stitch | undefined = stitches[id];
      if (stitch?.id !== id) stitch = (all ??= new Map(stitches.map((one) => [one.id, one]))).get(id);
      if (stitch) byId.set(id, stitch);
    }
  }
  return byId;
};

/**
 * The make-ones of a round above the anchor, each given a column of its own.
 *
 * Below the round a chart is anchored on, a make-one keeps the column the
 * round above gave it and the round below simply has nothing under it. Above
 * it there is no column for it yet: it is a stitch made out of nothing, where
 * the knitting has come back up after coming in - a sleeve wider again for a
 * band with a wide repeat. So, like the stitches let in at an underarm, it is
 * given a new column of its own, in the gap beside the stitch it is worked
 * after, and the columns past it move along one; the column is empty all the
 * way down, as a make-one's always is. `shift` moves every column past the
 * one given along by one.
 */
const letInMakeOnes = (
  round: number[],
  byId: Map<number, Stitch>,
  column: Map<number, number>,
  shift: (after: number) => void,
  way: number,
) => {
  round.forEach((id, k) => {
    if (column.has(id)) return;
    const stitch = byId.get(id);
    if (!stitch || !isMakeOne(stitch) || isSecondLoop(stitch, byId)) return;
    const near = (step: number) => {
      for (let j = k + step; j >= 0 && j < round.length; j += step) {
        const at = column.get(round[j]);
        if (at !== undefined) return at;
      }
      return undefined;
    };
    const before = near(-1);
    const after = near(1);
    let at: number;
    if (before !== undefined) {
      // Just past the stitch it is worked after, the way the round runs.
      shift(way === 1 ? before : before - 1);
      at = way === 1 ? before + 1 : before;
    } else if (after !== undefined) {
      // The first of its round: just before the stitch after it.
      shift(way === 1 ? after - 1 : after);
      at = way === 1 ? after : after + 1;
    } else return;
    column.set(id, at);
  });
};

/**
 * Lay a piece out flat as a chart: every stitch over the stitches it was
 * worked into, and under the stitches worked into it.
 *
 * It is the hat site's layout, and what it gives a chart is that a column is
 * a column of the knitting. Two cells one above the other are one stitch
 * worked into the other, all the way up, so a line of the colourwork can be
 * followed up the chart as it runs up the fabric. A plain knit inherits its
 * column exactly; a centred double decrease sits on the middle of the three
 * it took together, and a leaning one on the stitch it leans onto - a k2tog
 * on the right of its two, an ssk on the left. Read the other way, a KFB
 * keeps its column and the stitch it makes sits beside it, and a make-one
 * picked up between two stitches sits over the gap between them.
 *
 * So a column begins only where a stitch is made out of nothing, and ends
 * only where a decrease takes it in. Under a make-one the column is empty,
 * which in a yoke is much of what lies below its widest round: the neck has
 * a third of the stitches the yoke divides with, and its rib spans the whole
 * chart with a gap wherever an increase is yet to come in, each band a little
 * denser than the one below it. Over the columns a sleeve's decreases give up
 * it is empty too: the staircase a printed sleeve chart shows either side of
 * the underarm.
 *
 * The widest round anchors the grid, at one column per stitch, and everything
 * else is propagated away from it in both directions: down the yoke from the
 * round it divides from, up the body and the sleeves from the rounds that
 * begin them.
 *
 * A short row is laid out by the same rule, part of the way across: the back
 * of the neck, which, the round beginning at the middle of the back, is at
 * both ends of the chart. One worked from the wrong side goes the other way
 * across - the chart is turned over to be read along it, see mirrorLayout -
 * and where such a row shapes, what it makes is laid out as it looks from the
 * right side, as everything else is: a PFB purled back is a KBF there.
 */
export const layOut = (
  stitches: Stitch[],
  rounds: number[][],
  /** Whether each is a round or a short row, and from which side: see Needles.row. */
  kinds: SeamKind[] = [],
): ChartLayout => {
  const byId = indexOf(stitches, rounds);
  const widest = rounds.reduce((most, round) => Math.max(most, round.length), 0);
  /*
   * The widest round anchors the chart, as long as every whole round below
   * it is no wider than the one above: a yoke, growing to its divide. A
   * piece that comes in and out again - a body narrowed for one band and
   * widened for the next - is laid out from its first round up instead,
   * every stitch over what it was worked into and a column of its own for
   * every make-one.
   */
  const whole = rounds.map((_, index) => index).filter((index) => kinds[index] !== "right" && kinds[index] !== "wrong");
  const widestAt = rounds.findIndex((round) => round.length === widest);
  const growing = whole.every((index, k) => k === 0 || index > widestAt || rounds[index].length >= rounds[whole[k - 1]].length);
  const anchor = growing ? widestAt : 0;
  const column = new Map<number, number>();

  // Which way across the chart a round is worked: right to left, as a chart is read, but for a row worked back.
  const way = (index: number) => (kinds[index] === "wrong" ? -1 : 1);

  if (anchor >= 0 && rounds.length > 0) {
    const across = rounds[anchor].length;
    rounds[anchor].forEach((id, index) =>
      column.set(id, way(anchor) === 1 ? index + 1 : across - index),
    );
  }

  // Upwards from the anchor: over what it was worked into, and a make-one in a column of its own.
  let width = anchor >= 0 && rounds.length > 0 ? rounds[anchor].length : 0;
  const shift = (after: number) => {
    column.forEach((at, id) => {
      if (at > after) column.set(id, at + 1);
    });
    width++;
  };
  for (let index = anchor + 1; index < rounds.length; index++) {
    for (const family of familiesOf(rounds[index], byId, true)) {
      const below = columnsOf(family.below, column);
      const lean = leanOf(family, byId);
      if (below.length > 0) place(family.above, pick(below, width, lean), lean, column, way(index));
    }
    letInMakeOnes(rounds[index], byId, column, shift, way(index));
  }

  // And downwards: under whatever was worked into it, in the order the round above took them.
  for (let index = anchor - 1; index >= 0; index--) {
    for (const family of familiesOf(rounds[index + 1], byId, true)) {
      const above = columnsOf(family.above, column);
      const lean = leanOf(family, byId);
      if (above.length > 0) place(family.below, pick(above, widest, lean), lean, column, way(index + 1));
    }
  }

  const cells = new Map<number, Cell>();
  rounds.forEach((round, index) => {
    round.forEach((id, position) => {
      cells.set(id, {
        row: index + 1,
        round: index + 1,
        column: column.get(id) ?? position + 1,
        index: position + 1,
        piece: byId.get(id)?.piece ?? "",
      });
    });
  });
  const rows = rounds.map((_, index) => index + 1);
  return { cells, rows: rounds.length, columns: width, roundRows: rows };
};

/**
 * Lay the whole sweater out as one chart: the yoke, and the body and both
 * sleeves side by side, each against the part of the yoke it was knitted out
 * of, or into - above it, knitted from the neck down; under it, from the hem
 * and the cuffs up.
 *
 * The yoke is laid out as a piece of its own, from its widest round, which
 * is where it meets the body and the sleeves; see layOut. Knitted from the
 * neck down, every piece after it begins from the yoke's last round - the
 * body from its back and front, each sleeve from the stitches it held - so
 * each of their stitches stands over the stitch it was worked into, as
 * everywhere else, and a column is still a column of the knitting, all the
 * way from the neck to a cuff. Knitted from the hem and the cuffs up, the
 * yoke's first round, the joining round, is worked into the body's last round
 * and both sleeves', so theirs stand under it, each under the stitch worked
 * into it, and they are laid out down from there, to the hem and the cuffs,
 * each stitch under what was worked into it. Either way it is the one chart,
 * turned round: the same jumper, the other way up.
 *
 * What none of the yoke's columns can carry is a stitch the yoke has nothing
 * to do with: from the neck down, the stitches the body casts on at each
 * underarm, and the ones each sleeve picks up out of them; from the hem up,
 * the body's underarm stitches and the sleeve's, held to be grafted, which
 * the joining round goes past. Those are given columns of their own, let in
 * beside the stitches they are worked next to - a sleeve's underarm either
 * side of the rest of it, and the body's beside the sleeve whose place it
 * takes, as the dividing or the joining round comes to them - and like a
 * make-one's, those columns are empty all the way up or down the yoke.
 *
 * Beside the yoke a row holds a round of each piece: the body's twentieth
 * round, and each sleeve's twentieth beside it, which is why the knitting
 * numbers a round by its row; see chartRows. Knitting round the body
 * leaves the sleeves' columns to one side, and knitting a sleeve goes up its
 * own columns a row at a time; the knitting panel and the chart's mark on the
 * next stitch follow it there. An underarm's graft, the last thing knitted
 * from the hem up, is a row over the body's underarm, beside the joining
 * round.
 */
export const layOutSweater = (
  stitches: Stitch[],
  rounds: number[][],
  /** Whether each is a round or a short row, and from which side: see Needles.row. */
  kinds: SeamKind[] = [],
  /** The piece each round belongs to, the pieces in the order they are knitted. */
  roundPieces: string[] = [],
): ChartLayout => {
  const all = piecesOf(roundPieces.slice(0, rounds.length));
  if (all.length <= 1 || roundPieces.length < rounds.length) return layOut(stitches, rounds, kinds);
  // The yoke: the piece with the widest round, which every other is knitted out of or into.
  let anchor = all[0];
  let widest = -1;
  for (const one of all)
    for (const index of one.indices)
      if (rounds[index].length > widest) {
        widest = rounds[index].length;
        anchor = one;
      }
  const yoke = layOut(
    stitches,
    anchor.indices.map((index) => rounds[index]),
    anchor.indices.map((index) => kinds[index]),
  );
  const byId = indexOf(stitches, rounds);
  const parentOf = (id: number) => {
    const stitch = byId.get(id);
    return stitch ? worksInto(stitch)[0] : undefined;
  };
  const wayOf = (index: number) => (kinds[index] === "wrong" ? -1 : 1);

  /*
   * The pieces the yoke's first round is worked into, knitted before it - the
   * body and the sleeves, from the hem up - and the rest, knitted out of it or
   * after it: from the neck down, the body and the sleeves; from the hem up,
   * the grafts.
   */
  const first = rounds[anchor.indices[0]];
  const intoFirst = new Set<number>();
  for (const id of first) {
    const stitch = byId.get(id);
    if (stitch) for (const below of worksInto(stitch)) intoFirst.add(below);
  }
  const others = all.filter((one) => one !== anchor);
  const under = others.filter(({ indices }) => rounds[indices[indices.length - 1]].some((id) => intoFirst.has(id)));
  const pieces = others.filter((one) => !under.includes(one));

  // Under the yoke's first round, in its columns: each stitch under what was worked into it.
  const underColumn = new Map<number, number>();
  if (under.length > 0) {
    const above = new Map<number, number>();
    for (const id of first) {
      const at = yoke.cells.get(id)?.column;
      if (at !== undefined) above.set(id, at);
    }
    for (const family of familiesOf(first, byId, true)) {
      const over = columnsOf(family.above, above);
      const lean = leanOf(family, byId);
      if (over.length > 0) place(family.below, pick(over, yoke.columns, lean), lean, underColumn, wayOf(anchor.indices[0]));
    }
  }

  /*
   * Where the stitches made out of nothing go: a run of them is let in just
   * before the next stitch of their round that has a column, or, at the end
   * of a round, just after the last. A run the yoke's first round goes past
   * is let in the other way about, as the chart is turned round: just after
   * the stitch of its round before it, or at the start of a round, just
   * before the first. The gap they go in is between two of the yoke's
   * columns; in a gap that takes runs both ways, the ones after the column to
   * its right come first.
   */
  const gaps = new Map<number, { after: number[][]; before: number[][] }>();
  const letIn = (gap: number, side: "after" | "before", ids: number[]) => {
    const at = gaps.get(gap) ?? { after: [], before: [] };
    at[side].push(ids);
    gaps.set(gap, at);
  };
  // A stitch worked into the body or a sleeve under the yoke - a graft - stands over it, with nothing to let in.
  const underneath = new Set(under.flatMap(({ indices }) => indices.flatMap((index) => rounds[index])));
  for (const { indices } of pieces) {
    let waiting: number[] = [];
    let previous: number | undefined;
    for (const id of rounds[indices[0]]) {
      const parent = parentOf(id);
      if (parent !== undefined && underneath.has(parent)) continue;
      const column = parent === undefined ? undefined : yoke.cells.get(parent)?.column;
      if (column === undefined) {
        waiting.push(id);
        continue;
      }
      if (waiting.length > 0) letIn(Math.round(column) - 0.5, "before", waiting);
      waiting = [];
      previous = column;
    }
    if (waiting.length > 0) letIn(Math.round(previous ?? yoke.columns) + 0.5, "after", waiting);
  }
  for (const { indices } of under) {
    let waiting: number[] = [];
    let previous: number | undefined;
    for (const id of rounds[indices[indices.length - 1]]) {
      const column = underColumn.get(id);
      if (column === undefined) {
        waiting.push(id);
        continue;
      }
      if (waiting.length > 0) letIn(previous === undefined ? Math.round(column) - 0.5 : Math.round(previous) + 0.5, previous === undefined ? "before" : "after", waiting);
      waiting = [];
      previous = column;
    }
    if (waiting.length > 0) letIn(Math.round(previous ?? yoke.columns) + 0.5, "after", waiting);
  }

  // The yoke's columns, renumbered with the new ones in among them.
  let columns = 0;
  const moved = new Map<number, number>();
  const madeAt = new Map<number, number>();
  const fill = (gap: number) => {
    const at = gaps.get(gap);
    if (!at) return;
    for (const ids of [...at.after, ...at.before]) for (const id of ids) madeAt.set(id, ++columns);
  };
  for (let column = 1; column <= yoke.columns; column++) {
    fill(column - 0.5);
    moved.set(column, ++columns);
  }
  fill(yoke.columns + 0.5);
  const shift = (column: number) => {
    const whole = Math.min(Math.max(Math.floor(column), 1), yoke.columns);
    return (moved.get(whole) ?? whole) + (column - Math.floor(column));
  };

  // Every round in its row: see chartRows. The yoke's, laid out as a piece of its own, numbered among the rest.
  const rowOf = rowsOf(rounds, roundPieces, (id) => byId.get(id));
  const roundRows = rounds.map((_, index) => rowOf[index]);
  const rows = roundRows.reduce((most, row) => Math.max(most, row), 0);
  const cells = new Map<number, Cell>();
  anchor.indices.forEach((index) =>
    rounds[index].forEach((id) => {
      const cell = yoke.cells.get(id);
      if (cell) cells.set(id, { ...cell, row: rowOf[index], round: index + 1, column: shift(cell.column) });
    }),
  );

  // From the hem up, the body and the sleeves: down each from the round under the yoke's first.
  for (const { piece, indices } of under) {
    const column = new Map<number, number>();
    for (const id of rounds[indices[indices.length - 1]]) {
      const over = underColumn.get(id);
      const at = over === undefined ? madeAt.get(id) : shift(over);
      if (at !== undefined) column.set(id, at);
    }
    // Under whatever was worked into it, in the order the round above took them: a make-one has nothing under it.
    for (let k = indices.length - 2; k >= 0; k--) {
      for (const family of familiesOf(rounds[indices[k + 1]], byId, true)) {
        const above = columnsOf(family.above, column);
        const lean = leanOf(family, byId);
        if (above.length > 0) place(family.below, pick(above, columns, lean), lean, column, wayOf(indices[k + 1]));
      }
    }
    indices.forEach((index) =>
      rounds[index].forEach((id, position) =>
        cells.set(id, {
          row: rowOf[index],
          round: index + 1,
          column: column.get(id) ?? position + 1,
          index: position + 1,
          piece,
        }),
      ),
    );
  }

  for (const { piece, indices } of pieces) {
    const column = new Map<number, number>();
    for (const id of rounds[indices[0]]) {
      const parent = parentOf(id);
      const over = parent === undefined ? undefined : cells.get(parent)?.column;
      const at = over ?? madeAt.get(id);
      if (at !== undefined) column.set(id, at);
    }
    /*
     * Up the piece, each stitch over what it was worked into, and a make-one
     * in a column of its own - every column past it, in every piece, moving
     * along one.
     */
    const shiftAll = (after: number) => {
      const along = (at: number) => (at > after ? at + 1 : at);
      cells.forEach((cell, id) => {
        if (cell.column > after) cells.set(id, { ...cell, column: cell.column + 1 });
      });
      column.forEach((at, id) => column.set(id, along(at)));
      madeAt.forEach((at, id) => madeAt.set(id, along(at)));
      columns++;
    };
    for (let k = 1; k < indices.length; k++) {
      for (const family of familiesOf(rounds[indices[k]], byId, true)) {
        const below = columnsOf(family.below, column);
        const lean = leanOf(family, byId);
        if (below.length > 0) place(family.above, pick(below, columns, lean), lean, column);
      }
      letInMakeOnes(rounds[indices[k]], byId, column, shiftAll, 1);
    }
    indices.forEach((index) =>
      rounds[index].forEach((id, position) =>
        cells.set(id, {
          row: rowOf[index],
          round: index + 1,
          column: column.get(id) ?? position + 1,
          index: position + 1,
          piece,
        }),
      ),
    );
  }

  return { cells, rows, columns, roundRows };
};

/**
 * The chart turned over, left for right: how it looks from the other face,
 * which is the one towards you while a short row is purled back. Every stitch
 * keeps its round and its stitch number; only which side of the chart the
 * columns count from changes.
 */
export const mirrorLayout = (layout: ChartLayout): ChartLayout => ({
  ...layout,
  cells: new Map(
    [...layout.cells].map(([id, cell]) => [id, { ...cell, column: layout.columns + 1 - cell.column }]),
  ),
});

/** The stitches to draw: not the phantom start of the cast-on, nor a step. */
export const chartedStitches = (stitches: Stitch[]): Stitch[] =>
  stitches.filter(isFabric);
