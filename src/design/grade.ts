import type { Measurements, Tension } from "../knitting/pattern/design";
import type { DivideSegment, RoundSpec, Section, ShapingOp, Size, SweaterPattern } from "../knitting/engine/script";
import { buildSweater } from "../knitting/engine/engine";
import type { SweaterStitches } from "../knitting/pattern/knitted";
import { Shaper, bodyFor } from "../knitting/fitted/body";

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
 * All three are knitted top down in one piece, from the neck: a ribbed
 * neck (or none, the cast-on its edge), German short rows to raise the back of it, the yoke, a dividing
 * round that puts the sleeves on hold and casts on the underarms, the body
 * to a ribbed hem, then each sleeve picked up round its underarm and
 * decreased to a ribbed cuff. They differ only in where the yoke grows:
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

export type Construction = "round" | "fitted" | "raglan";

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

export interface Choice {
  construction: Construction;
  size: string;
  tension: Tension;
  /** Ribbed if not said. */
  neck?: Neck;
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

const raglanYoke = (c: Counts, start: RaglanStart): { rounds: RoundSpec[]; neck: number } => {
  const R = c.yokeRounds;
  const growBody = (c.half - start.back) / 2;
  const growSleeve = (c.sleeve - start.sleeve) / 2;
  if (growBody > 2 * R || growSleeve > 2 * R) throw new Error("the raglan needs more increases than its yoke has rounds for");
  // How many each kind of panel has made by the end of round r, spread evenly over the rounds.
  const upTo = (total: number, r: number) => Math.round((total * (r + 1)) / R);
  const rounds: RoundSpec[] = [];
  let plain = 0;
  let back = start.back;
  let sleeve = start.sleeve;
  for (let r = 0; r < R; r++) {
    const b = upTo(growBody, r) - upTo(growBody, r - 1);
    const s = upTo(growSleeve, r) - upTo(growSleeve, r - 1);
    if (b === 0 && s === 0) {
      plain++;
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
    rounds.push({ type: "shaping", slot: "A", ops, to: 2 * back + 2 * sleeve });
  }
  if (plain) rounds.push({ type: "rounds", count: plain, slot: "A" });
  if (back !== c.half || sleeve !== c.sleeve) throw new Error(`the raglan came to ${back} and ${sleeve}, not ${c.half} and ${c.sleeve}`);
  return { rounds, neck: 2 * start.back + 2 * start.sleeve };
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

/** A sleeve: picked up round its underarm, decreased either side of it to the cuff, ribbed and bound off. */
const sleeve = (c: Counts, held: string): RoundSpec[] => {
  const decreases = (c.top - c.cuff) / 2;
  const plain = c.sleeveRounds - c.cuffRib - 2;
  const first = Math.round(2.5 * (c.sleeveRounds / 45));
  const span = Math.max(decreases, plain - first - Math.round(plain * 0.12));
  const out: RoundSpec[] = [{ type: "piece", held, before: c.underarm / 2, after: c.underarm / 2, slot: "A" }];
  let done = 0;
  let count = c.top;
  let run = 0;
  for (let r = 0; r < plain; r++) {
    const due = r >= first && done < decreases && Math.floor(((r - first + 1) * decreases) / span) > done;
    if (!due) {
      run++;
      continue;
    }
    if (run) out.push({ type: "rounds", count: run, slot: "A" });
    run = 0;
    count -= 2;
    done++;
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

export const specOf = (id: string): SizeSpec => {
  const spec = sizes.find((one) => one.id === id);
  if (!spec) throw new Error(`no size ${id}`);
  return spec;
};

/** The script of a size, as Sweat Shop's engine reads one. */
export const scriptFor = ({ construction, size: sizeId, tension, neck = "rib" }: Choice): { size: Size; counts: Counts } => {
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
  if (construction === "raglan") {
    const r = raglanStart(c);
    const yokeOf = raglanYoke(c, r);
    c.neck = yokeOf.neck;
    const at = [r.back / 2, r.back / 2 + r.sleeve, r.back / 2 + r.sleeve + r.back, r.back / 2 + 2 * r.sleeve + r.back];
    start = neckAndRib(c, neck, [{ type: "rounds", count: 1, slot: "A", ...(neck === "plain" ? {} : { sequence: ["k", "p"] as ("k" | "p")[] }), markers: at.map((after, i) => ({ after, place: lines[i] })) }]);
    yoke = yokeOf.rounds;
  } else {
    start = neckAndRib(c, neck, []);
    yoke = roundYoke(c, spec, tension, construction === "fitted");
  }
  const sections: Section[] = [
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
  const pattern = { id: `earth-${choice.construction}`, charts: [], sizes: [size] } as unknown as SweaterPattern;
  return { knitted: buildSweater(pattern, size.id), counts };
};
