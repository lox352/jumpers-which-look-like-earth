import { describe, expect, it } from "vitest";
import { testColour, testColours } from "./testSphere";
import { facing, identity, toVector } from "./rotation";

const at = (lat: number, lon: number) => testColour(...toVector(lat, lon));

describe("the test sphere", () => {
  it("is white in the north, black in the south, and lines the equator and Greenwich in white", () => {
    expect(at(85, 40)).toEqual([1, 1, 1]);
    expect(at(-85, 40)).toEqual([0, 0, 0]);
    expect(at(0, 45)).toEqual([1, 1, 1]);
    expect(at(45, 0)).toEqual([1, 1, 1]);
  });

  it("goes red, green, blue round the world, lighter to the north", () => {
    const [r, g, b] = at(15, 15);
    expect(r).toBeGreaterThan(Math.max(g, b));
    const [r2, g2, b2] = at(15, 135);
    expect(g2).toBeGreaterThan(Math.max(r2, b2));
    const [r3, g3, b3] = at(15, -105);
    expect(b3).toBeGreaterThan(Math.max(r3, g3));
    expect(at(45, 15).reduce((a, c) => a + c)).toBeGreaterThan(at(-45, 15).reduce((a, c) => a + c));
  });

  it("turns with the Earth", () => {
    const dir = Float32Array.from(toVector(15, 0));
    // With the Earth turned to put 135E at the front, the front stitch is green.
    const [r, g, b] = testColours(dir, facing(0, 135));
    expect(g).toBeGreaterThan(Math.max(r, b));
    expect(Array.from(testColours(dir, identity()))).toEqual(at(15, 0).map((v) => Math.fround(v)));
  });
});
