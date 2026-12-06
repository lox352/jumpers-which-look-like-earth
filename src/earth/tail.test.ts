import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { defaultTension, knit } from "../design/grade";
import type { Tension } from "../knitting/pattern/design";
import { adjacentStitchDistance } from "../knitting/constants";
import { pose } from "../knitting/physics/pose";
import { unpackWorn, wornPositions } from "../design/worn";
import { fabricOf, PIECES } from "./fabric";
import { garmentOf } from "./garment";
import { fittedMap } from "./maps";
import { hangFor } from "./meridians";
import { ribHoles, ribsOf } from "./ribs";
import { polarTail, TAIL_CM, TAIL_SOUTH } from "./tail";

const { knitted } = knit({ construction: "raglan", size: "m", tension: defaultTension });
const fabric = fabricOf(knitted.knitting, 10 / 28 / 2, hangFor("raglan", "m"));
const { rib } = ribsOf(knitted.knitting, fabric.index, fabric.ids.length);
const rowCm = 10 / defaultTension.roundsPer10cm;
const deg = (z: number) => (Math.asin(Math.max(-1, Math.min(1, z))) * 180) / Math.PI;
const latOf = (dir: Float32Array, i: number) => deg(dir[i * 3 + 2]);

/** A piece's plain rounds' mean latitudes, from the top down. */
const roundsOf = (dir: Float32Array, piece: number, byRound = false) => {
  const sums = new Map<number, [number, number]>();
  for (let i = 0; i < fabric.piece.length; i++) {
    if (fabric.piece[i] !== piece || rib[i] >= 0) continue;
    const s = sums.get(fabric.round[i]) ?? [0, 0];
    sums.set(fabric.round[i], [s[0] + latOf(dir, i), s[1] + 1]);
  }
  if (byRound) return [...sums.entries()].sort(([a], [b]) => a - b).map(([, [a, c]]) => a / c);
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

  it("squeezes the rib past the last round into the rest of the way to the pole, still spread out, its hole still there", () => {
    const hem = [...rib.keys()].filter((i) => fabric.piece[i] === 1 && rib[i] >= 0);
    const lats = hem.map((i) => latOf(out, i));
    expect(Math.max(...lats)).toBeGreaterThan(-TAIL_SOUTH - 5);
    expect(Math.min(...lats)).toBeLessThan(-88);
    expect(Math.min(...lats)).toBeGreaterThan(-90);
    const lat = Float32Array.from({ length: out.length / 3 }, (_, i) => latOf(out, i));
    const holes = ribHoles({ ...fabric, lat }, rib);
    expect(holes.group.some((g) => g === rib[hem[0]])).toBe(true);
  });

  it("leaves a piece that already reaches that far south alone", () => {
    const already = polarTail(fabric, rib, rowCm, { south: 60 });
    expect([...already]).toEqual([...fabric.dir]);
  });
});

/** A jumper as it hangs, as the space site's maps read it (as in maps.test). */
const garment = (tension: Tension = defaultTension) => {
  const choice = { construction: "raglan" as const, size: "m", tension, neck: "rib" as const };
  const { knitting } = knit(choice).knitted;
  const cmPerUnit = 10 / tension.stitchesPer10cm / adjacentStitchDistance;
  const fabric = fabricOf(knitting, cmPerUnit);
  const b = readFileSync("public/worn/raglan-m.bin");
  const worn = unpackWorn(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const positions = wornPositions(knitting, worn, cmPerUnit, pose(knitting, { armAngle: 8 }).positions);
  const n = fabric.ids.length;
  const { rib } = ribsOf(knitting, fabric.index, n);
  const whole = [...fabric.ids.keys()].every((i) => fabric.piece[i] === 0 || (knitting.roundKinds[fabric.round[i]] ?? "round") === "round");
  return { fabric, rib, n, whole, g: garmentOf(knitting, fabric.index, rib, fabric.lon, positions, 10 / tension.stitchesPer10cm, 10 / tension.roundsPer10cm) };
};

describe("Antarctica at the foot of every piece, on the fitted maps", () => {
  for (const kind of ["conformal", "even"] as const)
    it(`${kind}: every piece to 80S, latitude by latitude, the rounds below the yoke whole and running south from the yoke to the hem`, () => {
      const { fabric, rib, n, whole, g } = garment();
      // Only the yoke has short rows; the rounds below it are whole, so each counts for its height.
      expect(whole).toBe(true);
      const { seam, folded } = fittedMap(kind, g, garment({ stitchesPer10cm: 16, roundsPer10cm: 18 }).g, n);
      for (const dir of [seam, folded]) {
        const out = polarTail({ dir, piece: fabric.piece, round: fabric.round }, rib, rowCm);
        for (const piece of [1, 2, 3]) {
          // The map runs south round by round, so the rounds furthest south are the last knitted before the rib.
          const order = roundsOf(dir, piece, true);
          const sign = Math.sign(order[0] - order[order.length - 1]);
          for (let r = 1; r < order.length; r++) expect(sign * (order[r - 1] - order[r])).toBeGreaterThan(-0.05);
          // To within a degree: a last round that is not level straddles latitudes, and they move by different amounts.
          const after = roundsOf(out, piece);
          expect(Math.abs(after[after.length - 1] + TAIL_SOUTH)).toBeLessThan(1);
          // Moved by latitude alone: no two stitches of a piece swap north and south, so no round tears.
          const ids = [...fabric.ids.keys()].filter((i) => fabric.piece[i] === piece).sort((a, b) => dir[b * 3 + 2] - dir[a * 3 + 2]);
          for (let k = 1; k < ids.length; k++) expect(out[ids[k] * 3 + 2]).toBeLessThanOrEqual(out[ids[k - 1] * 3 + 2] + 1e-6);
        }
      }
    }, 120000);
});
