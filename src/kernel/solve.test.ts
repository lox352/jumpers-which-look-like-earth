import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { kernelOf, type Exports, type Rows } from "./kernel";

/*
 * The fitted maps' solvers (kernel/src/solve.rs) against the solvers as they
 * were, kept here: the TypeScript the kernel replaced, which the kernel had
 * as it was until it went over a matrix fewer times and summed A^T r a column
 * at a time. The same bytes, every one, on systems made up for it - empty
 * rows, a column twice in a row, an odd number of rows and of columns.
 */

const bytes = readFileSync(new URL("./kernel.wasm", import.meta.url));
const instance = () => new WebAssembly.Instance(new WebAssembly.Module(bytes), {});
const kernel = kernelOf(instance());

let seed = 11;
const rand = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
const value = () => (rand() < 0.1 ? 0 : rand() * 2 - 1);

/** min |A x - rhs| by conjugate gradients on the normal equations, as it was: the steps it took, x left where it ends. */
const leastSquaresAsItWas = (rows: Rows, x: Float64Array, tolerance: number, most: number, every: number, onStep: (gamma: number, gamma0: number) => void) => {
  const m = rows.rhs.length, n = x.length;
  const start = [...Array.from(rows.start), rows.column.length];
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
    const done = iterations++;
    if (every > 0 && done % every === 0) onStep(gamma, gamma0);
  }
  return iterations;
};

/** The even map's solve, as it was: x, from where it is, against b, in at most `steps` steps. */
const symmetricAsItWas = (diag: Float64Array, rowStart: Int32Array, column: Int32Array, value: Float64Array, active: Uint8Array, b: Float64Array, x: Float64Array, steps: number) => {
  const n = diag.length;
  const multiply = (v: Float64Array, out: Float64Array) => {
    for (let i = 0; i < n; i++) {
      let s = diag[i] * v[i];
      for (let k = rowStart[i]; k < rowStart[i + 1]; k++) s += value[k] * v[column[k]];
      out[i] = s;
    }
  };
  const r = new Float64Array(n), z = new Float64Array(n), q = new Float64Array(n), d = new Float64Array(n);
  multiply(x, q);
  let rz = 0;
  for (let i = 0; i < n; i++) {
    r[i] = active[i] ? b[i] - q[i] : 0;
    z[i] = active[i] ? r[i] / diag[i] : 0;
    d[i] = z[i];
    rz += r[i] * z[i];
  }
  for (let it = 0; it < steps && rz > 0; it++) {
    multiply(d, q);
    let dq = 0;
    for (let i = 0; i < n; i++) if (active[i]) dq += d[i] * q[i];
    if (dq <= 0) break;
    const a = rz / dq;
    let next = 0;
    for (let i = 0; i < n; i++) {
      if (!active[i]) continue;
      x[i] += a * d[i];
      r[i] -= a * q[i];
      z[i] = r[i] / diag[i];
      next += r[i] * z[i];
    }
    const beta = next / rz;
    rz = next;
    for (let i = 0; i < n; i++) d[i] = z[i] + beta * d[i];
  }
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

/** A symmetric system of n unknowns, its diagonal larger than the rest of its row, some unknowns not active. */
const madeUpSymmetric = (n: number) => {
  const off = new Map<number, number>();
  for (let e = 0; e < n * 3; e++) {
    const i = Math.floor(rand() * n), j = Math.floor(rand() * n);
    if (i === j) continue;
    const w = -rand();
    off.set(i * n + j, w);
    off.set(j * n + i, w);
  }
  const entries = [...off.entries()].sort((a, b) => a[0] - b[0]);
  const rowStart = new Int32Array(n + 1);
  for (const [k] of entries) rowStart[Math.floor(k / n) + 1]++;
  for (let i = 0; i < n; i++) rowStart[i + 1] += rowStart[i];
  const diag = new Float64Array(n);
  for (const [k, w] of entries) diag[Math.floor(k / n)] -= w;
  for (let i = 0; i < n; i++) diag[i] += 0.5 + rand();
  const active = Uint8Array.from({ length: n }, () => (rand() < 0.8 ? 1 : 0));
  return { diag, rowStart, column: Int32Array.from(entries, ([k]) => k % n), value: Float64Array.from(entries, ([, w]) => w), active };
};

const bytesOf = (a: Float64Array) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

describe("the fitted maps' solvers", () => {
  for (const [m, n] of [
    [301, 97],
    [300, 96],
    [41, 41],
  ])
    it(`solve least squares as they did, to the last bit: ${m} rows, ${n} columns`, () => {
      const rows = madeUpRows(m, n);
      const start = Float64Array.from({ length: n }, value);
      const [x, was] = [start.slice(), start.slice()];
      const [steps, stepsWas]: [number, number][][] = [[], []];
      const taken = kernel.leastSquares(rows, x, 1e-12, 150, 7, (g, g0) => steps.push([g, g0]));
      const takenWas = leastSquaresAsItWas(rows, was, 1e-12, 150, 7, (g, g0) => stepsWas.push([g, g0]));
      expect(taken).toBe(takenWas);
      expect(taken).toBeGreaterThan(20);
      expect(steps).toEqual(stepsWas);
      expect(bytesOf(x)).toEqual(bytesOf(was));
    });

  it("solve a symmetric system as they did, to the last bit, one right-hand side after another", () => {
    const n = 151;
    const { diag, rowStart, column, value: values, active } = madeUpSymmetric(n);
    const system = kernel.symmetric(diag, rowStart, column, values, active);
    try {
      const x = Float64Array.from({ length: n }, value);
      const was = x.slice();
      for (let solve = 0; solve < 3; solve++) {
        const b = Float64Array.from({ length: n }, value);
        system.solve(b, x, 40);
        symmetricAsItWas(diag, rowStart, column, values, active, b, was, 40);
        expect(bytesOf(x)).toEqual(bytesOf(was));
      }
      expect(x.some((v, i) => v !== 0 && active[i])).toBe(true);
    } finally {
      system.free();
    }
  });

  it("refuse a matrix that reaches past its columns, as an index out of range did", () => {
    // Each in a kernel of its own: one stopped part way through is not to be used again.
    expect(() => kernelOf(instance()).leastSquares({ start: [0, 1], column: [0, 2], value: [1, 1], rhs: [1, 1] }, new Float64Array(2), 1e-12, 10, 0)).toThrow();
    const past = kernelOf(instance()).symmetric(Float64Array.of(2, 2), Int32Array.of(0, 1, 1), Int32Array.of(2), Float64Array.of(-1), Uint8Array.of(1, 1));
    expect(() => past.solve(Float64Array.of(1, 1), new Float64Array(2), 5)).toThrow();
  });

  it("refuse rows out of order, which they once read as a row of nothing, and now would read past the matrix", () => {
    const outOfOrder = kernelOf(instance()).symmetric(Float64Array.of(2, 2), Int32Array.of(0, 1, 0), Int32Array.of(1), Float64Array.of(-1), Uint8Array.of(1, 1));
    expect(() => outOfOrder.solve(Float64Array.of(1, 1), new Float64Array(2), 5)).toThrow();
  });

  it("check a matrix again as each call begins, and transpose it again once it has been handed out to be laid out", () => {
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
    // Laid out and begun, it runs.
    const { k, ls } = fresh();
    expect(k.lsRun(ls, 1e-12, 10, 0)).toBe(1);
    // A column written past the columns between calls, through what was handed out before: stopped as the next begins.
    const stale = fresh();
    const columns = new Uint32Array(stale.k.memory.buffer, stale.k.lsColumn(stale.ls), 2);
    stale.k.lsBegin(stale.ls);
    columns[1] = 5;
    expect(() => stale.k.lsRun(stale.ls, 1e-12, 10, 0)).toThrow();
    // A handed out again after it was begun: to be begun again, so that A and its transpose agree.
    const again = fresh();
    again.k.lsValue(again.ls);
    expect(() => again.k.lsRun(again.ls, 1e-12, 10, 0)).toThrow();
  });
});
