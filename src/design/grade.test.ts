import { describe, expect, it } from "vitest";
import { constructions, defaultTension, knit, sizes } from "./grade";
import { pose } from "../knitting/physics/pose";
import { isFabric, seen } from "../knitting/pattern/Stitch";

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
    it(`goes from the cast-on straight into the short rows, the yoke as deep: ${construction}`, () => {
      const rib = knit({ construction, size: "m", tension: defaultTension });
      const plain = knit({ construction, size: "m", tension: defaultTension, neck: "plain" });
      const firstRounds = (k: typeof plain.knitted, rounds: number) => k.rounds.slice(0, rounds).flat().map((id) => k.stitches[id]).filter(isFabric);
      // Purls as seen from the right side: the rib's, not the short rows' wrong-side rows.
      const purls = (k: typeof plain.knitted) => firstRounds(k, 16).filter((s) => seen(s) === "p1").length;
      expect(purls(rib.knitted)).toBeGreaterThan(0);
      expect(purls(plain.knitted)).toBe(0);
      // On the main needles from the start, with no change of needles until the hem.
      expect(new Set(firstRounds(plain.knitted, 16).map((s) => s.needles))).toEqual(new Set([3.25]));
      expect(plain.knitted.needleChanges[0]).toBeGreaterThan(plain.knitted.roundPieces.indexOf("body"));
      // The rib's rounds (but a raglan's one placing its markers) are the yoke's: as deep to the underarm.
      const kept = construction === "raglan" ? 1 : 0;
      expect(plain.counts.neckRib).toBe(kept);
      expect(plain.counts.yokeRounds).toBe(rib.counts.yokeRounds + rib.counts.neckRib - kept);
      expect(plain.knitted.roundPieces.indexOf("body")).toBe(rib.knitted.roundPieces.indexOf("body"));
      expect(plain.knitted.rounds.length).toBe(rib.knitted.rounds.length);
    });
  }
});
