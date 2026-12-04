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

describe("a plain neck", () => {
  for (const { id: construction } of constructions) {
    it(`is knitted from the cast-on, the rest as ribbed: ${construction}`, () => {
      const ribbed = knit({ construction, size: "m", tension: defaultTension }).knitted;
      const plain = knit({ construction, size: "m", tension: defaultTension, neck: "plain" }).knitted;
      const firstRounds = (k: typeof plain, rounds: number) => k.rounds.slice(0, rounds).flat().map((id) => k.stitches[id]).filter(isFabric);
      const rib = (k: typeof plain) => firstRounds(k, 8).filter((s) => s.type === "p1").length;
      expect(rib(ribbed)).toBeGreaterThan(0);
      expect(rib(plain)).toBe(0);
      // On the main needles from the start, with no change of needles until the hem.
      expect(new Set(firstRounds(plain, 8).map((s) => s.needles))).toEqual(new Set([3.25]));
      expect(plain.needleChanges[0]).toBeGreaterThan(plain.roundPieces.indexOf("body"));
      // Every other stitch as the ribbed neck's: only the change of needles is gone.
      expect(plain.stitches.filter(isFabric).length).toBe(ribbed.stitches.filter(isFabric).length);
      expect(plain.rounds.length).toBe(ribbed.rounds.length);
    });
  }
});
