import { describe, expect, it } from "vitest";
import { constructions, defaultTension, knit, sizes } from "./grade";
import { pose } from "../knitting/physics/pose";
import { isFabric } from "../knitting/pattern/Stitch";

describe("every construction in every size", () => {
  for (const { id: construction } of constructions) {
    for (const { id: size } of sizes) {
      it(`knits and poses ${construction} ${size}`, () => {
        const { knitted, counts } = knit({ construction, size, tension: defaultTension });
        const pieces = new Set(knitted.roundPieces);
        expect([...pieces]).toEqual(["yoke", "body", "sleeve-right", "sleeve-left"]);
        // The body's first round has the body's count; each sleeve's first round its top.
        const firstOf = (piece: string) => knitted.rounds[knitted.roundPieces.indexOf(piece)].filter((id) => isFabric(knitted.stitches[id])).length;
        expect(firstOf("body")).toBe(counts.body);
        expect(firstOf("sleeve-right")).toBe(counts.top);
        const { positions } = pose(knitted.knitting);
        expect(positions.every(Number.isFinite)).toBe(true);
      });
    }
  }
});
