import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { kernelOf, NotPositiveDefinite, type Exports, type Rows } from "./kernel";

/*
 * The fitted maps' solvers (kernel/src/solve.rs), on systems made up for
 * them - empty rows, a column twice in a row, a column no row reads, an odd
 * number of rows and of columns. The even map's against the same system
 * solved densely, by Gaussian elimination: it is solved exactly, so to
 * within rounding. The conformal map's against the method it replaced, kept
 * here: conjugate gradients on A itself, which, taken as far as they go,
 * find the least-squares fit - which the kernel ends at to within its
 * tolerance, by other sums, so other last bits, in fewer steps than they
 * take to the same tolerance.
 */

const bytes = readFileSync(new URL("./kernel.wasm", import.meta.url));
const instance = () => new WebAssembly.Instance(new WebAssembly.Module(bytes), {});
const kernel = kernelOf(instance());

let seed = 11;
const rand = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
const value = () => (rand() < 0.1 ? 0 : rand() * 2 - 1);

const startsOf = (rows: Rows) => [...Array.from(rows.start), rows.column.length];

/** min |A x - rhs| by conjugate gradients on A itself (CGLS), as the kernel solved it before: the steps it took, x left where it ends. */
const leastSquaresAsItWas = (rows: Rows, x: Float64Array, tolerance: number, most: number) => {
  const m = rows.rhs.length, n = x.length;
  const start = startsOf(rows);
  const multiply = (v: Float64Array, out: Float64Array) => {
    for (let i = 0; i < m; i++) {
      let s = 0;
      for (let k = start[i]; k < start[i + 1]; k++) s += rows.value[k] * v[rows.column[k]];
      out[i] = s;
    }
  };
  const multiplyTransposed = (y: Float64Array, out: Float64Array) => {
    out.fill(0);
    for (let i = 0; i < m; i++) for (let k = start[i]; k < start[i + 1]; k++) out[rows.column[k]] += rows.value[k] * y[i];
  };
  const r = new Float64Array(m), q = new Float64Array(m), s = new Float64Array(n), dir = new Float64Array(n);
  multiply(x, r);
  for (let i = 0; i < m; i++) r[i] = rows.rhs[i] - r[i];
  multiplyTransposed(r, s);
  dir.set(s);
  let gamma = 0;
  for (const v of s) gamma += v * v;
  const gamma0 = gamma;
  let iterations = 0;
  while (iterations < most && gamma > tolerance * gamma0) {
    multiply(dir, q);
    let qq = 0;
    for (const v of q) qq += v * v;
    const alpha = gamma / qq;
    for (let i = 0; i < n; i++) x[i] += alpha * dir[i];
    for (let i = 0; i < m; i++) r[i] -= alpha * q[i];
    multiplyTransposed(r, s);
    let next = 0;
    for (const v of s) next += v * v;
    const beta = next / gamma;
    gamma = next;
    for (let i = 0; i < n; i++) dir[i] = s[i] + beta * dir[i];
    iterations++;
  }
  return iterations;
};

/** rhs - A x, and its square. */
const residualOf = (rows: Rows, x: Float64Array) => {
  const start = startsOf(rows);
  const r = Float64Array.from(rows.rhs);
  for (let i = 0; i < r.length; i++) for (let k = start[i]; k < start[i + 1]; k++) r[i] -= rows.value[k] * x[rows.column[k]];
  return { r, squared: r.reduce((sum, v) => sum + v * v, 0) };
};

/** The gradient, squared: |A^T (rhs - A x)|^2, which least squares brings to 0. */
const gradientOf = (rows: Rows, x: Float64Array) => {
  const start = startsOf(rows);
  const { r } = residualOf(rows, x);
  const g = new Float64Array(x.length);
  for (let i = 0; i < r.length; i++) for (let k = start[i]; k < start[i + 1]; k++) g[rows.column[k]] += rows.value[k] * r[i];
  return g.reduce((sum, v) => sum + v * v, 0);
};

/**
 * A symmetric system's active unknowns solved densely, by Gaussian elimination with partial pivoting: the rest held
 * where x has them, their terms carried to the right-hand side. x as it would be left.
 */
const solvedDensely = (diag: Float64Array, rowStart: Int32Array, column: Int32Array, value: Float64Array, active: Uint8Array, b: Float64Array, x: Float64Array) => {
  const at = Array.from(active.keys()).filter((u) => active[u]);
  const index = new Map(at.map((u, k) => [u, k]));
  const m = at.length;
  const A = Array.from({ length: m }, () => new Float64Array(m + 1));
  at.forEach((u, k) => {
    A[k][k] += diag[u];
    A[k][m] = b[u];
    for (let e = rowStart[u]; e < rowStart[u + 1]; e++) {
      const j = index.get(column[e]);
      if (j === undefined) A[k][m] -= value[e] * x[column[e]];
      else A[k][j] += value[e];
    }
  });
  for (let c = 0; c < m; c++) {
    let p = c;
    for (let r = c + 1; r < m; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = c + 1; r < m; r++) {
      const f = A[r][c] / A[c][c];
      for (let j = c; j <= m; j++) A[r][j] -= f * A[c][j];
    }
  }
  const out = x.slice();
  for (let c = m - 1; c >= 0; c--) {
    let sum = A[c][m];
    for (let j = c + 1; j < m; j++) sum -= A[c][j] * out[at[j]];
    out[at[c]] = sum / A[c][c];
  }
  return out;
};

/** m rows over n columns, each of up to seven entries - some none, some a column twice. */
const madeUpRows = (m: number, n: number): Rows => {
  const rows = { start: [] as number[], column: [] as number[], value: [] as number[], rhs: [] as number[] };
  for (let i = 0; i < m; i++) {
    rows.start.push(rows.column.length);
    const length = Math.floor(rand() * 8);
    for (let k = 0; k < length; k++) {
      rows.column.push(k > 0 && rand() < 0.1 ? rows.column[rows.column.length - 1] : Math.floor(rand() * n));
      rows.value.push(value());
    }
    rows.rhs.push(value());
  }
  return rows;
};

/** As madeUpRows, `per` columns a row and none twice; and column n - 1 all but column 0 - `delta` from it - so A is near singular. */
const nearlySingular = (m: number, n: number, per: number, delta: number): Rows => {
  const rows = { start: [] as number[], column: [] as number[], value: [] as number[], rhs: [] as number[] };
  for (let i = 0; i < m; i++) {
    rows.start.push(rows.column.length);
    const columns = new Set<number>();
    while (columns.size < per) columns.add(Math.floor(rand() * (n - 1)));
    for (const c of [...columns].sort((a, b) => a - b)) {
      const v = rand() * 2 - 1;
      rows.column.push(c);
      rows.value.push(v);
      if (c === 0) {
        rows.column.push(n - 1);
        rows.value.push(v + delta * (rand() * 2 - 1));
      }
    }
    rows.rhs.push(rand() * 2 - 1);
  }
  return rows;
};

/** The system laid out, from x, in a kernel of its own, and begun: its exports, and the solve. */
const begun = (rows: Rows, x: Float64Array) => {
  const k = instance().exports as unknown as Exports;
  const m = rows.rhs.length, n = x.length, entries = rows.column.length;
  const ls = k.lsNew(m, n, entries);
  new Uint32Array(k.memory.buffer, k.lsStart(ls), m + 1).set(startsOf(rows));
  new Uint32Array(k.memory.buffer, k.lsColumn(ls), entries).set(rows.column);
  new Float64Array(k.memory.buffer, k.lsValue(ls), entries).set(rows.value);
  new Float64Array(k.memory.buffer, k.lsRhs(ls), m).set(rows.rhs);
  new Float64Array(k.memory.buffer, k.lsX(ls), n).set(x);
  k.lsBegin(ls);
  return { k, ls, ended: () => new Float64Array(k.memory.buffer, k.lsX(ls), n).slice() };
};

/**
 * A symmetric system of n unknowns, its diagonal larger than the rest of its row, some unknowns not active; and
 * `apart` more after them, active, joined to none, each 2 on the diagonal - which a solve finds in one step, exactly.
 */
const madeUpSymmetric = (n: number, apart = 0) => {
  const off = new Map<number, number>();
  for (let e = 0; e < n * 3; e++) {
    const i = Math.floor(rand() * n), j = Math.floor(rand() * n);
    if (i === j) continue;
    const w = -rand();
    off.set(i * n + j, w);
    off.set(j * n + i, w);
  }
  const entries = [...off.entries()].sort((a, b) => a[0] - b[0]);
  const rowStart = new Int32Array(n + apart + 1);
  for (const [k] of entries) rowStart[Math.floor(k / n) + 1]++;
  for (let i = 0; i < n + apart; i++) rowStart[i + 1] += rowStart[i];
  const diag = new Float64Array(n + apart).fill(2);
  for (let i = 0; i < n; i++) diag[i] = 0.5 + rand();
  for (const [k, w] of entries) diag[Math.floor(k / n)] -= w;
  const active = Uint8Array.from({ length: n + apart }, (_, i) => (i >= n || rand() < 0.8 ? 1 : 0));
  return { diag, rowStart, column: Int32Array.from(entries, ([k]) => k % n), value: Float64Array.from(entries, ([, w]) => w), active };
};

const bytesOf = (a: Float64Array) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

describe("the conformal map's solver", () => {
  for (const [m, n] of [
    [301, 97],
    [300, 96],
    [41, 41],
  ])
    it(`ends at the least-squares fit, to within its tolerance, in fewer steps than conjugate gradients on A: ${m} rows, ${n} columns`, () => {
      // Column 5 read by no row: it stays where it starts.
      const rows = madeUpRows(m, n - 1);
      rows.column = Array.from(rows.column, (c) => (c < 5 ? c : c + 1));
      const start = Float64Array.from({ length: n }, value);
      const [x, was] = [start.slice(), start.slice()];
      const told: [number, number][] = [];
      const taken = kernel.leastSquares(rows, x, 1e-12, 1000, 7, (g, g0) => told.push([g, g0]));
      const takenWas = leastSquaresAsItWas(rows, was, 1e-12, 20000);
      // The fit itself: conjugate gradients on A, as far as they go.
      const best = start.slice();
      leastSquaresAsItWas(rows, best, 1e-28, 1000);
      expect(best.every(Number.isFinite)).toBe(true);
      const gamma0 = gradientOf(rows, start);

      // Told every seven steps, stopping at the first it is told the gradient is in the tolerance - not for want of steps.
      expect(taken).toBeLessThan(1000);
      expect(taken % 7).toBe(0);
      expect(told).toHaveLength(taken / 7);
      for (const [, g0] of told) expect(Math.abs(g0 - gamma0)).toBeLessThan(1e-9 * gamma0);
      for (const [g, g0] of told.slice(0, -1)) expect(g).toBeGreaterThan(1e-12 * g0);
      const [last, last0] = told[told.length - 1];
      expect(last).toBeLessThanOrEqual(1e-12 * last0);

      // As it says, by the gradient worked out afresh; the fit, as near as the tolerance puts it; in fewer steps.
      expect(gradientOf(rows, x)).toBeLessThan(1e-11 * gamma0);
      const fit = residualOf(rows, x).squared, least = residualOf(rows, best).squared;
      expect(fit - least).toBeLessThan(1e-11 * least);
      expect(x[5]).toBe(start[5]);
      expect(taken).toBeLessThan(takenWas);
    });

  it("says where the gradient is once it has finished, however it finished", () => {
    const rows = madeUpRows(120, 40);
    const { k, ls, ended } = begun(rows, Float64Array.from({ length: 40 }, value));
    // Out of steps at 12, between two it was to be measured at: measured where it ended all the same.
    while (!k.lsRun(ls, 1e-12, 12, 5));
    expect(k.lsIterations(ls)).toBe(12);
    const gamma = gradientOf(rows, ended());
    expect(Math.abs(k.lsGamma(ls) - gamma)).toBeLessThan(1e-9 * gamma);
    expect(k.lsGamma(ls)).toBeGreaterThan(1e-12 * k.lsGamma0(ls));
    k.lsFree(ls);
  });

  it("measures the gradient where it ends from x itself, not from the residual it carries, which drifts", () => {
    // Near singular, and asked for more than it can reach: the residual carried from step to step goes on falling
    // long after x's own gradient has stopped, and stops the solve. It ends there, but says where x itself is.
    seed = 1164;
    const rows = nearlySingular(120, 40, 4, 1e-7);
    const start = Float64Array.from({ length: 40 }, () => rand() * 2 - 1);
    const { k, ls, ended } = begun(rows, start);
    while (!k.lsRun(ls, 1e-20, 5000, 10));
    expect(k.lsIterations(ls)).toBeLessThan(5000);
    const gamma = gradientOf(rows, ended()), gamma0 = gradientOf(rows, start);
    expect(gamma).toBeGreaterThan(5 * 1e-20 * gamma0);
    expect(k.lsGamma(ls)).toBeGreaterThan(gamma / 2);
    expect(k.lsGamma(ls)).toBeLessThan(gamma * 2);
    k.lsFree(ls);
  });

  it("for every 0, measures the gradient every step, and hands back only once it has finished", () => {
    const rows = madeUpRows(200, 60);
    const start = Float64Array.from({ length: 60 }, value);
    const [x, each] = [start.slice(), start.slice()];
    let told = 0, toldEach = 0;
    const taken = kernel.leastSquares(rows, x, 1e-12, 1000, 0, () => told++);
    const takenEach = kernel.leastSquares(rows, each, 1e-12, 1000, 1, () => toldEach++);
    // The same steps, to the same one, as measuring every step and saying so each time.
    expect(told).toBe(0);
    expect(toldEach).toBe(takenEach);
    expect(taken).toBe(takenEach);
    expect(bytesOf(x)).toEqual(bytesOf(each));
  });

  it("carries on from where it finished, asked for more steps or a finer tolerance", () => {
    const rows = madeUpRows(200, 60);
    const start = Float64Array.from({ length: 60 }, value);
    const straight = start.slice();
    const taken = kernel.leastSquares(rows, straight, 1e-12, 1000, 5);
    const { k, ls, ended } = begun(rows, start);
    const run = (tolerance: number, most: number) => {
      while (!k.lsRun(ls, tolerance, most, 5));
      return k.lsIterations(ls);
    };
    // Out of steps, then near enough for a looser tolerance, then the finer one: where a solve straight to it ends.
    expect(run(1e-12, 12)).toBe(12);
    const looser = run(1e-6, 1000);
    expect(looser).toBeGreaterThan(12);
    expect(looser).toBeLessThan(taken);
    expect(run(1e-12, 1000)).toBe(taken);
    expect(bytesOf(ended())).toEqual(bytesOf(straight));
    // Finished, and asked for no more: as it was.
    expect(k.lsRun(ls, 1e-12, 1000, 5)).toBe(1);
    expect(k.lsIterations(ls)).toBe(taken);
    expect(bytesOf(ended())).toEqual(bytesOf(straight));
    k.lsFree(ls);
  });
});

/** A square grid of unknowns, each joined to those next to it, and a little on the diagonal: by rows, and where each is. */
const grid = (side: number) => {
  const n = side * side;
  const rowStart = new Int32Array(n + 1), column: number[] = [], position = new Float32Array(3 * n);
  for (let u = 0; u < n; u++) {
    const [i, j] = [Math.floor(u / side), u % side];
    for (const [di, dj] of [[-1, 0], [0, -1], [0, 1], [1, 0]]) if (i + di >= 0 && i + di < side && j + dj >= 0 && j + dj < side) column.push(u + di * side + dj);
    rowStart[u + 1] = column.length;
    position.set([i, j, 0], 3 * u);
  }
  const diag = Float64Array.from({ length: n }, (_, u) => rowStart[u + 1] - rowStart[u] + 0.01);
  return { diag, rowStart, column: Int32Array.from(column), value: new Float64Array(column.length).fill(-1), active: new Uint8Array(n).fill(1), position };
};

/** Two right-hand sides, and two places to start from - which only the unknowns not active keep. */
const sides = (n: number) => Array.from({ length: 4 }, () => Float64Array.from({ length: n }, value));

/** A kernel of its own, and the systems it has given back. */
const counted = () => {
  const exports = instance().exports as unknown as Exports;
  const freed: number[] = [];
  const symFree = (s: number) => {
    freed.push(s);
    exports.symFree(s);
  };
  return { k: kernelOf({ exports: { ...exports, symFree } } as unknown as WebAssembly.Instance), freed };
};

describe("the even map's solver", () => {
  it("solves a symmetric system exactly, one pair of right-hand sides after another, the unknowns not active where they are", () => {
    const n = 151, apart = 9, all = n + apart;
    const { diag, rowStart, column, value: values, active } = madeUpSymmetric(n, apart);
    // Rows that read unknowns not active, which they read where they are.
    expect(Array.from(active.keys()).some((u) => active[u] && column.subarray(rowStart[u], rowStart[u + 1]).some((c) => !active[c]))).toBe(true);
    const system = kernel.symmetric(diag, rowStart, column, values, active, Float32Array.from({ length: 3 * all }, rand));
    try {
      for (let solve = 0; solve < 3; solve++) {
        const [b, b2, x, x2] = sides(all);
        const [want, want2] = [solvedDensely(diag, rowStart, column, values, active, b, x), solvedDensely(diag, rowStart, column, values, active, b2, x2)];
        system.solveBoth(b, x, b2, x2);
        for (const [got, wanted] of [
          [x, want],
          [x2, want2],
        ])
          for (let u = 0; u < all; u++) {
            if (active[u]) expect(Math.abs(got[u] - wanted[u])).toBeLessThan(1e-12);
            else expect(got[u]).toBe(wanted[u]);
          }
      }
    } finally {
      system.free();
    }
  });

  it("solves each of two right-hand sides side by side as it would the other, to the last bit", () => {
    const n = 151;
    const { diag, rowStart, column, value: values, active } = madeUpSymmetric(n);
    const system = kernel.symmetric(diag, rowStart, column, values, active, Float32Array.from({ length: 3 * n }, rand));
    try {
      const [b, b2, x, x2] = sides(n);
      const [y, y2] = [x2.slice(), x.slice()];
      system.solveBoth(b, x, b2, x2);
      system.solveBoth(b2, y, b, y2);
      expect(bytesOf(x)).toEqual(bytesOf(y2));
      expect(bytesOf(x2)).toEqual(bytesOf(y));
    } finally {
      system.free();
    }
  });

  it("solves exactly wherever the unknowns are: all in one place, or nowhere", () => {
    const n = 151;
    const { diag, rowStart, column, value: values, active } = madeUpSymmetric(n);
    for (const position of [new Float32Array(3 * n), new Float32Array(3 * n).fill(NaN)]) {
      const system = kernel.symmetric(diag, rowStart, column, values, active, position);
      try {
        const [b, b2, x, x2] = sides(n);
        const want = solvedDensely(diag, rowStart, column, values, active, b, x);
        system.solveBoth(b, x, b2, x2);
        for (let u = 0; u < n; u++) expect(Math.abs(x[u] - want[u])).toBeLessThan(1e-12);
      } finally {
        system.free();
      }
    }
  });

  it("orders the unknowns by where they are, which keeps the factor small: a grid's, a fraction of what its rows' own order makes", () => {
    const side = 60, n = side * side;
    const { diag, rowStart, column, value: values, active, position } = grid(side);
    // Taken in the order of its rows, a grid fills in each row's band, side unknowns wide: 214,170 entries. Cut only
    // between its rows, as it would be were the unknowns all in one place, it fills in a third more.
    const banded = n * side - (side * (side + 1)) / 2;
    const system = kernel.symmetric(diag, rowStart, column, values, active, position);
    try {
      expect(system.fill()).toBeLessThan(banded / 2);
      // Solved exactly: what is left of b once A x is taken from it is rounding.
      const [b, b2, x, x2] = sides(n);
      system.solveBoth(b, x, b2, x2);
      for (let u = 0; u < n; u++) {
        let left = b[u] - diag[u] * x[u];
        for (let e = rowStart[u]; e < rowStart[u + 1]; e++) left -= values[e] * x[column[e]];
        expect(Math.abs(left)).toBeLessThan(1e-11);
      }
    } finally {
      system.free();
    }
  });

  it("refuses a system not positive definite, gives it back, and goes on to the next", () => {
    const { k, freed } = counted();
    const twos = () => k.symmetric(Float64Array.of(1, 1), Int32Array.of(0, 1, 2), Int32Array.of(1, 0), Float64Array.of(2, 2), Uint8Array.of(1, 1), new Float32Array(6));
    expect(twos).toThrow(NotPositiveDefinite);
    // An active unknown with nothing on its diagonal, and nothing else: none either.
    expect(() => k.symmetric(Float64Array.of(1, 0), Int32Array.of(0, 0, 0), new Int32Array(0), new Float64Array(0), Uint8Array.of(1, 1), new Float32Array(6))).toThrow(NotPositiveDefinite);
    expect(freed).toHaveLength(2);
    const system = k.symmetric(Float64Array.of(2, 2), Int32Array.of(0, 1, 2), Int32Array.of(1, 0), Float64Array.of(1, 1), Uint8Array.of(1, 1), new Float32Array(6));
    const [x, x2] = [new Float64Array(2), new Float64Array(2)];
    system.solveBoth(Float64Array.of(3, 3), x, Float64Array.of(1, -1), x2);
    expect([...x, ...x2].map((v) => +v.toFixed(12))).toEqual([1, 1, 1, -1]);
    system.free();
  });

  it("solves nothing with a system not factored, and says so", () => {
    const k = instance().exports as unknown as Exports;
    // Nothing on its diagonal: not positive definite until laid out again.
    const s = k.symNew(2, 0);
    new Uint8Array(k.memory.buffer, k.symActive(s), 2).set([1, 1]);
    const at = k.alloc(32 * 2);
    const was = [1, 1, 5, 6, 1, 1, 7, 8];
    new Float64Array(k.memory.buffer, at, 8).set(was);
    const solved = () => k.symSolve2(s, at, at + 16, at + 32, at + 48);
    // Never factored, then factored and refused: x and x2 as they were.
    expect(solved()).toBe(0);
    expect(k.symFactor(s)).toBe(0);
    expect(solved()).toBe(0);
    expect([...new Float64Array(k.memory.buffer, at, 8)]).toEqual(was);
    // Laid out again, positive definite, and factored: solved.
    new Float64Array(k.memory.buffer, k.symDiag(s), 2).set([2, 4]);
    expect(k.symFactor(s)).toBe(1);
    expect(solved()).toBe(1);
    expect([...new Float64Array(k.memory.buffer, at, 8)]).toEqual([1, 1, 0.5, 0.25, 1, 1, 0.5, 0.25]);
    k.symFree(s);
  });

  it("factored again, solves the system as it is laid out then", () => {
    const n = 151;
    const { diag, rowStart, column, value: values, active } = madeUpSymmetric(n);
    const k = instance().exports as unknown as Exports;
    const s = k.symNew(n, column.length);
    new Float64Array(k.memory.buffer, k.symDiag(s), n).set(diag);
    new Uint32Array(k.memory.buffer, k.symStart(s), n + 1).set(rowStart);
    new Uint32Array(k.memory.buffer, k.symColumn(s), column.length).set(column);
    new Float64Array(k.memory.buffer, k.symValue(s), column.length).set(values);
    new Uint8Array(k.memory.buffer, k.symActive(s), n).set(active);
    new Float32Array(k.memory.buffer, k.symPosition(s), 3 * n).set(Float32Array.from({ length: 3 * n }, rand));
    expect(k.symFactor(s)).toBe(1);
    // Every entry halved, and the diagonal doubled: another system, as positive definite.
    const halved = values.map((v) => v / 2), doubled = diag.map((d) => 2 * d);
    new Float64Array(k.memory.buffer, k.symValue(s), column.length).set(halved);
    new Float64Array(k.memory.buffer, k.symDiag(s), n).set(doubled);
    expect(k.symFactor(s)).toBe(1);
    const [b, b2, x, x2] = sides(n);
    const want = solvedDensely(doubled, rowStart, column, halved, active, b, x);
    const at = k.alloc(32 * n);
    new Float64Array(k.memory.buffer, at, 4 * n).set([...b, ...x, ...b2, ...x2]);
    k.symSolve2(s, at, at + 8 * n, at + 16 * n, at + 24 * n);
    const got = new Float64Array(k.memory.buffer, at + 8 * n, n);
    for (let u = 0; u < n; u++) expect(Math.abs(got[u] - want[u])).toBeLessThan(1e-12);
    k.symFree(s);
  });
});

describe("the solvers, on matrices laid out wrong", () => {
  it("refuse a matrix that reaches past its columns, as an index out of range did", () => {
    // Each in a kernel of its own: one stopped part way through is not to be used again.
    expect(() => kernelOf(instance()).leastSquares({ start: [0, 1], column: [0, 2], value: [1, 1], rhs: [1, 1] }, new Float64Array(2), 1e-12, 10, 0)).toThrow();
    expect(() => kernelOf(instance()).symmetric(Float64Array.of(2, 2), Int32Array.of(0, 1, 1), Int32Array.of(2), Float64Array.of(-1), Uint8Array.of(1, 1), new Float32Array(6))).toThrow();
  });

  it("refuse rows out of order, which they once read as a row of nothing, and now would read past the matrix", () => {
    expect(() => kernelOf(instance()).symmetric(Float64Array.of(2, 2), Int32Array.of(0, 1, 0), Int32Array.of(1), Float64Array.of(-1), Uint8Array.of(1, 1), new Float32Array(6))).toThrow();
  });

  it("give back a system stopped as it is factored, which the caller never has to give back", () => {
    const { k, freed } = counted();
    expect(() => k.symmetric(Float64Array.of(2, 2), Int32Array.of(0, 1, 1), Int32Array.of(2), Float64Array.of(-1), Uint8Array.of(1, 1), new Float32Array(6))).toThrow(WebAssembly.RuntimeError);
    expect(freed).toHaveLength(1);
  });

  it("read A once, as the solve begins, and make A^T A afresh once A has been handed out to be laid out", () => {
    const fresh = () => {
      const k = instance().exports as unknown as Exports;
      const ls = k.lsNew(2, 2, 2);
      new Uint32Array(k.memory.buffer, k.lsStart(ls), 3).set([0, 1, 2]);
      new Uint32Array(k.memory.buffer, k.lsColumn(ls), 2).set([0, 1]);
      new Float64Array(k.memory.buffer, k.lsValue(ls), 2).set([1, 2]);
      new Float64Array(k.memory.buffer, k.lsRhs(ls), 2).set([1, 1]);
      k.lsBegin(ls);
      return { k, ls };
    };
    const solved = (k: Exports, ls: number) => {
      while (!k.lsRun(ls, 1e-12, 10, 0));
      return Array.from(new Float64Array(k.memory.buffer, k.lsX(ls), 2));
    };
    // Laid out and begun, it runs: x = 1, 2x = 1.
    const { k, ls } = fresh();
    expect(solved(k, ls)).toEqual([1, 0.5]);
    // A column written past the columns after it began, through what was handed out before: never read.
    const stale = fresh();
    const columns = new Uint32Array(stale.k.memory.buffer, stale.k.lsColumn(stale.ls), 2);
    stale.k.lsBegin(stale.ls);
    columns[1] = 5;
    expect(solved(stale.k, stale.ls)).toEqual([1, 0.5]);
    // A handed out again after it was begun: to be begun again, so that A^T A is A's.
    const again = fresh();
    again.k.lsValue(again.ls);
    expect(() => again.k.lsRun(again.ls, 1e-12, 10, 0)).toThrow();
  });
});
