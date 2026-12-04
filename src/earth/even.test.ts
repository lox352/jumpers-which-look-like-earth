import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { knit, defaultTension, type Construction } from "../design/grade";
import { fabricOf } from "./fabric";
import { pose } from "../knitting/physics/pose";
import { adjacentStitchDistance } from "../knitting/constants";
import { unpackWorn, wornPositions } from "../design/worn";
import { even, fromPoint, netOf } from "./even";
import { isFabric } from "../knitting/pattern/Stitch";

/** A jumper as it hangs, as the page lays it, and its net. */
const laid = (construction: Construction) => {
  const choice = { construction, size: "m", tension: defaultTension, neck: "rib" as const };
  const { knitting } = knit(choice).knitted;
  const cmPerUnit = 10 / defaultTension.stitchesPer10cm / adjacentStitchDistance;
  const fabric = fabricOf(knitting, cmPerUnit);
  const b = readFileSync(`public/worn/${construction}-m.bin`);
  const worn = unpackWorn(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const positions = wornPositions(knitting, worn, cmPerUnit, pose(knitting, { armAngle: 8 }).positions);
  const n = fabric.ids.length;
  const at = new Float32Array(n * 3);
  fabric.ids.forEach((id, i) => at.set(positions.subarray(id * 3, id * 3 + 3), i * 3));
  const divide = knitting.rounds[knitting.roundPieces.indexOf("body")].filter((id) => isFabric(knitting.stitches[id]));
  const centre: [number, number, number] = [0, 0, 0];
  for (const id of divide) for (let a = 0; a < 3; a++) centre[a] += positions[id * 3 + a] / divide.length;
  const net = netOf(knitting, fabric.index, n, 10 / defaultTension.stitchesPer10cm, 10 / defaultTension.roundsPer10cm);
  return { fabric, at, centre, net };
};

/** How many stitches fall in each of 12 x 24 cells of equal area: bands even in the sine of latitude, and longitude. */
const cells = (dir: Float32Array) => {
  const counts = new Array(12 * 24).fill(0);
  for (let i = 0; i < dir.length; i += 3) {
    const band = Math.min(11, Math.floor(((dir[i + 2] + 1) / 2) * 12));
    const lon = Math.min(23, Math.floor(((Math.atan2(dir[i + 1], dir[i]) + Math.PI) / (2 * Math.PI)) * 24));
    counts[band * 24 + lon]++;
  }
  return counts;
};

describe("the even projection", () => {
  for (const construction of ["fitted", "round", "raglan"] as const) {
    it(`spreads the ${construction} jumper over the whole globe, the neck up and the chest forward`, () => {
      const { at, centre, net } = laid(construction);
      const start = fromPoint(at, centre);
      const t = performance.now();
      const dir = even(net, start);
      const ms = performance.now() - t;
      const counts = cells(dir);
      const mean = net.n / counts.length;
      const empty = counts.filter((c) => c < mean * 0.1).length;
      const sorted = [...counts].sort((a, b) => a - b);
      const spreadOut = sorted[Math.floor(counts.length * 0.9)] / sorted[Math.floor(counts.length * 0.1)];
      // The neck's round looks up, and the middle of the front forward.
      const neck = net.rounds[0];
      const up = neck.reduce((a, s) => a + dir[s * 3 + 2], 0) / neck.length;
      // The stitch furthest forward at the underarms, as it hangs (z, the front, in the world's frame).
      let front = 0;
      for (let i = 0; i < net.n; i++) if (Math.abs(at[i * 3 + 1] - centre[1]) < 1 && at[i * 3 + 2] > at[front * 3 + 2]) front = i;
      console.log(`${construction}: ${net.n} stitches, ${Math.round(ms)}ms, ${empty} of ${counts.length} cells all but empty, 90th/10th percentile ${spreadOut.toFixed(2)}, neck up ${up.toFixed(2)}, chest forward ${dir[front * 3].toFixed(2)}`);
      expect(empty).toBeLessThan(counts.length * 0.05);
      expect(spreadOut).toBeLessThan(3);
      expect(up).toBeGreaterThan(0.8);
      expect(dir[front * 3]).toBeGreaterThan(0.8);
    }, 60000);
  }
});
