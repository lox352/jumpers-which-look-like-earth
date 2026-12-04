import { it } from "vitest";
import { readFileSync } from "fs";
import { knit, defaultTension, type Construction } from "../../src/design/grade";
import { pose } from "../../src/knitting/physics/pose";
import { adjacentStitchDistance } from "../../src/knitting/constants";
import { unpackWorn, wornPositions } from "../../src/design/worn";
import { isFabric, worksInto } from "../../src/knitting/pattern/Stitch";

/**
 * Which way each stitch drawn on the page faces: its square's normal, as
 * Stage draws it (along the round, then up), against the way out of the
 * yoke from its middle. A stitch facing in is drawn as the inside, dark.
 * Counted for whole rounds and short rows, the across worked out as the
 * page's worker does, with and without turning a short row worked back.
 *
 *     npx vitest run --config experiments/settle/vitest.config.ts facing.run
 */
it("counts the stitches facing in", () => {
  for (const construction of ["round", "fitted", "raglan"] as Construction[]) {
    const { knitting } = knit({ construction, size: "m", tension: defaultTension }).knitted;
    const { stitches, rounds, roundKinds, roundPieces } = knitting;
    const cm = 10 / defaultTension.stitchesPer10cm / adjacentStitchDistance;
    const b = readFileSync(`public/worn/${construction}-m.bin`);
    const x = wornPositions(knitting, unpackWorn(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), cm, pose(knitting, { armAngle: 8 }).positions);
    const P = (id: number) => [x[id * 3], x[id * 3 + 1], x[id * 3 + 2]];
    const byRound = new Map<number, number>();
    const counts = { fixed: { whole: [0, 0], short: [0, 0] }, raw: { whole: [0, 0], short: [0, 0] } };
    for (const turn of [false, true]) {
      const across = new Map<number, number[]>();
      rounds.forEach((round, r) => {
        if (roundPieces[r] !== "yoke") return;
        const fab = round.filter((id) => isFabric(stitches[id]));
        if (fab.length < 3) return;
        const isWhole = (roundKinds[r] ?? "round") === "round";
        // The yoke's middle at this height: its round's centroid.
        const c = [0, 1, 2].map((a) => fab.reduce((s, id) => s + P(id)[a], 0) / fab.length);
        fab.forEach((s, i) => {
          const prev = fab[(i - 1 + fab.length) % fab.length];
          const next = fab[(i + 1) % fab.length];
          const gap = (q: number) => Math.hypot(...[0, 1, 2].map((a) => P(q)[a] - P(s)[a]));
          const [gp, gn] = [gap(prev), gap(next)];
          const near = Math.min(gp, gn) * 2.5;
          let ac = [0, 1, 2].map((a) => (gp < near && gn < near ? P(next)[a] - P(prev)[a] : 2 * (gn <= gp ? P(next)[a] - P(s)[a] : P(s)[a] - P(prev)[a])));
          const below = worksInto(stitches[s]).find((q) => across.has(q));
          if (turn && !isWhole && below !== undefined) {
            const d = ac.reduce((sum, v, a) => sum + v * across.get(below)![a], 0);
            if (d < 0) ac = ac.map((v) => -v);
          }
          across.set(s, ac);
          const parent = stitches[s].links.find((l) => isFabric(stitches[l]));
          if (parent === undefined) return;
          const up = [0, 1, 2].map((a) => P(parent)[a] - P(s)[a]);
          const normal = [ac[1] * up[2] - ac[2] * up[1], ac[2] * up[0] - ac[0] * up[2], ac[0] * up[1] - ac[1] * up[0]];
          // Out, in the world's frame: away from the round's middle, level (y is up).
          const out = [P(s)[0] - c[0], 0, P(s)[2] - c[2]];
          const facesIn = normal.reduce((sum, v, a) => sum + v * out[a], 0) < 0;
          const tally = counts[turn ? "fixed" : "raw"][isWhole ? "whole" : "short"];
          tally[0] += facesIn ? 1 : 0;
          tally[1]++;
          if (turn && isWhole && facesIn) byRound.set(r, (byRound.get(r) ?? 0) + 1);
        });
      });
    }
    const f = ([a, n]: number[]) => `${a} of ${n}`;
    console.log(construction, "whole-round stitches facing in, by round:", [...byRound].map(([r, c]) => `${r}:${c}/${rounds[r].filter((id) => isFabric(stitches[id])).length}`).join(" "));
    console.log(`${construction}: as it was, facing in - whole rounds ${f(counts.raw.whole)}, short rows ${f(counts.raw.short)}; turned - whole rounds ${f(counts.fixed.whole)}, short rows ${f(counts.fixed.short)}`);
  }
});
