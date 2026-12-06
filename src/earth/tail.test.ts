import { describe, expect, it } from "vitest";
import { defaultTension, knit } from "../design/grade";
import { fabricOf, PIECES } from "./fabric";
import { hangFor } from "./meridians";
import { ribsOf } from "./ribs";
import { polarTail, TAIL_CM, TAIL_SOUTH } from "./tail";

const { knitted } = knit({ construction: "raglan", size: "m", tension: defaultTension });
const fabric = fabricOf(knitted.knitting, 10 / 28 / 2, hangFor("raglan", "m"));
const { rib } = ribsOf(knitted.knitting, fabric.index, fabric.ids.length);
const rowCm = 10 / defaultTension.roundsPer10cm;
const deg = (z: number) => (Math.asin(Math.max(-1, Math.min(1, z))) * 180) / Math.PI;
const latOf = (dir: Float32Array, i: number) => deg(dir[i * 3 + 2]);

/** A piece's plain rounds' mean latitudes, from the top down. */
const roundsOf = (dir: Float32Array, piece: number) => {
  const sums = new Map<number, [number, number]>();
  for (let i = 0; i < fabric.piece.length; i++) {
    if (fabric.piece[i] !== piece || rib[i] >= 0) continue;
    const s = sums.get(fabric.round[i]) ?? [0, 0];
    sums.set(fabric.round[i], [s[0] + latOf(dir, i), s[1] + 1]);
  }
  return [...sums.values()].map(([a, c]) => a / c).sort((a, b) => b - a);
};

describe("Antarctica at the foot of every piece", () => {
  const out = polarTail(fabric, rib, rowCm);

  it("takes every piece below the yoke's last plain round to 80 degrees south", () => {
    for (const piece of [1, 2, 3]) {
      const before = roundsOf(fabric.dir, piece), after = roundsOf(out, piece);
      expect(before[before.length - 1]).toBeGreaterThan(-TAIL_SOUTH);
      expect(after[after.length - 1]).toBeCloseTo(-TAIL_SOUTH, 0);
    }
  });

  it("leaves the yoke, and each piece above its last 15 cm, as the map has it", () => {
    const keep = Math.round(TAIL_CM / rowCm);
    for (const piece of [1, 2, 3]) {
      const before = roundsOf(fabric.dir, piece), after = roundsOf(out, piece);
      for (let r = 0; r < before.length - keep; r++) expect(after[r]).toBeCloseTo(before[r], 4);
    }
    for (let i = 0; i < fabric.piece.length; i++) if (PIECES[fabric.piece[i]] === "yoke") for (let k = 0; k < 3; k++) expect(out[i * 3 + k]).toBe(fabric.dir[i * 3 + k]);
  });

  it("stretches steadily, with no kink where it starts", () => {
    for (const piece of [1, 2, 3]) {
      const before = roundsOf(fabric.dir, piece), after = roundsOf(out, piece);
      const shift = before.map((b, r) => b - after[r]);
      const steps = shift.slice(1).map((s, r) => s - shift[r]);
      // Pushed further south round by round, by more each round, and by very little at first.
      for (const s of steps) expect(s).toBeGreaterThanOrEqual(-1e-3);
      for (let r = 1; r < steps.length; r++) expect(steps[r]).toBeGreaterThanOrEqual(steps[r - 1] - 0.02);
      const first = steps.findIndex((s) => s > 1e-4);
      expect(steps[first]).toBeLessThan(0.05);
    }
  });

  it("keeps each stitch's longitude, on the unit sphere, and the ribs past the last round further south still", () => {
    for (let i = 0; i < fabric.piece.length; i++) {
      const [x, y, z] = [out[i * 3], out[i * 3 + 1], out[i * 3 + 2]];
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 4);
      if (Math.hypot(x, y) > 1e-3 && Math.hypot(fabric.dir[i * 3], fabric.dir[i * 3 + 1]) > 1e-3)
        expect(Math.atan2(y, x)).toBeCloseTo(Math.atan2(fabric.dir[i * 3 + 1], fabric.dir[i * 3]), 4);
      if (rib[i] >= 0 && fabric.piece[i] !== 0) expect(latOf(out, i)).toBeLessThanOrEqual(-TAIL_SOUTH + 1);
    }
  });

  it("leaves a piece that already reaches that far south alone", () => {
    const already = polarTail(fabric, rib, rowCm, { south: 60 });
    expect([...already]).toEqual([...fabric.dir]);
  });
});
