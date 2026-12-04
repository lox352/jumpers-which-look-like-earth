import { writeFileSync } from "fs";
import type { Knitting } from "../../src/knitting/pattern/knitting";
import { isFabric, worksInto } from "../../src/knitting/pattern/Stitch";

/**
 * A jumper ready to draw: each fabric stitch's place, its way along its round
 * and up to what it was worked into, and its colour - one file for render.html.
 */
export const writeScene = (path: string, k: Knitting, positions: Float32Array, colourOf: (id: number) => [number, number, number]) => {
  const { stitches, rounds } = k;
  const at: number[] = [];
  const across: number[] = [];
  const up: number[] = [];
  const rgb: number[] = [];
  const p = (id: number, a: number) => positions[id * 3 + a];
  for (const round of rounds) {
    const fab = round.filter((s) => isFabric(stitches[s]));
    fab.forEach((s, c) => {
      const prev = fab[(c - 1 + fab.length) % fab.length];
      const next = fab[(c + 1) % fab.length];
      const parent = [...worksInto(stitches[s]), stitches[s].from].find((l) => l !== undefined && isFabric(stitches[l]));
      // Along the round: from the stitch before to the one after, or to the nearer of them where the round ends (a short row's turn).
      const gap = (q: number) => Math.hypot(p(q, 0) - p(s, 0), p(q, 1) - p(s, 1), p(q, 2) - p(s, 2));
      const [gp, gn] = [gap(prev), gap(next)];
      const near = Math.min(gp, gn) * 2.5;
      for (let a = 0; a < 3; a++) {
        at.push(p(s, a));
        let d = 0;
        if (fab.length > 2) d = gp < near && gn < near ? (p(next, a) - p(prev, a)) / 2 : gn <= gp ? p(next, a) - p(s, a) : p(s, a) - p(prev, a);
        across.push(d);
        up.push(parent !== undefined ? p(parent, a) - p(s, a) : 0);
      }
      rgb.push(...colourOf(s));
    });
  }
  const n = rgb.length / 3;
  const floats = new Float32Array([...at, ...across, ...up]);
  const head = Buffer.alloc(4);
  head.writeUInt32LE(n);
  writeFileSync(path, Buffer.concat([head, Buffer.from(floats.buffer), Buffer.from(Uint8Array.from(rgb))]));
};
