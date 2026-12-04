import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { constructions, defaultTension, knit, sizes } from "./grade";
import { packWorn, unpackWorn, WORN_PIECES, wornPositions } from "./worn";
import { pose } from "../knitting/physics/pose";
import { isFabric } from "../knitting/pattern/Stitch";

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
  });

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
  });
});
