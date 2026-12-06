import { describe, expect, it } from "vitest";
import { type Design, defaultDesign, fromHash, sleevesOf, toHash } from "./state";

describe("a design's link", () => {
  it("keeps the map's choices", () => {
    for (const [iceCaps, newZealand] of [[false, true], [true, true], [false, false], [true, false]]) {
      const d = { ...defaultDesign(), iceCaps, newZealand };
      const back = fromHash(toHash(d));
      expect([back.iceCaps, back.newZealand]).toEqual([iceCaps, newZealand]);
    }
    expect(toHash({ ...defaultDesign(), iceCaps: true, newZealand: false, sleeves: "folded" })).toMatch(/\/ix\/rib$/);
  });

  it("keeps the neck", () => {
    for (const neck of ["rib", "plain"] as const) expect(fromHash(toHash({ ...defaultDesign(), neck })).neck).toBe(neck);
    // A link from before the neck was a choice has a ribbed one, whatever was kept on the device.
    expect(fromHash("#round/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/i", { ...defaultDesign(), neck: "plain" }).neck).toBe("rib");
  });

  it("keeps which way it is knitted, after the neck: from the neck down unless the link says .up", () => {
    expect(defaultDesign().direction).toBe("top-down");
    for (const neck of ["rib", "plain"] as const)
      for (const direction of ["top-down", "bottom-up"] as const) {
        const back = fromHash(toHash({ ...defaultDesign(), neck, direction }));
        expect([back.neck, back.direction]).toEqual([neck, direction]);
      }
    expect(toHash({ ...defaultDesign(), neck: "plain", direction: "bottom-up" })).toMatch(/\/plain\.up$/);
    expect(toHash(defaultDesign())).toMatch(/\/rib$/);
    // A link from before the choice is knitted from the neck, whatever the design it is opened over.
    expect(fromHash("#round/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/i/rib", { ...defaultDesign(), direction: "bottom-up" }).direction).toBe("top-down");
    expect(fromHash("#round/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/i", { ...defaultDesign(), direction: "bottom-up" }).direction).toBe("top-down");
    // And one it cannot read, as one from before the neck was a choice: ribbed, from the neck.
    const unread = fromHash("#round/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/i/rib.down", { ...defaultDesign(), neck: "plain", direction: "bottom-up" });
    expect([unread.neck, unread.direction]).toEqual(["rib", "top-down"]);
  });

  it("starts as a raglan, the Earth's seams down the sides", () => {
    expect(defaultDesign().construction).toBe("raglan");
    expect(defaultDesign().sleeves).toBe("sides");
    expect(toHash(defaultDesign())).toBe("#raglan/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/id/rib");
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

  it("keeps what is under the arms: folded unless the link says otherwise, the first map's seams for the conformal map alone", () => {
    for (const sleeves of ["folded", "seam", "sides"] as const)
      for (const [iceCaps, newZealand] of [[true, true], [false, false]]) {
        const back = fromHash(toHash({ ...defaultDesign(), sleeves, iceCaps, newZealand }));
        expect([back.sleeves, back.iceCaps, back.newZealand]).toEqual([sleeves, iceCaps, newZealand]);
      }
    expect(toHash({ ...defaultDesign(), sleeves: "sides" })).toMatch(/\/id\/rib$/);
    // A link from before the choice folds them.
    expect(fromHash("#round/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/i/rib", { ...defaultDesign(), sleeves: "seam" }).sleeves).toBe("folded");
    // And one from before the map's choices at all, whatever the default.
    expect(fromHash("#round/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4").sleeves).toBe("folded");
    expect(sleevesOf({ projection: "even", sleeves: "sides" })).toBe("folded");
    expect(sleevesOf({ projection: "conformal", sleeves: "sides" })).toBe("sides");
  });

  it("keeps the yarns' names, only where they are not the ones their colours have", () => {
    expect(toHash(defaultDesign())).not.toMatch(/Clyde/);
    const d = { ...defaultDesign(), yarns: ["#526b9b", "#2e5a1c", "#f1f1e7", "#bba080"] as Design["yarns"] };
    // A colour of its own, named for it: nothing to add.
    const own = { ...d, yarnNames: ["Clyde Blue", "#2e5a1c", "White", "Camel"] as Design["yarnNames"] };
    expect(toHash(own)).toMatch(/\/rib$/);
    expect(fromHash(toHash(own)).yarnNames).toEqual(own.yarnNames);
    // Named by the knitter, with letters a link must escape.
    const mine = { ...d, yarnNames: ["Clyde Blue", "Moss / Lichen 2.0", "White", "Camel"] as Design["yarnNames"] };
    const back = fromHash(toHash(mine));
    expect(back.yarnNames).toEqual(mine.yarnNames);
    expect(back.yarns).toEqual(mine.yarns);
    expect(back.projection).toBe("conformal");
    // From a design whose names were its own, a link without names gives each yarn its colour's.
    expect(fromHash(toHash(defaultDesign()), mine).yarnNames).toEqual(defaultDesign().yarnNames);
  });
});
