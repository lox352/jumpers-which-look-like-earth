import { it } from "vitest";
import { existsSync, readFileSync } from "fs";
import { defaultTension, knit, type Construction } from "../../src/design/grade";
import { ropesOf } from "../../src/knitting/physics/ropes";
import { isFabric } from "../../src/knitting/pattern/Stitch";

/**
 * How creased each settled jumper is, at the back: for every stitch with a
 * stitch either side of it along its round (or above and below it in its
 * column), how far it is from the middle of those two - the second
 * difference, which a smooth curve over the body keeps small and a fold
 * makes large, in mm - and how many bend by more than 30 degrees there.
 * SPAN stitches (and rounds) either side, for folds wider than a stitch.
 *
 *     AS=settled WHICH=round,fitted SIZE=m npx vitest run --config experiments/settle/vitest.config.ts creases.run
 */
const out = "experiments/settle/out";
const which = (process.env.WHICH ?? "round,fitted,raglan").split(",") as Construction[];
const size = process.env.SIZE ?? "m";
const as = (process.env.AS ?? "settled").split(",");
const span = Number(process.env.SPAN ?? 1);

it("measures the creases at the back", () => {
  for (const construction of which) {
    const k = knit({ construction, size, tension: defaultTension }).knitted.knitting;
    const { stitches } = k;
    const pieceOf: string[] = [];
    k.rounds.forEach((round, r) => round.forEach((id) => (pieceOf[id] = k.roundPieces[r])));
    // Along: the stitch before and the one after; down: the one it is worked into, and the one worked into it.
    const prev = new Int32Array(stitches.length).fill(-1);
    const next = new Int32Array(stitches.length).fill(-1);
    const below = new Int32Array(stitches.length).fill(-1);
    const above = new Int32Array(stitches.length).fill(-1);
    const belows = new Int32Array(stitches.length);
    for (const r of ropesOf(stitches, k.roundHeight)) {
      if (r.kind === "before" && Math.abs(r.length - (stitches[r.a].width ?? r.length)) < 1e-9) [prev[r.a], next[r.b]] = [r.b, r.a];
      if (r.kind === "below") [below[r.a], above[r.b], belows[r.a]] = [r.b, r.a, belows[r.a] + 1];
    }
    for (const name of as) {
      const path = `${out}/${name}-${construction}${size === "m" ? "" : `-${size}`}.f32`;
      if (!existsSync(path)) continue;
      const b = readFileSync(path);
      const x = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
      if (x.length !== stitches.length * 3) throw new Error(`${path} is for another knitting`);
      const report: string[] = [];
      for (const piece of ["yoke", "body"]) {
        const sums = { along: [0, 0, 0], down: [0, 0, 0] };
        const add = (into: number[], i: number, a: number, c: number) => {
          const d = [0, 1, 2].map((q) => x[i * 3 + q] - (x[a * 3 + q] + x[c * 3 + q]) / 2);
          const u = [0, 1, 2].map((q) => x[i * 3 + q] - x[a * 3 + q]);
          const v = [0, 1, 2].map((q) => x[c * 3 + q] - x[i * 3 + q]);
          const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v) || 1);
          into[0] += d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
          into[1] += cos < Math.cos(Math.PI / 6) ? 1 : 0;
          into[2]++;
        };
        for (const s of stitches) {
          const i = s.id;
          // The back: behind the body's middle, the trunk's back half.
          if (!isFabric(s) || pieceOf[i] !== piece || x[i * 3 + 2] > -2) continue;
          const walk = (from: number, step: Int32Array, only?: (j: number) => boolean) => {
            let j = from;
            for (let q = 0; q < span && j >= 0; q++) j = only && !only(j) ? -1 : step[j];
            return j;
          };
          const [p, q] = [walk(i, prev), walk(i, next)];
          if (p >= 0 && q >= 0) add(sums.along, i, p, q);
          const [d, u] = [walk(i, below, (j) => belows[j] === 1), walk(i, above, (j) => above[j] < 0 || belows[above[j]] === 1)];
          if (d >= 0 && u >= 0) add(sums.down, i, d, u);
        }
        const fmt = ([sq, bent, count]: number[]) => `${(Math.sqrt(sq / (count || 1)) * 10).toFixed(2)}mm (${((100 * bent) / (count || 1)).toFixed(1)}% bent)`;
        report.push(`${piece} along ${fmt(sums.along)} down ${fmt(sums.down)}`);
      }
      console.log(`${name} ${construction} ${size}: ${report.join("; ")}`);
    }
  }
});
