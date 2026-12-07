/*
 * The site's kernel: its slow loops, written once in Rust (kernel/src) and
 * compiled to WebAssembly - each stitch's yarn for an Earth, and the fitted
 * maps' solvers. Here, what each reads is laid out in the kernel's memory and
 * what it writes read back. Made from an instance of the module: the page's
 * from the bytes built into it (site.ts); the link maker's from the module
 * Cloudflare compiled as it deployed it.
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
  symSolve(s: number, b: number, x: number, steps: number): void;
  symFree(s: number): void;
}

/** A sparse matrix by rows, for least squares: row i's entries from start[i] to start[i + 1], or to the end. */
export interface Rows {
  start: ArrayLike<number>;
  column: ArrayLike<number>;
  value: ArrayLike<number>;
  rhs: ArrayLike<number>;
}

export type Kernel = ReturnType<typeof kernelOf>;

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
    if (at === undefined) {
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
   * min |A x - rhs| by conjugate gradients on the normal equations, from x
   * as given, until the gradient, squared, is `tolerance` of where it
   * started or `most` steps are taken; `onStep` told how far it has got
   * after each step whose count before it is a multiple of `every`. x is
   * left where it ends; the steps taken are returned.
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
   * A symmetric system - its diagonal, and the rest by rows - over the
   * unknowns marked active, to solve against one right-hand side after
   * another by conjugate gradients preconditioned by the diagonal. Free it
   * when done.
   */
  const symmetric = (diag: Float64Array, rowStart: Int32Array, column: Int32Array, value: Float64Array, active: Uint8Array) => {
    const n = diag.length;
    const entries = column.length;
    const s = k.symNew(n, entries);
    new Float64Array(bytes(), k.symDiag(s), n).set(diag);
    new Uint32Array(bytes(), k.symStart(s), n + 1).set(rowStart.subarray(0, n + 1));
    new Uint32Array(bytes(), k.symColumn(s), entries).set(column);
    new Float64Array(bytes(), k.symValue(s), entries).set(value);
    new Uint8Array(bytes(), k.symActive(s), n).set(active);
    return {
      /** x, from where it is, solved against b in at most `steps` steps. */
      solve: (b: Float64Array, x: Float64Array, steps: number) => {
        const [pb, px] = layout(8 * n, 8 * n);
        new Float64Array(bytes(), pb, n).set(b);
        new Float64Array(bytes(), px, n).set(x);
        k.symSolve(s, pb, px, steps);
        x.set(new Float64Array(bytes(), px, n));
      },
      free: () => k.symFree(s),
    };
  };

  return { exports: k, dye, oneYarnARib, twoARound, leastSquares, symmetric };
};
