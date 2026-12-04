import { describe, expect, it } from "vitest";
import { defaultDesign, fromHash, toHash } from "./state";

describe("a design's link", () => {
  it("keeps the map's choices", () => {
    for (const [iceCaps, newZealand] of [[false, true], [true, true], [false, false], [true, false]]) {
      const d = { ...defaultDesign(), iceCaps, newZealand };
      const back = fromHash(toHash(d));
      expect([back.iceCaps, back.newZealand]).toEqual([iceCaps, newZealand]);
    }
    expect(toHash({ ...defaultDesign(), iceCaps: true, newZealand: false })).toMatch(/\/ix$/);
  });

  it("reads an older link, without them, as the design it came from", () => {
    const base = { ...defaultDesign(), iceCaps: true };
    expect(fromHash("#round/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4", base).iceCaps).toBe(true);
  });
});
