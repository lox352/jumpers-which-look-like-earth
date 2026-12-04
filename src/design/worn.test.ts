import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { type Construction, constructions, defaultTension, knit, sizes } from "./grade";
import { packWorn, unpackWorn, WORN_PIECES, wornPositions } from "./worn";
import { pose } from "../knitting/physics/pose";
import { isFabric, worksInto } from "../knitting/pattern/Stitch";

// Each lays whole jumpers, a few seconds on a slow machine.
describe("the jumpers as worn", () => {
  it("are there for every construction and size the site offers", () => {
    for (const { id: construction } of constructions) {
      for (const { id: size } of sizes) {
        const b = readFileSync(`public/worn/${construction}-${size}.bin`);
        const worn = unpackWorn(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
        expect(Object.keys(worn.pieces)).toEqual([...WORN_PIECES]);
        for (const { at } of Object.values(worn.pieces)) expect(at.every(Number.isFinite)).toBe(true);
      }
    }
  }, 60000);

  it("lay a jumper at another tension on the same surfaces, every stitch in its place", () => {
    // A shape to pack: the blocked pose, in centimetres.
    const cmAt = 10 / defaultTension.stitchesPer10cm / 2;
    const { knitted } = knit({ construction: "fitted", size: "m", tension: defaultTension });
    const shape = Float32Array.from(pose(knitted.knitting, { armAngle: 8 }).positions, (v) => v * cmAt);
    const worn = unpackWorn(packWorn(knitted.knitting, shape));

    // Read back at the tension it was packed at: within a few millimetres.
    const back = wornPositions(knitted.knitting, worn, cmAt, new Float32Array(shape.length));
    const errs = knitted.knitting.stitches.flatMap((s, id) =>
      isFabric(s) ? [Math.hypot(...[0, 1, 2].map((a) => back[id * 3 + a] * cmAt - shape[id * 3 + a]))] : [],
    );
    errs.sort((a, b) => a - b);
    expect(errs[Math.floor(errs.length / 2)]).toBeLessThan(0.2);

    // At another: as big in centimetres, and every stitch somewhere.
    const tension = { stitchesPer10cm: 22, roundsPer10cm: 30 };
    const other = knit({ construction: "fitted", size: "m", tension }).knitted.knitting;
    const cmOther = 10 / tension.stitchesPer10cm / 2;
    const laid = wornPositions(other, worn, cmOther, new Float32Array(other.stitches.length * 3).fill(NaN));
    const height = (xs: Float32Array, cm: number, ids: number[]) => {
      const ys = ids.map((id) => xs[id * 3 + 1] * cm);
      return Math.max(...ys) - Math.min(...ys);
    };
    const fabricIds = (k: typeof other) => k.stitches.filter(isFabric).map((s) => s.id);
    for (const id of fabricIds(other)) expect(Number.isFinite(laid[id * 3])).toBe(true);
    const was = height(shape, 1, fabricIds(knitted.knitting));
    expect(Math.abs(height(laid, cmOther, fabricIds(other)) - was) / was).toBeLessThan(0.03);
  }, 60000);

  it("lay the yoke with no gap between a stitch and the stitch it is worked into, its neck, short rows and the rest each on their own part", () => {
    // The surfaces the site has, as settled: the short rows rise two or three centimetres at the back, between two whole rounds.
    const worst = (construction: Construction, tension: typeof defaultTension, neck: "rib" | "plain") => {
      const b = readFileSync(`public/worn/${construction}-m.bin`);
      const worn = unpackWorn(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
      const k = knit({ construction, size: "m", tension, neck }).knitted.knitting;
      const cm = 10 / tension.stitchesPer10cm / 2;
      const laid = wornPositions(k, worn, cm, new Float32Array(k.stitches.length * 3).fill(NaN));
      let most = 0;
      k.rounds.forEach((round, r) => {
        if (k.roundPieces[r] !== "yoke") return;
        for (const id of round) {
          if (!isFabric(k.stitches[id])) continue;
          for (const below of worksInto(k.stitches[id])) {
            if (!isFabric(k.stitches[below])) continue;
            most = Math.max(most, Math.hypot(...[0, 1, 2].map((a) => (laid[id * 3 + a] - laid[below * 3 + a]) * cm)));
          }
        }
      });
      // In stitches: the larger of a stitch's width and a round's height.
      return most / Math.max(10 / tension.stitchesPer10cm, 10 / tension.roundsPer10cm);
    };
    const tensions = [defaultTension, { stitchesPer10cm: 16, roundsPer10cm: 18 }, { stitchesPer10cm: 36, roundsPer10cm: 44 }];
    // Smoothed over the rounds either side, the rise had stood the last of the rib 0.9cm off the short rows, the yoke 1.2cm off them;
    // and placed round by its share of its round alone, a fitted yoke's stitch at another tension stood up to six stitches off.
    for (const construction of ["round", "fitted", "raglan"] as const) {
      for (const tension of tensions) {
        for (const neck of ["rib", "plain"] as const) {
          expect(worst(construction, tension, neck), `${construction} ${neck} at ${tension.stitchesPer10cm}x${tension.roundsPer10cm}`).toBeLessThan(2.5);
        }
      }
    }
  }, 60000);

  it("lay a neck with no rib where the top of the rib was, as long round: the yoke is as deep", () => {
    const edge = (construction: Construction, neck: "rib" | "plain", tension: typeof defaultTension) => {
      const { knitting } = knit({ construction, size: "m", tension, neck }).knitted;
      const cm = 10 / tension.stitchesPer10cm / 2;
      const b = readFileSync(`public/worn/${construction}-m.bin`);
      const x = wornPositions(knitting, unpackWorn(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), cm, pose(knitting, { armAngle: 8 }).positions);
      const ids = knitting.rounds[0].filter((id) => isFabric(knitting.stitches[id]));
      const P = (id: number) => [0, 1, 2].map((a) => x[id * 3 + a] * cm);
      let length = 0;
      ids.forEach((id, i) => (length += Math.hypot(...P(id).map((v, a) => v - P(ids[(i + 1) % ids.length])[a]))));
      return { length, top: Math.max(...ids.map((id) => P(id)[1])) };
    };
    for (const construction of ["round", "fitted", "raglan"] as Construction[]) {
      for (const tension of [defaultTension, { stitchesPer10cm: 16, roundsPer10cm: 18 }]) {
        const [rib, plain] = [edge(construction, "rib", tension), edge(construction, "plain", tension)];
        expect(Math.abs(plain.length - rib.length) / rib.length, `${construction} at ${tension.stitchesPer10cm}`).toBeLessThan(0.02);
        expect(Math.abs(plain.top - rib.top), `${construction} at ${tension.stitchesPer10cm}`).toBeLessThan(0.2);
      }
    }
  }, 60000);
});
