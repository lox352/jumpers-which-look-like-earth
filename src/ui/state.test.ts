import { describe, expect, it } from "vitest";
import { defaultDesign, fromHash, toHash } from "./state";

describe("a design's link", () => {
  it("keeps the map's choices", () => {
    for (const [iceCaps, newZealand] of [[false, true], [true, true], [false, false], [true, false]]) {
      const d = { ...defaultDesign(), iceCaps, newZealand };
      const back = fromHash(toHash(d));
      expect([back.iceCaps, back.newZealand]).toEqual([iceCaps, newZealand]);
    }
    expect(toHash({ ...defaultDesign(), iceCaps: true, newZealand: false })).toMatch(/\/ix\/rib$/);
  });

  it("keeps the neck", () => {
    for (const neck of ["rib", "plain"] as const) expect(fromHash(toHash({ ...defaultDesign(), neck })).neck).toBe(neck);
    // A link from before the neck was a choice has a ribbed one, whatever was kept on the device.
    expect(fromHash("#round/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/i", { ...defaultDesign(), neck: "plain" }).neck).toBe("rib");
  });

  it("starts fitted, as the yoke nearest a body's shape", () => {
    expect(defaultDesign().construction).toBe("fitted");
    expect(fromHash("#round/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4").construction).toBe("round");
  });

  it("has the ice caps unless asked not to", () => {
    expect(defaultDesign().iceCaps).toBe(true);
    expect(fromHash("#round/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/-").iceCaps).toBe(false);
  });

  it("reads an older link, without them, as the design it came from", () => {
    const base = { ...defaultDesign(), iceCaps: false };
    expect(fromHash("#round/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4", base).iceCaps).toBe(false);
  });

  it("keeps the projection, leaving the conformal one out as older links have it", () => {
    for (const projection of ["conformal", "radial", "even"] as const) expect(fromHash(toHash({ ...defaultDesign(), projection })).projection).toBe(projection);
    expect(toHash(defaultDesign())).toMatch(/\/rib$/);
    expect(fromHash("#round/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/i/rib", { ...defaultDesign(), projection: "even" }).projection).toBe("conformal");
  });
});
