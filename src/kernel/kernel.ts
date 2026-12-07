/*
 * The site's kernel: its slow loops, written once in Rust (kernel/src) and
 * compiled to WebAssembly - each stitch's yarn for an Earth, and the fitted
 * maps' solvers. Here, what each reads is laid out in the kernel's memory and
 * what it writes read back. Made from an instance of the module: the page's
 * and its worker's from the file they fetch (site.ts); the link maker's from
 * the module Cloudflare compiled as it deployed it.
 */

/** What the module exports: see kernel/src. Pointers are offsets into its memory. */
export interface Exports {
  memory: WebAssembly.Memory;
  alloc(size: number): number;
  free(at: number, size: number): void;
  dye(dir: number, n: number, m: number, cells: number, out: number): void;
  cellOf(ex: number, ey: number, ez: number): number;
  oneYarnARib(yarns: number, groups: number, n: number, out: number, hasHoles: number, holeYarns: number, holeGroups: number, h: number, alone: number, aloneN: number): void;
  twoARound(yarns: number, n: number, round: number, rounds: number, below: number, rib: number, out: number): void;
  lsNew(m: number, n: number, entries: number): number;
  lsStart(ls: number): number;
  lsColumn(ls: number): number;
  lsValue(ls: number): number;
  lsRhs(ls: number): number;
  lsX(ls: number): number;
  lsBegin(ls: number): void;
  lsRun(ls: number, tolerance: number, most: number, every: number): number;
  lsGamma(ls: number): number;
  lsGamma0(ls: number): number;
  lsIterations(ls: number): number;
  lsFree(ls: number): void;
  symNew(n: number, entries: number): number;
  symDiag(s: number): number;
  symStart(s: number): number;
  symColumn(s: number): number;
  symValue(s: number): number;
  symActive(s: number): number;
  symPosition(s: number): number;
  symFactor(s: number): number;
  symFill(s: number): number;
  symSolve2(s: number, b: number, x: number, b2: number, x2: number): number;
  symFree(s: number): void;
  yarnsNew(n: number, rounds: number, h: number, ribs: number): number;
  yarnsPart(p: number, which: number): number;
  yarnsFree(p: number): void;
  yarnsPaint(p: number, m: number, cells: number, two: number): void;
  yarnStats(raw: number, kept: number, n: number, round: number, rounds: number, out: number): void;
  coloursNew(n: number): number;
  coloursPart(p: number, which: number): number;
  coloursFree(p: number): void;
  coloursPaint(p: number, palette: number): void;
  meshBuild(n: number, p: number, across: number, up: number, next: number, below: number, purl: number, roundHeight: number, cmPerUnit: number, matrices: number, back: number): number;
}

/** What a knit and its map fix, for its yarns each frame: see kernel/src/paint.rs. */
export interface Dyeable {
  dir: Float32Array;
  rib: Int32Array;
  round: Int32Array;
  rounds: number;
  below: Int32Array;
  holes: { dir: Float32Array; group: Int32Array; alone: Uint8Array };
}

/** A sparse matrix by rows, for least squares: row i's entries from start[i] to start[i + 1], or to the end. */
export interface Rows {
  start: ArrayLike<number>;
  column: ArrayLike<number>;
  value: ArrayLike<number>;
  rhs: ArrayLike<number>;
}

export type Kernel = ReturnType<typeof kernelOf>;

/** Thrown where a symmetric system is not positive definite over its active unknowns, as factored: it has no solve. */
export class NotPositiveDefinite extends Error {
  constructor() {
    super("the system is not positive definite");
    this.name = "NotPositiveDefinite";
  }
}

export const kernelOf = (instance: WebAssembly.Instance) => {
  const k = instance.exports as unknown as Exports;
  // Room reused from call to call for what one reads and writes, grown as needed.
  let room = 0;
  let roomSize = 0;
  /** Each part's place, 16-aligned, in room enough for them all. Laid out afresh by every call: nothing is kept in it. */
  const layout = (...sizes: number[]) => {
    let total = 0;
    const offsets = sizes.map((size) => {
      const at = total;
      total += (size + 15) & ~15;
      return at;
    });
    if (total > roomSize) {
      if (room) k.free(room, roomSize);
      roomSize = Math.max(total, roomSize * 2, 1 << 16);
      room = k.alloc(roomSize);
    }
    return offsets.map((at) => room + at);
  };
  const bytes = () => k.memory.buffer;

  // The globes dyed against, each copied into the kernel's memory once: a globe is never changed once made (see
  // src/earth/globe.ts), and dye runs every frame of a drag. The last few kept, the oldest given back first.
  const globes = new Map<Uint8Array, number>();
  const globeAt = (cells: Uint8Array) => {
    let at = globes.get(cells);
    // Kept as the last used: the one given back is the one used longest ago.
    if (at !== undefined) {
      globes.delete(cells);
      globes.set(cells, at);
    } else {
      if (globes.size >= 4) {
        const [old, oldAt] = globes.entries().next().value!;
        k.free(oldAt, old.length);
        globes.delete(old);
      }
      at = k.alloc(cells.length);
      new Uint8Array(bytes(), at, cells.length).set(cells);
      globes.set(cells, at);
    }
    return at;
  };

  /**
   * Each of n points' yarns, the Earth turned by m: the point of the Earth under each direction (three numbers a
   * point) looked up in the globe, which must not be changed once given.
   */
  const dye = (dir: Float32Array, n: number, m: ArrayLike<number>, cells: Uint8Array, out: Uint8Array) => {
    const pCells = globeAt(cells);
    const [pDir, pM, pOut] = layout(12 * n, 72, n);
    new Float32Array(bytes(), pDir, 3 * n).set(dir.subarray(0, 3 * n));
    new Float64Array(bytes(), pM, 9).set(m);
    k.dye(pDir, n, pM, pCells, pOut);
    out.set(new Uint8Array(bytes(), pOut, n));
    return out;
  };

  /** Each rib in one yarn: see kernel/src/ribs.rs. */
  const oneYarnARib = (yarns: Uint8Array, groups: Int32Array, out: Uint8Array, holes?: { yarns: Uint8Array; groups: Int32Array; alone?: Uint8Array }) => {
    const n = yarns.length;
    const h = holes?.yarns.length ?? 0;
    const a = holes?.alone?.length ?? 0;
    const [pYarns, pGroups, pOut, pHy, pHg, pAlone] = layout(n, 4 * n, n, h, 4 * h, a);
    new Uint8Array(bytes(), pYarns, n).set(yarns);
    new Int32Array(bytes(), pGroups, n).set(groups.subarray(0, n));
    if (holes) {
      new Uint8Array(bytes(), pHy, h).set(holes.yarns);
      new Int32Array(bytes(), pHg, h).set(holes.groups.subarray(0, h));
      if (holes.alone) new Uint8Array(bytes(), pAlone, a).set(holes.alone);
    }
    k.oneYarnARib(pYarns, pGroups, n, pOut, holes ? 1 : 0, pHy, pHg, h, pAlone, a);
    out.set(new Uint8Array(bytes(), pOut, n));
    return out;
  };

  /** Kept to two yarns a round, a sheet of ice at a time: see kernel/src/two.rs. */
  const twoARound = (round: Int32Array, rounds: number, yarns: Uint8Array, links: { below: Int32Array; rib: Int32Array }, out: Uint8Array) => {
    const n = yarns.length;
    const [pYarns, pRound, pBelow, pRib, pOut] = layout(n, 4 * n, 4 * n, 4 * n, n);
    new Uint8Array(bytes(), pYarns, n).set(yarns);
    new Int32Array(bytes(), pRound, n).set(round.subarray(0, n));
    new Int32Array(bytes(), pBelow, n).set(links.below.subarray(0, n));
    new Int32Array(bytes(), pRib, n).set(links.rib.subarray(0, n));
    k.twoARound(pYarns, n, pRound, rounds, pBelow, pRib, pOut);
    out.set(new Uint8Array(bytes(), pOut, n));
    return out;
  };

  /**
   * min |A x - rhs| by conjugate gradients on the normal equations,
   * preconditioned by SSOR (kernel/src/solve.rs), from x as given, until
   * the gradient, squared, is `tolerance` of where it started or `most`
   * steps are taken. The gradient is measured every `every` steps, and
   * `onStep` told it each time; for 0, it is measured every step and
   * `onStep` never told. x is left where it ends; the steps taken are
   * returned.
   */
  const leastSquares = (rows: Rows, x: Float64Array, tolerance: number, most: number, every: number, onStep?: (gamma: number, gamma0: number) => void) => {
    const m = rows.rhs.length;
    const n = x.length;
    const entries = rows.column.length;
    const ls = k.lsNew(m, n, entries);
    try {
      const start = new Uint32Array(bytes(), k.lsStart(ls), m + 1);
      start.set(rows.start);
      start[m] = entries;
      new Uint32Array(bytes(), k.lsColumn(ls), entries).set(rows.column);
      new Float64Array(bytes(), k.lsValue(ls), entries).set(rows.value);
      new Float64Array(bytes(), k.lsRhs(ls), m).set(rows.rhs);
      new Float64Array(bytes(), k.lsX(ls), n).set(x);
      k.lsBegin(ls);
      while (!k.lsRun(ls, tolerance, most, every)) onStep?.(k.lsGamma(ls), k.lsGamma0(ls));
      x.set(new Float64Array(bytes(), k.lsX(ls), n));
      return k.lsIterations(ls);
    } finally {
      k.lsFree(ls);
    }
  };

  /**
   * A symmetric system - its diagonal, and the rest by rows - positive definite over the unknowns marked active:
   * factored once, its unknowns ordered by where they are (three numbers each), to solve exactly against one pair of
   * right-hand sides after another. Of the rows among the active unknowns, the factor reads only each one's entries
   * on the unknowns eliminated before it, so they must be symmetric: each entry as its mirror is. Throws
   * NotPositiveDefinite if it is not positive definite. Free it when done.
   */
  const symmetric = (diag: Float64Array, rowStart: Int32Array, column: Int32Array, value: Float64Array, active: Uint8Array, position: Float32Array) => {
    const n = diag.length;
    const entries = column.length;
    const s = k.symNew(n, entries);
    // Given back here if it is not factored - refused, or stopped short by rows laid out wrong, say: the caller never has it.
    try {
      new Float64Array(bytes(), k.symDiag(s), n).set(diag);
      new Uint32Array(bytes(), k.symStart(s), n + 1).set(rowStart.subarray(0, n + 1));
      new Uint32Array(bytes(), k.symColumn(s), entries).set(column);
      new Float64Array(bytes(), k.symValue(s), entries).set(value);
      new Uint8Array(bytes(), k.symActive(s), n).set(active);
      new Float32Array(bytes(), k.symPosition(s), 3 * n).set(position.subarray(0, 3 * n));
      if (!k.symFactor(s)) throw new NotPositiveDefinite();
    } catch (e) {
      k.symFree(s);
      throw e;
    }
    return {
      /** x against b and x2 against b2, exactly: their active unknowns. The rest stay where they are, and are read there. */
      solveBoth: (b: Float64Array, x: Float64Array, b2: Float64Array, x2: Float64Array) => {
        const [pb, px, pb2, px2] = layout(8 * n, 8 * n, 8 * n, 8 * n);
        new Float64Array(bytes(), pb, n).set(b);
        new Float64Array(bytes(), px, n).set(x);
        new Float64Array(bytes(), pb2, n).set(b2);
        new Float64Array(bytes(), px2, n).set(x2);
        if (!k.symSolve2(s, pb, px, pb2, px2)) throw new Error("the system is not factored");
        x.set(new Float64Array(bytes(), px, n));
        x2.set(new Float64Array(bytes(), px2, n));
      },
      /** How many entries the factor has below its diagonal: what ordering the unknowns saved. */
      fill: () => k.symFill(s),
      free: () => k.symFree(s),
    };
  };

  /** The counts the page shows for a frame's yarns: see kernel/src/paint.rs's yarnStats. */
  const counts = (at: number) => {
    const [rounds, manyYarnRounds, changed, ...each] = new Uint32Array(bytes(), at, 7);
    return { rounds, manyYarnRounds, changed, counts: each };
  };

  /** The counts for yarns before and after keeping to two a round, in `rounds` rounds. */
  const yarnStats = (round: Int32Array, rounds: number, raw: Uint8Array, kept: Uint8Array) => {
    const n = raw.length;
    const [pRaw, pKept, pRound, pOut] = layout(n, n, 4 * n, 28);
    new Uint8Array(bytes(), pRaw, n).set(raw);
    new Uint8Array(bytes(), pKept, n).set(kept.subarray(0, n));
    new Int32Array(bytes(), pRound, n).set(round.subarray(0, n));
    k.yarnStats(pRaw, pKept, n, pRound, rounds, pOut);
    return counts(pOut);
  };

  /**
   * A knit and its map's yarns, each frame of a drag (kernel/src/paint.rs): what they fix copied into the kernel's
   * memory once, so that a frame hands over only the Earth's turn. Free it when the knit or its map changes.
   */
  const yarnPainter = (f: Dyeable) => {
    const n = f.rib.length;
    const h = f.holes.group.length;
    const p = k.yarnsNew(n, f.rounds, h, f.holes.alone.length);
    const at = (which: number) => k.yarnsPart(p, which);
    new Float32Array(bytes(), at(0), 3 * n).set(f.dir.subarray(0, 3 * n));
    new Int32Array(bytes(), at(1), n).set(f.rib);
    new Int32Array(bytes(), at(2), n).set(f.round.subarray(0, n));
    new Int32Array(bytes(), at(3), n).set(f.below.subarray(0, n));
    new Float32Array(bytes(), at(4), 3 * h).set(f.holes.dir.subarray(0, 3 * h));
    new Int32Array(bytes(), at(5), h).set(f.holes.group);
    new Uint8Array(bytes(), at(6), f.holes.alone.length).set(f.holes.alone);
    return {
      /** How many stitches. */
      n,
      /**
       * The yarns for the Earth turned by m, each rib in one, into raw, and kept to two a round if asked, into kept
       * (which may be raw); and the counts.
       */
      paint: (m: ArrayLike<number>, cells: Uint8Array, two: boolean, raw: Uint8Array, kept: Uint8Array) => {
        const pCells = globeAt(cells);
        const [pM] = layout(72);
        new Float64Array(bytes(), pM, 9).set(m);
        k.yarnsPaint(p, pM, pCells, two ? 1 : 0);
        raw.set(new Uint8Array(bytes(), at(7), n));
        kept.set(new Uint8Array(bytes(), at(8), n));
        return counts(at(9));
      },
      free: () => k.yarnsFree(p),
    };
  };

  /** A mesh's colours (kernel/src/paint.rs): each stitch's, shaded where it is a purl. Free it with the mesh. */
  const colourPainter = (purl: Uint8Array) => {
    const n = purl.length;
    const p = k.coloursNew(n);
    const at = (which: number) => k.coloursPart(p, which);
    new Uint8Array(bytes(), at(0), n).set(purl);
    return {
      /**
       * From each stitch's yarn and the yarns' linear red, green and blue, four yarns' twelve numbers; or, with no
       * yarns, from a linear colour a stitch, three numbers each.
       */
      colour: (from: { yarns: Uint8Array; palette: ArrayLike<number> } | { rgb: Float32Array }, colours: Float32Array) => {
        let pPal = 0;
        if ("yarns" in from) {
          [pPal] = layout(96);
          new Float64Array(bytes(), pPal, 12).set(from.palette);
          new Uint8Array(bytes(), at(1), n).set(from.yarns.subarray(0, n));
        } else new Float32Array(bytes(), at(2), 3 * n).set(from.rgb.subarray(0, 3 * n));
        k.coloursPaint(p, pPal);
        colours.set(new Float32Array(bytes(), at(2), 3 * n));
      },
      free: () => k.coloursFree(p),
    };
  };

  /**
   * Room for a one-off call's parts, given back after it: for one large enough that keeping it as `layout`'s room
   * would hold memory the kernel's other parts could use.
   */
  const scratch = <T>(sizes: number[], f: (at: number[]) => T): T => {
    const at = sizes.map((size) => k.alloc(size));
    try {
      return f(at);
    } finally {
      at.forEach((p, i) => k.free(p, sizes[i]));
    }
  };

  /**
   * The knitting's mesh (kernel/src/mesh.rs): each stitch's matrix, by columns, and its quad of the backing - its four
   * corners and its two triangles' normals, eighteen numbers, or none for a stitch with no quad.
   */
  const mesh = (n: number, f: { at: Float32Array; across: Float32Array; up: Float32Array; next: Int32Array; below: Int32Array; purl: Uint8Array; roundHeight: number; cmPerUnit: number }) =>
    scratch([12 * n, 12 * n, 12 * n, 4 * n, 4 * n, n, 64 * n, 72 * n], ([pP, pA, pU, pN, pB, pPurl, pM, pBack]) => {
      new Float32Array(bytes(), pP, 3 * n).set(f.at.subarray(0, 3 * n));
      new Float32Array(bytes(), pA, 3 * n).set(f.across.subarray(0, 3 * n));
      new Float32Array(bytes(), pU, 3 * n).set(f.up.subarray(0, 3 * n));
      new Int32Array(bytes(), pN, n).set(f.next.subarray(0, n));
      new Int32Array(bytes(), pB, n).set(f.below.subarray(0, n));
      new Uint8Array(bytes(), pPurl, n).set(f.purl.subarray(0, n));
      const quads = k.meshBuild(n, pP, pA, pU, pN, pB, pPurl, f.roundHeight, f.cmPerUnit, pM, pBack);
      return {
        matrices: new Float32Array(bytes(), pM, 16 * n).slice(),
        back: new Float32Array(bytes(), pBack, 18 * n).slice(),
        quads,
      };
    });

  return { exports: k, dye, oneYarnARib, twoARound, leastSquares, symmetric, yarnStats, yarnPainter, colourPainter, mesh };
};
