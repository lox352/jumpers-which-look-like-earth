import { it } from "vitest";
import { readFileSync } from "fs";
import { knit, type Construction } from "../../src/design/grade";
import { pose } from "../../src/knitting/physics/pose";
import { adjacentStitchDistance } from "../../src/knitting/constants";
import { unpackWorn, wornPositions } from "../../src/design/worn";
import { isFabric, worksInto } from "../../src/knitting/pattern/Stitch";

/**
 * The neck's edge as laid on the worn surfaces, ribbed and plain: its
 * length round, and its height at the front and the back, in cm.
 *
 *     TENSION=28x32 npx vitest run --config experiments/settle/vitest.config.ts neckring.run
 */
const [st, rd] = (process.env.TENSION ?? "28x32").split("x").map(Number);
it("measures the neck's edge", () => {
  for (const construction of ["round", "fitted", "raglan"] as Construction[]) {
    const line: string[] = [];
    for (const neck of ["rib", "plain"] as const) {
      const tension = { stitchesPer10cm: st, roundsPer10cm: rd };
      const { knitting } = knit({ construction, size: "m", tension, neck }).knitted;
      const cm = 10 / st / adjacentStitchDistance;
      const b = readFileSync(`public/worn/${construction}-m.bin`);
      const worn = unpackWorn(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
      const x = wornPositions(knitting, worn, cm, pose(knitting, { armAngle: 8 }).positions);
      const edge = knitting.rounds.find((r) => r.some((id) => isFabric(knitting.stitches[id])))!.filter((id) => isFabric(knitting.stitches[id]));
      const p = (id: number) => [0, 1, 2].map((a) => x[id * 3 + a] * cm);
      let length = 0;
      edge.forEach((id, i) => {
        const [a, c] = [p(id), p(edge[(i + 1) % edge.length])];
        length += Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]);
      });
      const ys = edge.map((id) => p(id));
      const front = ys.reduce((m, q) => (q[2] > m[2] ? q : m));
      const back = ys.reduce((m, q) => (q[2] < m[2] ? q : m));
      // Each stitch of the top of the yoke (its first 16 rounds of any kind) against what it is worked into, over a round's height.
      const ratios: number[] = [];
      knitting.rounds.slice(0, 24).forEach((r) => r.forEach((id) => {
        if (!isFabric(knitting.stitches[id]) || knitting.roundPieces[knitting.rounds.indexOf(r)] !== "yoke") return;
        for (const q of worksInto(knitting.stitches[id])) {
          if (!isFabric(knitting.stitches[q])) continue;
          const [a, c] = [p(id), p(q)];
          ratios.push(Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]) / (10 / rd));
        }
      }));
      ratios.sort((a, b) => a - b);
      const pc = (f: number) => ratios[Math.floor(f * (ratios.length - 1))].toFixed(2);
      line.push(`${neck} rows apart / a round: 1% ${pc(0.01)} 50% ${pc(0.5)} 99% ${pc(0.99)} max ${pc(1)}`);
      line.push(`${neck}: ${length.toFixed(1)}cm round, front at ${front[1].toFixed(1)}, back at ${back[1].toFixed(1)}`);
    }
    console.log(`${construction} ${st}x${rd}: ${line.join("; ")}`);
  }
});
