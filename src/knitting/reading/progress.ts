import { Stitch, isFabric, isMakeOne, isStep } from "../pattern/Stitch";
import { type KindId, boundOff, kinds, makesTwo } from "../pattern/kinds";
import type { Piece } from "../pattern/design";
import type { RoundKind } from "../pattern/rounds";
import { holdFrom } from "./spans";

/**
 * Where you are in a sweater, and what to work next.
 *
 * Progress is the id of the last stitch worked, so the next one is the one
 * after it. A percentage is no use with needles in your hands; what you need
 * is the piece, the round within it, the stitch within that, and how many of
 * this stitch in this colour to work before either changes.
 *
 * The rounds come from the design rather than being recovered from the stitch
 * graph, so the round a knitter is told they are on is the round the pattern
 * means. Each is numbered by its row of the chart, counted on from the neck:
 * a pattern that counts the body's rounds from 1 again is only renaming them,
 * and "body, round 104" is in the margin beside the round it names. See
 * chartRows.
 */

/** A piece, and the rounds it takes up, 1-based and inclusive. */
export interface PieceSpan extends Piece {
  first: number;
  last: number;
  /** The number of its last round: see RoundIndex.rows. */
  lastRow: number;
}

export interface RoundIndex {
  rounds: number[][];
  /** Round number, 1-based, for each stitch id. */
  roundOf: Map<number, number>;
  /**
   * Every worked stitch's id, ascending, so that "how many have been worked"
   * is a binary search rather than a walk of eighty thousand stitches.
   */
  worked: number[];
  labels: string[];
  totalRounds: number;
  /** The piece each round belongs to. */
  roundPieces: string[];
  /** The pieces, in the order they are knitted, with their rounds. */
  pieces: PieceSpan[];
  /** Whether each is a round or a short row; see Needles.row. */
  roundKinds: RoundKind[];
  /** What each round is numbered, by its place from 0: its row of the chart. */
  rows: number[];
  /**
   * Where a marker is reached part way along a round or row: the stitch just
   * before it, with what the marker marks. A run stops there. See
   * marker-routes' markersPassed.
   */
  markerAfter?: Map<number, string>;
}

export const indexRounds = (
  rounds: number[][],
  labels: string[] = [],
  roundPieces: string[] = [],
  pieces: Piece[] = [],
  roundKinds: RoundKind[] = [],
  /** What each round is numbered, where the chart says: its row, by chartRows (see view). Otherwise counted from 1. */
  numbered?: number[],
): RoundIndex => {
  const roundOf = new Map<number, number>();
  const worked: number[] = [];
  rounds.forEach((round, index) =>
    round.forEach((id) => {
      roundOf.set(id, index + 1);
      worked.push(id);
    }),
  );
  const rows = rounds.map((_, index) => numbered?.[index] ?? index + 1);
  const spans: PieceSpan[] = [];
  roundPieces.forEach((id, index) => {
    const span = spans.find((candidate) => candidate.id === id);
    if (span) {
      span.last = index + 1;
      span.lastRow = rows[index];
    } else {
      const piece = pieces.find((candidate) => candidate.id === id);
      spans.push({ id, label: piece?.label ?? id, first: index + 1, last: index + 1, lastRow: rows[index] });
    }
  });
  return {
    rounds,
    roundOf,
    worked,
    labels,
    totalRounds: rounds.length,
    roundPieces,
    pieces: spans,
    roundKinds,
    rows,
  };
};

/** How many of an ascending list are at or below a value. */
const countUpTo = (ascending: number[], value: number): number => {
  let low = 0;
  let high = ascending.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (ascending[middle] <= value) low = middle + 1;
    else high = middle;
  }
  return low;
};

export interface Position {
  round: number;
  totalRounds: number;
  label?: string;
  stitchInRound: number;
  stitchesInRound: number;
  /** The piece the round belongs to. */
  piece?: PieceSpan;
  /** What the round is numbered: its row of the chart, counted on from the neck. */
  row: number;
  nextStitchId?: number;
  /** The needle size to change to, where that is the next thing to do. */
  needlesNext?: number;
  /** Whether the next thing to do is join the cast-on into a round. */
  joinNext?: "castOn";
  /**
   * Stitches to put on hold next, and the last of the steps that hold them, a
   * step a stitch: where the knitting is once they are held. What comes
   * next: stitches cast on in their place, part way through the dividing
   * round; the round knitted on past them, part way through a joining round;
   * or the piece set aside, every stitch held, its round done. And what they
   * wait for: a piece to begin from them, a round to knit across them, or a
   * graft. `with` is how many the holder has already, held a moment before:
   * the other end of a block that goes round the beginning of the round.
   */
  holdNext?: {
    holder: string;
    count: number;
    wrap?: boolean;
    last: number;
    then: "castOn" | "on" | "aside";
    for: Fate;
    with?: number;
    /** The piece the held stitches are of. */
    of: string;
    /** The piece that takes them up again: a sleeve begun from them, or the yoke or an underarm's graft. */
    at?: string;
    /** Whether it is the last of a run of holds, nothing more held straight after it. */
    ends: boolean;
  };
  /** Held stitches to take back up next, to begin a piece with them, and the needles they go onto. */
  resumeNext?: { holder: string; count: number; needles?: number };
  /**
   * Held stitches to put back on a needle next: part way round, to knit on
   * across them - a sleeve's, in a joining round - or onto a needle of
   * their own to be grafted, the first holder's or the second's.
   */
  takeUpNext?: { holder: string; count: number; into: "round" | "graft"; second?: boolean; of: string };
  /** A turn next, at the end of a short row, and the side the row after it is worked from. */
  turnNext?: { side: "right" | "wrong" };
  /** A marker to place or take off next, what it marks, and whether it is the round's new beginning. */
  markerNext?: { marker: string; removed?: boolean; begins?: boolean };
  /** A round, or a short row and the side it is worked from. */
  kind: RoundKind;
  finished: boolean;
}

/** What held stitches wait for: a piece to begin from them, a round to knit on across them, or a graft. */
export type Fate = "resume" | "round" | "graft";

/** Whether a step takes held stitches up part way round, to knit on across them, rather than to begin a piece or to graft. */
const takesUpIntoRound = (stitches: Stitch[], id: number, index: RoundIndex): boolean => {
  let before = id - 1;
  while (before > 0 && stitches[before] && isStep(stitches[before])) before--;
  let after = id + 1;
  while (stitches[after] && isStep(stitches[after])) after++;
  const round = index.roundOf.get(before);
  return round !== undefined && round === index.roundOf.get(after);
};

/** What a holder's stitches are held for, from the step that takes them up after `from`, and the piece that step is of. */
const fateOf = (stitches: Stitch[], holder: string, from: number, index: RoundIndex): { fate: Fate; at?: string } => {
  for (let id = from + 1; id < stitches.length; id++) {
    const stitch = stitches[id];
    if (stitch.holder !== holder || (stitch.type !== "resume" && stitch.type !== "takeUp")) continue;
    const at = stitch.piece;
    if (stitch.type === "resume") return { fate: "resume", at };
    return { fate: takesUpIntoRound(stitches, id, index) ? "round" : "graft", at };
  }
  return { fate: "resume" };
};

/** What comes after stitches put on hold: see Position.holdNext. */
const afterHold = (stitches: Stitch[], last: number, index: RoundIndex): "castOn" | "on" | "aside" => {
  let before = last;
  while (before > 0 && stitches[before] && isStep(stitches[before])) before--;
  let after = last + 1;
  while (stitches[after] && isStep(stitches[after])) after++;
  const round = index.roundOf.get(before);
  if (round === undefined || round !== index.roundOf.get(after)) return "aside";
  let next = last + 1;
  while (stitches[next]?.type === "marker") next++;
  return stitches[next]?.type === "castOn" ? "castOn" : "on";
};

/** The piece of the stitches last put on a holder before `at`. */
const heldPiece = (stitches: Stitch[], holder: string, at: number): string => {
  for (let id = at - 1; id > 0; id--) {
    const stitch = stitches[id];
    if (stitch.type === "hold" && stitch.holder === holder) return stitches[stitch.links[0]]?.piece ?? "";
  }
  return "";
};

/** How many stitches a holder has had put on it before `at`, and not taken up since. */
const heldBefore = (stitches: Stitch[], holder: string, at: number): number => {
  let count = 0;
  for (let id = 1; id < at; id++) {
    const stitch = stitches[id];
    if (stitch.holder !== holder) continue;
    if (stitch.type === "hold") count++;
    else if (stitch.type === "resume" || stitch.type === "takeUp") count = 0;
  }
  return count;
};

export const positionOf = (
  stitches: Stitch[],
  progress: number,
  index: RoundIndex,
): Position => {
  const lastId = stitches.length > 0 ? stitches[stitches.length - 1].id : 0;
  const nextStitchId = progress >= lastId ? undefined : progress + 1;
  const next = nextStitchId === undefined ? undefined : stitches[nextStitchId];
  const stepNext = next !== undefined && isStep(next);

  /*
   * Which round this is. Before a stitch, it is that stitch's round. Before
   * a step, it is the round last worked into - the round just finished, for
   * a step between rounds, or the round in progress, for stitches put on hold
   * part way round - except before taking held stitches back up, which is
   * the start of a new piece and belongs to the round it begins.
   */
  let reference = nextStitchId ?? progress;
  // Taking held stitches up to graft them begins a piece, the graft's row, as resuming them does.
  const begins = next?.type === "resume" || (next?.type === "takeUp" && !takesUpIntoRound(stitches, next.id, index));
  if (begins) {
    while (stitches[reference] && !isFabric(stitches[reference])) reference++;
  } else if (stepNext) {
    reference = progress;
    while (reference > 0 && stitches[reference] && isStep(stitches[reference])) reference--;
  }
  while (reference > 0 && !index.roundOf.has(reference)) reference--;
  const round = index.roundOf.get(reference) ?? index.totalRounds;
  const ids = index.rounds[round - 1] ?? [];
  const at = ids.indexOf(reference);
  const piece = index.pieces.find((span) => round >= span.first && round <= span.last);

  return {
    round,
    totalRounds: index.totalRounds,
    label: index.labels[round - 1],
    stitchInRound:
      begins ? 0 : stepNext ? at + 1 : Math.max(at + 1, 1),
    stitchesInRound: ids.length,
    piece,
    row: index.rows[round - 1] ?? round,
    nextStitchId,
    needlesNext: next?.type === "needles" ? next.needles : undefined,
    joinNext: next?.type === "join" ? "castOn" : undefined,
    holdNext:
      next?.type === "hold"
        ? (() => {
            const { count, last } = holdFrom(stitches, next.id);
            const holder = next.holder ?? "";
            const already = heldBefore(stitches, holder, next.id);
            let after = last + 1;
            while (stitches[after]?.type === "marker") after++;
            const { fate, at } = fateOf(stitches, holder, last, index);
            return {
              holder,
              count,
              last,
              ...(next.wrap ? { wrap: true } : {}),
              then: afterHold(stitches, last, index),
              for: fate,
              ...(already > 0 ? { with: already } : {}),
              of: stitches[next.links[0]]?.piece ?? "",
              ...(at ? { at } : {}),
              ends: stitches[after]?.type !== "hold",
            };
          })()
        : undefined,
    resumeNext:
      next?.type === "resume"
        ? { holder: next.holder ?? "", count: next.count ?? 0, ...(next.needles === undefined ? {} : { needles: next.needles }) }
        : undefined,
    takeUpNext:
      next?.type === "takeUp"
        ? {
            holder: next.holder ?? "",
            count: next.count ?? 0,
            into: begins ? "graft" : "round",
            ...(begins && stitches[next.id - 1]?.type === "takeUp" ? { second: true } : {}),
            of: heldPiece(stitches, next.holder ?? "", next.id),
          }
        : undefined,
    turnNext:
      next?.type === "turn"
        ? { side: index.roundKinds[round] === "wrong" ? "wrong" : "right" }
        : undefined,
    markerNext:
      next?.type === "marker"
        ? {
            marker: next.marker ?? "",
            ...(next.removed ? { removed: true } : {}),
            ...(next.begins ? { begins: true } : {}),
          }
        : undefined,
    kind: index.roundKinds[round - 1] ?? "round",
    finished: nextStitchId === undefined,
  };
};

/**
 * What the round in hand is called: "round 23", by its row of the chart, or,
 * on a short row, what the pattern calls the row - "short row 3, right side".
 */
export const roundName = (position: Pick<Position, "kind" | "label" | "row">): string => {
  if (position.kind !== "round" && position.label) {
    const name = position.label.split(" · ").pop() ?? position.label;
    return name.charAt(0).toLowerCase() + name.slice(1);
  }
  return `round ${position.row}`;
};

/**
 * What every round is called in the knitting, by its place from 0: "Yoke,
 * short row 2, wrong side", "Body, round 23" - as the knitting panel names
 * the round in hand, for a chart of the whole sweater to name any of them.
 */
export const roundNames = (index: RoundIndex): string[] =>
  index.rounds.map((_, at) => {
    const round = at + 1;
    const piece = index.pieces.find((span) => round >= span.first && round <= span.last);
    const label = index.labels[at];
    const kind = index.roundKinds[at] ?? "round";
    const name = roundName({ kind, label, row: index.rows[at] });
    return piece ? `${piece.label}, ${name}` : `Round ${round}`;
  });

/**
 * What every round is, by its place from 0, to say beside its name: what the
 * pattern calls it, less the section the name already places it in -
 * "dividing round", "plain round", "OXO, row 5". Nothing for a short row,
 * whose name is already what the pattern calls it.
 */
export const roundWhats = (index: RoundIndex): string[] =>
  index.rounds.map((_, at) => {
    const label = index.labels[at] ?? "";
    return (index.roundKinds[at] ?? "round") === "round" ? (label.split(" · ").pop() ?? label) : "";
  });

/** "Body, round 119 of 237": where you are, in the piece you are knitting, and the round it ends with. */
export const whereYouAre = (position: Position): string =>
  position.piece
    ? position.kind === "round"
      ? `${position.piece.label}, round ${position.row} of ${position.piece.lastRow}`
      : `${position.piece.label}, ${roundName(position)}`
    : `Round ${position.round} of ${position.totalRounds}`;

export interface Run {
  slot: string;
  type: KindId;
  length: number;
  startId: number;
  endId: number;
  /** Worked from the wrong side, on a short row purled back. */
  wrongSide?: boolean;
  /**
   * A rib in one yarn, read as a pattern writes it rather than a stitch at a
   * time: the stitches that repeat, each with how many - one knit and one
   * purl, "(k1, p1)". A rib bound off in pattern is one too.
   */
  repeat?: { type: KindId; count: number }[];
  /** The marker reached at its end, part way along the round: what it marks. */
  marker?: string;
}

type Worked = KindId;

/**
 * What a knitter calls a kind: see kinds' said. The one-for-one stitches are
 * counted as stitches - "purl 2", "pick up and knit 6" - and the rest as
 * repetitions of themselves, because that is how a pattern writes them: you
 * do not work three stitches of k2tog, you work k2tog three times.
 */
const words = kinds;

/** "knit", "purl", "knit tbl", "k2tog". */
export const stitchWord = (type: Worked): string =>
  [words[type].said, words[type].after].filter(Boolean).join(" ");

/** A rib's stitch as a pattern abbreviates it, from the side worked: "k", "p". */
const ribLetter = (type: KindId): string => (kinds[type].purlwise ? "p" : "k");

/** The stitches of a rib's repeat as a pattern writes them, from the side worked: "k1, p1". */
const ribUnit = (run: Pick<Run, "repeat" | "wrongSide">): string =>
  (run.repeat ?? [])
    .map(({ type, count }) => `${ribLetter(type)}${count}`)
    .join(", ");

const boundOffInPattern = (run: Pick<Run, "repeat">): boolean => (run.repeat ?? []).some(({ type }) => boundOff(type));

/** A run's stitch, in words, from the side it is worked from: see workedAs. */
export const runWord = (run: Pick<Run, "type" | "wrongSide" | "repeat">): string =>
  run.repeat
    ? boundOffInPattern(run)
      ? "bind off in pattern"
      : `(${ribUnit(run)}) rib`
    : stitchWord(run.type);

/** The instruction a run is: "Knit 6", "Purl 2", "K2tog x 3", "(K1, p1) x 48". */
export const runInstruction = (run: Run): string => {
  let phrase: string;
  if (run.repeat && boundOffInPattern(run)) {
    phrase = `bind off ${run.length} in pattern`;
  } else if (run.repeat) {
    const size = run.repeat.reduce((total, { count }) => total + count, 0);
    const times = Math.floor(run.length / size);
    // What is left over is the first stitches of the repeat: "(k1, p1) x 48, k1".
    let left = run.length - times * size;
    const rest: string[] = [];
    for (const { type, count } of run.repeat) {
      if (left <= 0) break;
      rest.push(`${ribLetter(type)}${Math.min(count, left)}`);
      left -= count;
    }
    phrase = [`(${ribUnit(run)}) x ${times}`, ...rest].join(", ");
  } else {
    const { said, after, perStitch } = words[run.type];
    phrase = perStitch
      ? [said, run.length, after].filter(Boolean).join(" ")
      : run.length === 1
        ? said
        : `${said} x ${run.length}`;
  }
  // A capital for the first letter, past any bracket a rib opens with.
  return phrase.replace(/[a-z]/i, (letter) => letter.toUpperCase());
};

/** The stitch a rib alternates with, in one yarn: a knit with a purl, and bound off so in pattern. */
const ribPartner: Partial<Record<KindId, KindId>> = {
  k1: "p1",
  p1: "k1",
  bindOff: "bindOffPurl",
  bindOffPurl: "bindOff",
};

/**
 * The run of one yarn and one stitch starting at the next stitch.
 *
 * This is the instruction that matters in Fair Isle: work this many of this
 * stitch in this colour, then change. A run stops at the end of a round,
 * because that is where a knitter's attention resets, and at a step, which is
 * never part of one.
 */
export const currentRun = (
  stitches: Stitch[],
  progress: number,
  index: RoundIndex,
): Run | undefined => {
  const startId = progress + 1;
  const first = stitches[startId];
  if (!first || isStep(first)) return undefined;

  const round = index.roundOf.get(startId);
  const type = first.type;

  // A KFB is one action at the needles but two loops: report it as one.
  if (makesTwo(type)) {
    const second = stitches[startId + 1];
    if (second && isMakeOne(second) && second.slot === first.slot && index.roundOf.get(second.id) === round) {
      return {
        slot: first.slot,
        type,
        length: 1,
        startId,
        endId: second.id,
        ...(first.wrongSide ? { wrongSide: true } : {}),
        ...(index.markerAfter?.has(second.id) ? { marker: index.markerAfter.get(second.id)! } : {}),
      };
    }
  }

  /** Whether a stitch goes on in the same yarn, from the same side, in the same round. */
  const alongside = (candidate: Stitch | undefined): candidate is Stitch =>
    candidate !== undefined &&
    candidate.slot === first.slot &&
    Boolean(candidate.wrongSide) === Boolean(first.wrongSide) &&
    index.roundOf.get(candidate.id) === round;

  // Up to a marker part way along, and no further: the run takes you to it.
  const stops = index.markerAfter;
  const markerAt = (id: number) => (stops?.has(id) ? { marker: stops.get(id)! } : {});
  let endId = startId;
  for (let id = startId + 1; !stops?.has(endId); id++) {
    const candidate = stitches[id];
    if (!alongside(candidate) || candidate.type !== type) break;
    endId = id;
  }

  /*
   * A rib in one yarn - a knit or two and a purl or two, again and again -
   * is one instruction, "(k1, p1) x 48", as a pattern writes it, rather than
   * a stitch at a time. It is only a rib where the repeat goes round at
   * least twice; a two-colour rib changes yarn at every turn of it, and so
   * is runs of its own.
   */
  const partner = ribPartner[type];
  const knits = endId - startId + 1;
  if (partner && knits <= 3) {
    let purls = 0;
    while (purls < 4 && alongside(stitches[endId + 1 + purls]) && stitches[endId + 1 + purls].type === partner) purls++;
    if (purls >= 1 && purls <= 3) {
      const unit = [...Array<KindId>(knits).fill(type), ...Array<KindId>(purls).fill(partner)];
      let end = startId;
      for (let id = startId; alongside(stitches[id]) && stitches[id].type === unit[(id - startId) % unit.length]; id++) {
        end = id;
        if (stops?.has(id)) break;
      }
      if (end - startId + 1 >= 2 * unit.length) {
        return {
          slot: first.slot,
          type,
          length: end - startId + 1,
          startId,
          endId: end,
          ...(first.wrongSide ? { wrongSide: true } : {}),
          repeat: [
            { type, count: knits },
            { type: partner, count: purls },
          ],
          ...markerAt(end),
        };
      }
    }
  }

  return {
    slot: first.slot,
    type,
    length: endId - startId + 1,
    startId,
    endId,
    ...(first.wrongSide ? { wrongSide: true } : {}),
    ...markerAt(endId),
  };
};

export const upcomingRuns = (
  stitches: Stitch[],
  progress: number,
  index: RoundIndex,
  count = 3,
): Run[] => {
  const runs: Run[] = [];
  let at = progress;
  for (let i = 0; i < count; i++) {
    const run = currentRun(stitches, at, index);
    if (!run) break;
    runs.push(run);
    at = run.endId;
  }
  return runs;
};

/**
 * A round written out, as a pattern writes it: its runs in working order,
 * with any step part way through it in its place - the dividing round's
 * sleeves going on hold between the back and the underarm, each a run of
 * steps said as one, with how many stitches it holds.
 */
export type RoundPart = { run: Run } | { step: Stitch; count?: number };

export const roundParts = (stitches: Stitch[], ids: number[], index: RoundIndex): RoundPart[] => {
  const parts: RoundPart[] = [];
  const last = ids[ids.length - 1] ?? 0;
  let at = (ids[0] ?? 1) - 1;
  while (at < last) {
    const next = stitches[at + 1];
    if (!next) break;
    if (next.type === "hold") {
      const { count, last: held } = holdFrom(stitches, next.id);
      parts.push({ step: next, count });
      at = held;
      continue;
    }
    if (isStep(next)) {
      parts.push({ step: next });
      at++;
      continue;
    }
    const run = currentRun(stitches, at, index);
    if (!run) break;
    parts.push({ run });
    at = run.endId;
  }
  return parts;
};

/** Stitches that are worked: not the phantom, and not the steps. */
export const workable = (stitches: Stitch[]): Stitch[] => stitches.filter(isFabric);

export const totals = (
  index: RoundIndex,
  progress: number,
): { worked: number; total: number; remaining: number; percent: number } => {
  const total = index.worked.length;
  const done = countUpTo(index.worked, Math.max(progress, 0));
  return {
    worked: done,
    total,
    remaining: total - done,
    percent: total === 0 ? 0 : (100 * done) / total,
  };
};

/**
 * Id of the last stitch to work to finish the round holding `progress + 1` -
 * or, where a step comes part way through it, the last stitch before the
 * step. The dividing round puts the sleeves on hold half way round, and "end
 * of round" must never walk past that without saying so.
 */
export const endOfRound = (
  progress: number,
  index: RoundIndex,
  stitches?: Stitch[],
): number | undefined => {
  const round = index.roundOf.get(progress + 1);
  if (round === undefined) return undefined;
  const ids = index.rounds[round - 1];
  const last = ids?.[ids.length - 1];
  if (last === undefined || !stitches) return last;
  for (let id = progress + 1; id <= last; id++) {
    if (stitches[id] && isStep(stitches[id])) return id - 1;
  }
  return last;
};
