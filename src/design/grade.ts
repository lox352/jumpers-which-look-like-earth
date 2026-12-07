import type { Measurements, Tension } from "../knitting/pattern/design";
import type { DivideSegment, JoinSegment, RoundSpec, Section, ShapingOp, Size, SweaterPattern } from "../knitting/engine/script";
import { buildSweater } from "../knitting/engine/engine";
import type { SweaterStitches } from "../knitting/pattern/knitted";
import { Shaper, bodyFor } from "../knitting/fitted/body";
import type { Construction } from "./constructions";

/**
 * A sweater's knitting, worked out from a size, a tension and a way of
 * shaping the yoke.
 *
 * There is no chart. Every stitch is knitted in one yarn, slot "A", and the
 * Earth decides each stitch's colour afterwards, on the page, as the globe is
 * turned (see earth/). So the knitting depends only on what changes the
 * stitch counts - the construction, the size and the tension - and is made
 * again only when one of those changes.
 *
 * All three are designed top down in one piece, from the neck: a ribbed
 * neck (or none, the cast-on its edge), German short rows to raise the back of it, the yoke, a dividing
 * round that puts the sleeves on hold and casts on the underarms, the body
 * to a ribbed hem, then each sleeve picked up round its underarm and
 * decreased to a ribbed cuff. Any of them can be knitted the other way, from
 * the hem and the cuffs up, the same jumper row for row: see bottomUp, and
 * docs/bottom-up.md. They differ only in where the yoke grows:
 *
 * - **round**: evenly all the way round, in increase rounds every few rounds,
 *   like a cone that stops growing a little above the divide;
 * - **fitted**: the same counts in the same rounds as the round yoke, each
 *   round's new stitches put where bodies have the room for them - over the
 *   shoulders and the top of the chest - and not evenly (the shaped yoke of
 *   Sweat Shop's samplers: knitting/fitted/body.ts);
 * - **raglan**: in four lines from the neck to the underarms, two stitches at
 *   each line in a round, the body's panels and the sleeves' each as often as
 *   they need to arrive at their own widths together.
 */

export type { Construction };

export const constructions: { id: Construction; label: string; about: string }[] = [
  { id: "round", label: "Round yoke", about: "Grows evenly all the way round, a cone from the neck." },
  { id: "fitted", label: "Fitted yoke", about: "The same counts, each round's increases put where a body needs the room." },
  { id: "raglan", label: "Raglan", about: "Grows along four lines from the neck to the underarms." },
];

export interface SizeSpec {
  id: string;
  label: string;
  toFitChestCm: number;
  finished: Measurements;
}

/*
 * Standard body measurements with about ten centimetres of ease at the chest,
 * five at the upper arm, and a neck wide enough to go over a head: Sweat
 * Shop's own grading table.
 */
const size = (id: string, label: string, toFitChestCm: number, chestCm: number, neckCm: number, yokeDepthCm: number, bodyLengthCm: number, upperArmCm: number, sleeveLengthCm: number, cuffCm: number): SizeSpec => ({
  id, label, toFitChestCm, finished: { chestCm, neckCm, yokeDepthCm, bodyLengthCm, upperArmCm, sleeveLengthCm, cuffCm },
});
export const sizes: SizeSpec[] = [
  size("xs", "XS", 76, 86, 44, 19, 35, 29, 43, 19),
  size("s", "S", 86, 96, 45, 20, 36, 31, 44, 19.5),
  size("m", "M", 96, 106, 46, 21, 37, 33, 45, 20),
  size("l", "L", 106, 116, 47, 22, 38, 35.5, 46, 21),
  size("xl", "XL", 116, 126, 48, 23, 39, 38, 47, 22),
  size("2xl", "2XL", 126, 136, 49, 24, 40, 41, 47, 23),
  size("3xl", "3XL", 136, 146, 50, 25, 41, 44, 48, 24),
  size("4xl", "4XL", 146, 156, 51, 26, 42, 47, 48, 25),
];

/** Shetland jumper weight, the yarn of Fair Isle: 28 stitches and 32 rounds to 10cm on 3.25mm needles. */
export const defaultTension: Tension = { stitchesPer10cm: 28, roundsPer10cm: 32 };

/**
 * The neck's edge: k1, p1 rib, or none - from the cast-on straight into the
 * short rows (a raglan knitting one round first, to place its markers), the
 * yoke as deep as ever, so the rounds the rib had are the yoke's. The edge
 * rolls over a little, as plain knitting does.
 */
export type Neck = "rib" | "plain";

/** Which way the jumper is knitted: from the neck down, or from the hem and the cuffs up. */
export type Direction = "top-down" | "bottom-up";

export const directions: { id: Direction; label: string; about: string }[] = [
  {
    id: "top-down",
    label: "From the neck",
    about: "Cast on at the neck and knit down in one piece: the yoke, then the body, then each sleeve picked up round its underarm. Nothing to sew or graft, and it can be tried on as it goes.",
  },
  {
    id: "bottom-up",
    label: "From the hem",
    about: "Knit each sleeve from its cuff and the body from its hem, join them in one round at the underarms, knit the yoke up to the neck, then graft the underarms. The same jumper, row for row, the other way up.",
  },
];

export interface Choice {
  construction: Construction;
  size: string;
  tension: Tension;
  /** Ribbed if not said. */
  neck?: Neck;
  /** Top down if not said. */
  direction?: Direction;
}

/** The counts a size comes to, and the rounds each part takes. */
export interface Counts {
  neck: number;
  body: number;
  underarm: number;
  /** The front's stitches at the divide, and the back's. */
  half: number;
  /** Each sleeve's held stitches, and the sleeve's first round with its underarm picked up. */
  sleeve: number;
  top: number;
  cuff: number;
  yoke: number;
  /** Rounds of the neck's rib - with no rib, the one round placing a raglan's markers, or none. */
  neckRib: number;
  /** Yoke rounds after the short rows, before the dividing round. */
  yokeRounds: number;
  bodyRounds: number;
  hemRib: number;
  sleeveRounds: number;
  cuffRib: number;
}

const even = (value: number) => Math.max(2, Math.round(value / 2) * 2);
/** The nearest number to `value` that is even, or odd, like `like`. */
const sameParity = (value: number, like: number) => {
  const n = Math.round(value);
  return (n - like) % 2 === 0 ? n : n + (value > n ? 1 : -1);
};

export const countsFor = (spec: SizeSpec, tension: Tension): Counts => {
  const st = tension.stitchesPer10cm / 10;
  const rd = tension.roundsPer10cm / 10;
  const m = spec.finished;
  const body = Math.round((m.chestCm * st) / 4) * 4;
  // About four per cent of the body, and even, so a sleeve can begin at its middle.
  const underarm = Math.min(20, Math.max(6, even(body * 0.04)));
  const half = (body - 2 * underarm) / 2;
  const top = even(m.upperArmCm * st);
  const sleeve = top - underarm;
  const neck = even(m.neckCm * st);
  const neckRib = Math.max(6, Math.round(2.5 * rd));
  const hemRib = Math.max(8, Math.round(5 * rd));
  const cuffRib = Math.max(8, Math.round(5 * rd));
  // The short rows add six rows at the back but none at the front, where the yoke is measured.
  const yokeRounds = Math.round(m.yokeDepthCm * rd) - neckRib - 1;
  return {
    neck,
    body,
    underarm,
    half,
    sleeve,
    top,
    cuff: sameParity(m.cuffCm * st, top),
    yoke: 2 * half + 2 * sleeve,
    neckRib,
    yokeRounds,
    bodyRounds: Math.round(m.bodyLengthCm * rd) - 1,
    hemRib,
    sleeveRounds: Math.round(m.sleeveLengthCm * rd),
    cuffRib,
  };
};

/** A round of `count` stitches with new ones at `made` (its indices), as shaping ops: knits, and a make-one at each new place. */
const opsFor = (count: number, made: Set<number>): ShapingOp[] => {
  const ops: ShapingOp[] = [];
  let run = 0;
  for (let i = 0; i < count; i++) {
    if (made.has(i)) {
      if (run) ops.push({ work: "k", times: run });
      run = 0;
      ops.push({ work: "m1" });
    } else run++;
  }
  if (run) ops.push({ work: "k", times: run });
  return ops;
};

/** Spread `add` new stitches evenly through a round that will have `count`: their indices in it. */
const evenly = (count: number, add: number, offset = 0.5): Set<number> => {
  const at = new Set<number>();
  for (let j = 0; j < add; j++) at.add(Math.min(count - 1, Math.floor(((j + offset) * count) / add)));
  return at;
};

const shortRowsFor = (neck: number) => ({ first: Math.round(neck * 0.16), extend: Math.round(neck * 0.05), pairs: 3 });

/**
 * The counts of a round or fitted yoke, round by round after the short rows:
 * growing from the neck to the yoke's count by about two thirds of the way
 * down - a yoke is a cone over the shoulders and a band round the chest and
 * arms below them - in an increase round every third round.
 */
export const roundYokeCounts = (c: Counts): number[] => {
  const growing = Math.max(3, Math.round(c.yokeRounds * 0.68));
  const every = 3;
  const steps = Math.max(1, Math.floor(growing / every));
  const counts: number[] = [];
  let n = c.neck;
  for (let r = 0; r < c.yokeRounds; r++) {
    const step = Math.floor(r / every) + 1;
    if (r % every === every - 1 && step <= steps) n = c.neck + Math.round(((c.yoke - c.neck) * step) / steps);
    counts.push(n);
  }
  counts[counts.length - 1] = c.yoke;
  return counts;
};

/**
 * The cast-on and the neck's edge: k1, p1 rib on the finer needles; or with
 * no rib, on the main ones from the start, straight into the short rows -
 * after the round that places a raglan's markers, if there is one.
 */
const neckAndRib = (c: Counts, neck: Neck, markers: RoundSpec[]): RoundSpec[] =>
  neck === "plain"
    ? [
        { type: "needles", to: "main" },
        { type: "castOn", count: c.neck, slot: "A", check: "neck" },
        { type: "join" },
        ...markers,
        { type: "shortRows", ...shortRowsFor(c.neck), slot: "A" },
      ]
    : [
        { type: "castOn", count: c.neck, slot: "A", check: "neck" },
        { type: "join" },
        ...markers,
        { type: "rounds", count: markers.length ? c.neckRib - 1 : c.neckRib, slot: "A", sequence: ["k", "p"] },
        { type: "needles", to: "main" },
        { type: "shortRows", ...shortRowsFor(c.neck), slot: "A" },
      ];

/** The yoke of a round or a fitted sweater: the same counts, the increases placed evenly or where a body needs them. */
const roundYoke = (c: Counts, spec: SizeSpec, tension: Tension, fitted: boolean): RoundSpec[] => {
  const counts = roundYokeCounts(c);
  const shaper = fitted
    ? new Shaper({ body: bodyFor(spec.toFitChestCm), neck: c.neck, roundsPerCm: tension.roundsPer10cm / 10, shortRows: shortRowsFor(c.neck) })
    : undefined;
  // The cast-on and every round of the rib, as the shaper counts the rounds.
  if (shaper) for (let r = 0; r <= c.neckRib; r++) shaper.knitAt(c.neck, []);
  const rounds: RoundSpec[] = [];
  let n = c.neck;
  let plain = 0;
  const flush = () => {
    if (plain) rounds.push({ type: "rounds", count: plain, slot: "A" });
    plain = 0;
  };
  counts.forEach((count) => {
    if (count === n) {
      shaper?.knitAt(count, []);
      plain++;
      return;
    }
    const places = shaper ? new Set(shaper.place(count)) : evenly(count, count - n, (rounds.length % 2) * 0.5 + 0.25);
    shaper?.knitAt(count, [...places]);
    flush();
    rounds.push({ type: "shaping", slot: "A", ops: opsFor(count, places), to: count });
    n = count;
  });
  flush();
  return rounds;
};

/** The raglan's four panels round the neck, from the middle of the back: half the back, a sleeve, the front, a sleeve, half the back. */
export interface RaglanStart {
  back: number;
  sleeve: number;
}

/**
 * Where a raglan's neck splits: a third each to the front and the back and a
 * sixth to each sleeve, each panel short of its width at the divide by an
 * even number (it grows two a round) and the back even, to split at its
 * middle. The neck is what the panels add up to, near the size's.
 */
export const raglanStart = (c: Counts): RaglanStart => {
  const back = even(sameParity(c.neck / 3, c.half));
  const sleeve = sameParity(Math.max(4, c.neck / 6), c.sleeve);
  return { back: (back - c.half) % 2 === 0 ? back : back + 1, sleeve };
};

const lines = ["right back", "right front", "left front", "left back"].map((side) => `the ${side} raglan line`);

/** A raglan's panels after a yoke round: the back's width (and the front's), and each sleeve's. */
interface Panels {
  back: number;
  sleeve: number;
}

const raglanYoke = (c: Counts, start: RaglanStart): { rounds: RoundSpec[]; neck: number; panels: Panels[] } => {
  const R = c.yokeRounds;
  const growBody = (c.half - start.back) / 2;
  const growSleeve = (c.sleeve - start.sleeve) / 2;
  if (growBody > 2 * R || growSleeve > 2 * R)
    throw new Error("can't be knitted at this tension: the raglan needs more increases than its yoke has rounds for. Try more rounds to 10cm, or the round or the fitted yoke.");
  // How many each kind of panel has made by the end of round r, spread evenly over the rounds.
  const upTo = (total: number, r: number) => Math.round((total * (r + 1)) / R);
  const rounds: RoundSpec[] = [];
  const panels: Panels[] = [];
  let plain = 0;
  let back = start.back;
  let sleeve = start.sleeve;
  for (let r = 0; r < R; r++) {
    const b = upTo(growBody, r) - upTo(growBody, r - 1);
    const s = upTo(growSleeve, r) - upTo(growSleeve, r - 1);
    if (b === 0 && s === 0) {
      plain++;
      panels.push({ back, sleeve });
      continue;
    }
    if (plain) rounds.push({ type: "rounds", count: plain, slot: "A" });
    plain = 0;
    /*
     * Each raglan line is a bar two stitches wide, a panel's end stitch
     * either side of its marker, worked plain all the way up; the increases
     * are worked just inside it, one bar of the panel's own each - a second
     * a stitch further in where a panel grows two at an end in a round.
     */
    const panel = (width: number, k: number): ShapingOp[] => {
      if (k === 0) return [{ work: "k", times: width }];
      if (k === 1) return [{ work: "k", times: 1 }, { work: "m1" }, { work: "k", times: width - 2 }, { work: "m1" }, { work: "k", times: 1 }];
      return [
        { work: "k", times: 1 }, { work: "m1" }, { work: "k", times: 1 }, { work: "m1" },
        { work: "k", times: width - 4 },
        { work: "m1" }, { work: "k", times: 1 }, { work: "m1" }, { work: "k", times: 1 },
      ];
    };
    // The back is split at the beginning of the round, so each half of it grows only at its raglan end, inside the bar there.
    const half = back / 2;
    const backFirst: ShapingOp[] =
      b === 0 ? [{ work: "k", times: half }]
      : b === 1 ? [{ work: "k", times: half - 1 }, { work: "m1" }, { work: "k", times: 1 }]
      : [{ work: "k", times: half - 2 }, { work: "m1" }, { work: "k", times: 1 }, { work: "m1" }, { work: "k", times: 1 }];
    const backLast: ShapingOp[] =
      b === 0 ? [{ work: "k", times: half }]
      : b === 1 ? [{ work: "k", times: 1 }, { work: "m1" }, { work: "k", times: half - 1 }]
      : [{ work: "k", times: 1 }, { work: "m1" }, { work: "k", times: 1 }, { work: "m1" }, { work: "k", times: half - 2 }];
    const ops: ShapingOp[] = [
      ...backFirst,
      ...panel(sleeve, s),
      // The front is as wide as the back all the way down.
      ...panel(back, b),
      ...panel(sleeve, s),
      ...backLast,
    ];
    back += 2 * b;
    sleeve += 2 * s;
    panels.push({ back, sleeve });
    rounds.push({ type: "shaping", slot: "A", ops, to: 2 * back + 2 * sleeve });
  }
  if (plain) rounds.push({ type: "rounds", count: plain, slot: "A" });
  if (back !== c.half || sleeve !== c.sleeve) throw new Error(`the raglan came to ${back} and ${sleeve}, not ${c.half} and ${c.sleeve}`);
  return { rounds, neck: 2 * start.back + 2 * start.sleeve, panels };
};

const divide = (c: Counts, raglan: boolean): RoundSpec => {
  const hold = (name: string, before: string | undefined, after: string | undefined): DivideSegment[] => [
    ...(before ? [{ remove: before }] : []),
    { hold: name, count: c.sleeve, castOn: c.underarm, ...(after ? { thenRemove: after } : {}) },
  ];
  return {
    type: "divide",
    slot: "A",
    check: "body",
    segments: [
      { work: c.half / 2 },
      ...hold("sleeve-right", raglan ? lines[0] : undefined, raglan ? lines[1] : undefined),
      { work: c.half },
      ...hold("sleeve-left", raglan ? lines[2] : undefined, raglan ? lines[3] : undefined),
      { work: c.half / 2 },
    ],
  };
};

const body = (c: Counts): RoundSpec[] => [
  { type: "rounds", count: c.bodyRounds - c.hemRib - 1, slot: "A" },
  { type: "needles", to: "rib" },
  { type: "rounds", count: c.hemRib, slot: "A", sequence: ["k", "p"] },
  { type: "bindOff", slot: "A", sequence: ["k", "p"] },
];

/**
 * Which of a sleeve's rounds between the pick-up round and the cuff decrease,
 * counted from the pick-up: none for the first few, then one every so often,
 * evenly, to the cuff's count a little before the cuff.
 */
const sleeveDecreases = (c: Counts): boolean[] => {
  const decreases = (c.top - c.cuff) / 2;
  const plain = c.sleeveRounds - c.cuffRib - 2;
  const first = Math.round(2.5 * (c.sleeveRounds / 45));
  const span = Math.max(decreases, plain - first - Math.round(plain * 0.12));
  const due: boolean[] = [];
  let done = 0;
  for (let r = 0; r < plain; r++) {
    const now = r >= first && done < decreases && Math.floor(((r - first + 1) * decreases) / span) > done;
    if (now) done++;
    due.push(now);
  }
  return due;
};

/** A sleeve: picked up round its underarm, decreased either side of it to the cuff, ribbed and bound off. */
const sleeve = (c: Counts, held: string): RoundSpec[] => {
  const out: RoundSpec[] = [{ type: "piece", held, before: c.underarm / 2, after: c.underarm / 2, slot: "A" }];
  let count = c.top;
  let run = 0;
  for (const due of sleeveDecreases(c)) {
    if (!due) {
      run++;
      continue;
    }
    if (run) out.push({ type: "rounds", count: run, slot: "A" });
    run = 0;
    count -= 2;
    out.push({ type: "shaping", slot: "A", ops: [{ work: "k", times: 1 }, { work: "k2tog" }, { work: "k", times: count - 4 }, { work: "ssk" }, { work: "k", times: 1 }], to: count });
  }
  if (run) out.push({ type: "rounds", count: run, slot: "A" });
  if (count !== c.cuff) throw new Error(`a sleeve came to ${count}, not its cuff's ${c.cuff}`);
  return [
    ...out,
    { type: "needles", to: "rib" },
    { type: "rounds", count: c.cuffRib, slot: "A", sequence: ["k", "p"] },
    { type: "bindOff", slot: "A", sequence: ["k", "p"] },
  ];
};

/* ------------------------------------------------------------- bottom up */

/*
 * The same jumper knitted from the hem and the cuffs up: each sleeve from its
 * cuff, set aside; the body from its hem; a joining round that knits the body
 * and the sleeves into one; the yoke up to the neck; and the underarms grafted.
 *
 * Every whole round of it has as many stitches as its twin in the top-down
 * jumper, counting each piece's rounds from the edge the two share (the
 * cuffs, the hem, the neck), so the two are one jumper. Each shaping round
 * is the mirror of a top-down one: a decrease at each of its make-ones, an
 * increase at each of its decreases. See docs/bottom-up.md.
 */

/** A bottom-up jumper's holders on one side: the sleeve's stitches, knitted into the yoke, and the sleeve's underarm and the body's, grafted together. */
export const holdersOf = (side: "left" | "right") => ({
  sleeve: `sleeve-${side}`,
  sleeveUnderarm: `sleeve-${side} underarm`,
  bodyUnderarm: `body ${side} underarm`,
});

/** The rounds a block of a top-down yoke knits, one by one: what each leaves, and where it made new stitches, by index in it. */
const yokeRoundsOf = (specs: RoundSpec[], from: number): { count: number; made: number[] }[] => {
  const out: { count: number; made: number[] }[] = [];
  let count = from;
  for (const spec of specs) {
    if (spec.type === "rounds") {
      for (let i = 0; i < spec.count; i++) out.push({ count, made: [] });
    } else if (spec.type === "shaping") {
      const made: number[] = [];
      let at = 0;
      for (const op of spec.ops) {
        if ("repeat" in op) throw new Error("a yoke round written with a repeat has no mirror yet");
        if (op.work === "k" || op.work === "p") at += op.times;
        else if (op.work === "m1") made.push(at++);
        else throw new Error(`a yoke round's ${op.work} has no mirror`);
      }
      if (at !== spec.to) throw new Error(`a yoke round makes ${at} stitches, but says ${spec.to}`);
      out.push({ count: spec.to, made });
      count = spec.to;
    } else throw new Error(`a top-down yoke's ${spec.type} has no mirror`);
  }
  return out;
};

/**
 * A bottom-up yoke round mirroring a top-down one that made new stitches at
 * `made`: worked on its `from` stitches, the other way round - its stitch k
 * the top-down's from - 1 - k - with a decrease at the twin of each new
 * stitch, taking it together with a plain stitch beside it. The one before
 * it, by a k2tog; or the one after it, by an ssk. `prefer` says which, for
 * each, where both are free: a raglan's decrease leans away from its line.
 * Either way the decrease stands on the plain stitch's column, so the
 * columns end where the top-down ones began.
 */
const mirrorDecreases = (from: number, made: number[], prefer: (twin: number) => "before" | "after"): ShapingOp[] => {
  const twins = new Set(made.map((m) => from - 1 - m));
  // Each decrease by where it begins: a k2tog at the plain stitch before its twin, an ssk at the twin.
  const at = new Map<number, "k2tog" | "ssk">();
  const taken = new Set<number>();
  const free = (i: number) => i >= 0 && i < from && !twins.has(i) && !taken.has(i);
  for (const twin of [...twins].sort((a, b) => a - b)) {
    const ways = prefer(twin) === "before" ? (["before", "after"] as const) : (["after", "before"] as const);
    const way = ways.find((one) => free(one === "before" ? twin - 1 : twin + 1));
    if (!way) throw new Error(`a yoke decrease at ${twin} of ${from} has no plain stitch beside it to take`);
    const partner = way === "before" ? twin - 1 : twin + 1;
    taken.add(partner);
    if (way === "before") at.set(partner, "k2tog");
    else at.set(twin, "ssk");
  }
  const ops: ShapingOp[] = [];
  let run = 0;
  for (let i = 0; i < from; ) {
    const decrease = at.get(i);
    if (decrease) {
      if (run) ops.push({ work: "k", times: run });
      run = 0;
      ops.push({ work: decrease });
      i += 2;
    } else {
      run++;
      i++;
    }
  }
  if (run) ops.push({ work: "k", times: run });
  return ops;
};

/**
 * Which way a raglan's decrease leans: away from the line nearer it, so
 * that the bar of the line stays whole - "k1, ssk" after a line, "k2tog, k1"
 * before one. The round runs, from the middle of the back: half the back, the
 * left sleeve, the front, the right sleeve, half the back.
 */
const raglanLean = ({ back, sleeve }: Panels) => {
  const half = back / 2;
  const linesAt = [half, half + sleeve, half + sleeve + back, half + 2 * sleeve + back];
  return (twin: number): "before" | "after" => {
    const before = linesAt.filter((line) => line <= twin).pop();
    const after = linesAt.find((line) => line > twin);
    const sinceLine = before === undefined ? Infinity : twin - before;
    const toLine = after === undefined ? Infinity : after - 1 - twin;
    return sinceLine <= toLine ? "after" : "before";
  };
};

/** A sleeve from its cuff: cast on, joined at the middle of the underarm, ribbed, increased either side of the join to the top of the arm, and set aside. */
const sleeveUp = (c: Counts, side: "left" | "right", first: boolean): RoundSpec[] => {
  const holders = holdersOf(side);
  const out: RoundSpec[] = [
    // The first piece begins on the ribbing's needles; each after it changes back to them.
    ...(first ? [] : [{ type: "needles", to: "rib" } as const]),
    { type: "castOn", count: c.cuff, slot: "A", check: "cuff" },
    { type: "join" },
    { type: "rounds", count: c.cuffRib, slot: "A", sequence: ["k", "p"] },
    { type: "needles", to: "main" },
  ];
  /*
   * The top-down sleeve's rounds from the cuff back up to its pick-up
   * round: the first, the twin of its last before the cuff, plain; each
   * after it increasing where the top-down round below its twin decreased.
   */
  let count = c.cuff;
  let run = 1;
  const due = sleeveDecreases(c);
  for (let r = due.length - 1; r >= 0; r--) {
    if (!due[r]) {
      run++;
      continue;
    }
    if (run) out.push({ type: "rounds", count: run, slot: "A" });
    run = 0;
    out.push({ type: "shaping", slot: "A", ops: [{ work: "k", times: 2 }, { work: "m1" }, { work: "k", times: count - 4 }, { work: "m1" }, { work: "k", times: 2 }], to: count + 2 });
    count += 2;
  }
  if (run) out.push({ type: "rounds", count: run, slot: "A" });
  if (count !== c.top) throw new Error(`a sleeve came to ${count}, not its top's ${c.top}`);
  // The underarm, half of it either side of the beginning of the round, to be grafted; the rest for the yoke.
  out.push({
    type: "setAside",
    holds: [
      { hold: holders.sleeveUnderarm, count: c.underarm / 2 },
      { hold: holders.sleeve, count: c.sleeve },
      { hold: holders.sleeveUnderarm, count: c.underarm / 2 },
    ],
  });
  return out;
};

/** The body from its hem: cast on, joined at the middle of the back, ribbed, and knitted up to the underarms - as many rounds as the top-down body, its dividing round's twin the last. */
const bodyUp = (c: Counts): RoundSpec[] => [
  { type: "needles", to: "rib" },
  { type: "castOn", count: c.body, slot: "A", check: "body" },
  { type: "join" },
  { type: "rounds", count: c.hemRib, slot: "A", sequence: ["k", "p"] },
  { type: "needles", to: "main" },
  { type: "rounds", count: c.bodyRounds - c.hemRib, slot: "A" },
];

/**
 * The joining round, the top-down dividing round turned round: from the
 * middle of the back, which meets the left sleeve first - half the back, the
 * body's left underarm on hold, across the left sleeve, the front, the right
 * underarm on hold, across the right sleeve, and the other half of the back.
 * A raglan's lines are marked either side of each sleeve.
 */
const joinRound = (c: Counts, raglan: boolean): RoundSpec => {
  const left = holdersOf("left");
  const right = holdersOf("right");
  const mark = (line: number): JoinSegment[] => (raglan ? [{ place: lines[line] }] : []);
  return {
    type: "joinRound",
    slot: "A",
    check: "yoke",
    segments: [
      { work: c.half / 2 },
      { hold: left.bodyUnderarm, count: c.underarm },
      ...mark(3),
      { takeUp: left.sleeve },
      ...mark(2),
      { work: c.half },
      { hold: right.bodyUnderarm, count: c.underarm },
      ...mark(1),
      { takeUp: right.sleeve },
      ...mark(0),
      { work: c.half / 2 },
    ],
  };
};

/**
 * The yoke from the joining round to the neck: the top-down yoke's rounds
 * in reverse, each decreasing where the round before its twin increased;
 * the short rows, shortening; and the neck, ribbed or not, bound off.
 *
 * A raglan's first top-down yoke round increases, straight after its short
 * rows, so its mirror would fall in the short rows - which do not go all the
 * way round. Its bottom-up short rows are worked on the wider round, and the
 * round after them makes those decreases, taking the raglan's markers off:
 * the twin of the top-down round that placed them, a plain round in place of
 * the first round of the rib.
 */
const yokeUp = (c: Counts, neck: Neck, topDown: RoundSpec[], panels?: Panels[]): RoundSpec[] => {
  const raglan = panels !== undefined;
  const rounds = yokeRoundsOf(topDown, c.neck);
  const lean = (r: number) => (panels ? raglanLean(panels[r]) : () => "before" as const);
  const out: RoundSpec[] = [joinRound(c, raglan)];
  let plain = 0;
  for (let r = rounds.length - 2; r >= 0; r--) {
    const above = rounds[r + 1];
    if (above.made.length === 0) {
      plain++;
      continue;
    }
    if (plain) out.push({ type: "rounds", count: plain, slot: "A" });
    plain = 0;
    out.push({ type: "shaping", slot: "A", ops: mirrorDecreases(above.count, above.made, lean(r + 1)), to: rounds[r].count });
  }
  if (plain) out.push({ type: "rounds", count: plain, slot: "A" });
  // The short rows, the widest pair first: every place round the back as often in a row as top down.
  const short = shortRowsFor(c.neck);
  out.push({ type: "shortRows", first: short.first + short.extend * (short.pairs - 1), extend: -short.extend, pairs: short.pairs, slot: "A" });
  const first = rounds[0];
  if (raglan) {
    const { back, sleeve } = raglanStart(c);
    const removals = [back / 2, back / 2 + sleeve, back / 2 + sleeve + back, back / 2 + 2 * sleeve + back].map((after, i) => ({ after, remove: lines[3 - i] }));
    out.push(
      first.made.length
        ? { type: "shaping", slot: "A", ops: mirrorDecreases(first.count, first.made, lean(0)), to: c.neck, markers: removals }
        : { type: "rounds", count: 1, slot: "A", markers: removals },
    );
  } else if (first.made.length) throw new Error("the yoke's first round increases, and the neck has no round to mirror it");
  const ribbed = neck === "rib";
  if (ribbed) {
    out.push({ type: "needles", to: "rib" }, { type: "rounds", count: raglan ? c.neckRib - 1 : c.neckRib, slot: "A", sequence: ["k", "p"] });
  }
  out.push({ type: "bindOff", slot: "A", check: "neck", ...(ribbed ? { sequence: ["k", "p"] as ("k" | "p")[] } : {}) });
  return out;
};

/** The sections of a jumper knitted bottom up, in the order knitted: see the top of this part. */
const bottomUp = (c: Counts, neck: Neck, yoke: RoundSpec[], panels?: Panels[]): Section[] => {
  const graft = (side: "left" | "right"): RoundSpec => ({ type: "graft", front: holdersOf(side).bodyUnderarm, back: holdersOf(side).sleeveUnderarm, slot: "A" });
  return [
    { label: "Left sleeve", piece: "sleeve-left", rounds: sleeveUp(c, "left", true) },
    { label: "Right sleeve", piece: "sleeve-right", rounds: sleeveUp(c, "right", false) },
    { label: "Body", piece: "body", rounds: bodyUp(c) },
    { label: "Yoke and neck", piece: "yoke", rounds: yokeUp(c, neck, yoke, panels) },
    { label: "Left underarm", piece: "underarm-left", rounds: [graft("left")] },
    { label: "Right underarm", piece: "underarm-right", rounds: [graft("right")] },
  ];
};

export const specOf = (id: string): SizeSpec => {
  const spec = sizes.find((one) => one.id === id);
  if (!spec) throw new Error(`no size ${id}`);
  return spec;
};

/** The script of a size, as Sweat Shop's engine reads one. */
export const scriptFor = ({ construction, size: sizeId, tension, neck = "rib", direction = "top-down" }: Choice): { size: Size; counts: Counts } => {
  const spec = specOf(sizeId);
  const c = countsFor(spec, tension);
  // No rib: the rounds it had go to the yoke, but for a raglan's round placing its markers.
  if (neck === "plain") {
    const kept = construction === "raglan" ? 1 : 0;
    c.yokeRounds += c.neckRib - kept;
    c.neckRib = kept;
  }
  let yoke: RoundSpec[];
  let start: RoundSpec[];
  let panels: Panels[] | undefined;
  if (construction === "raglan") {
    const r = raglanStart(c);
    const yokeOf = raglanYoke(c, r);
    c.neck = yokeOf.neck;
    panels = yokeOf.panels;
    const at = [r.back / 2, r.back / 2 + r.sleeve, r.back / 2 + r.sleeve + r.back, r.back / 2 + 2 * r.sleeve + r.back];
    start = neckAndRib(c, neck, [{ type: "rounds", count: 1, slot: "A", ...(neck === "plain" ? {} : { sequence: ["k", "p"] as ("k" | "p")[] }), markers: at.map((after, i) => ({ after, place: lines[i] })) }]);
    yoke = yokeOf.rounds;
  } else {
    start = neckAndRib(c, neck, []);
    yoke = roundYoke(c, spec, tension, construction === "fitted");
  }
  const sections: Section[] =
    direction === "bottom-up"
      ? bottomUp(c, neck, yoke, panels)
      : [
          { label: "Neck and yoke", piece: "yoke", rounds: [...start, ...yoke] },
          { label: "Body", piece: "body", rounds: [divide(c, construction === "raglan"), ...body(c)] },
          { label: "Right sleeve", piece: "sleeve-right", rounds: sleeve(c, "sleeve-right") },
          { label: "Left sleeve", piece: "sleeve-left", rounds: sleeve(c, "sleeve-left") },
        ];
  return {
    counts: c,
    size: {
      id: spec.id,
      label: spec.label,
      toFitChestCm: spec.toFitChestCm,
      finished: spec.finished,
      stitchesPer10cm: tension.stitchesPer10cm,
      roundsPer10cm: tension.roundsPer10cm,
      needlesMm: 3.25,
      ribNeedlesMm: 2.75,
      sections,
      checks: {},
    },
  };
};

/** Knit a choice through Sweat Shop's engine: every stitch and step, in the order they are worked. */
export const knit = (choice: Choice): { knitted: SweaterStitches; counts: Counts } => {
  const { size, counts } = scriptFor(choice);
  const pattern = { id: `earth-${choice.construction}${choice.direction === "bottom-up" ? "-up" : ""}`, charts: [], sizes: [size] } as unknown as SweaterPattern;
  return { knitted: buildSweater(pattern, size.id), counts };
};
