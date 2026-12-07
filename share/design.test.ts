import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CONSTRUCTION_IDS } from "../src/design/constructions";
import { constructions, defaultTension, sizes } from "../src/design/grade";
import { cardWords } from "../src/ui/card";
import { type Design as SiteDesign, defaultDesign, fromHash, sleevesOf, toHash } from "../src/ui/state";
import { facing } from "../src/earth/rotation";
import common from "./data/common.json";
import { CONSTRUCTIONS, SIZES, TENSION, cardOf, cellsOf, looksLikeDesign, mapOf, readDesign, shapeOf, words, type Design } from "./src/design";

/** Designs of every kind a link can hold: each choice in turn, over the default and over one unlike it. */
const designs = (): SiteDesign[] => {
  const other: SiteDesign = {
    ...defaultDesign(),
    construction: "raglan",
    size: "2xl",
    neck: "plain",
    direction: "bottom-up",
    stitchesPer10cm: 22.5,
    roundsPer10cm: 30,
    earth: facing(-33.87, 151.21, 12.5),
    yarns: ["#1c2140", "#e8d5a4", "#ffffff", "#000000"],
    twoARound: true,
    iceCaps: false,
    newZealand: false,
    projection: "even",
    sleeves: "seam",
  };
  const out: SiteDesign[] = [];
  for (const base of [defaultDesign(), other]) {
    out.push(base);
    for (const { id } of constructions) out.push({ ...base, construction: id });
    for (const { id } of sizes) out.push({ ...base, size: id });
    for (const neck of ["rib", "plain"] as const)
      for (const direction of ["top-down", "bottom-up"] as const) out.push({ ...base, neck, direction });
    for (const projection of ["conformal", "radial", "even"] as const)
      for (const sleeves of ["folded", "seam", "sides"] as const) out.push({ ...base, projection, sleeves });
    for (const iceCaps of [false, true]) for (const newZealand of [false, true]) out.push({ ...base, iceCaps, newZealand });
    out.push({ ...base, twoARound: !base.twoARound });
    out.push({ ...base, yarnNames: ["Deep sea", "Peat.2", "Snow & ice", "Sand/dune"] });
    out.push({ ...base, yarns: ["#526b9b", "#123456", "#f1f1e7", "#abcdef"], yarnNames: ["Clyde Blue", "#123456", "White", "#abcdef"] });
  }
  return out;
};

/** The Worker's design and the site's, field by field. */
const same = (mine: Design, site: SiteDesign) => {
  expect(mine).toEqual({ ...site, earth: mine.earth });
  mine.earth.forEach((v, i) => expect(v).toBeCloseTo(site.earth[i], 12));
};

/** Which of a jumper's maps the site lays its Earth by (src/ui/useKnit). */
const siteMap = (d: SiteDesign) => {
  const sleeves = sleevesOf(d);
  if (d.projection === "conformal" && sleeves === "sides") return "sides";
  if (d.projection === "radial") return "radial";
  return `${d.projection}-${sleeves}`;
};

describe("the link maker's designs", () => {
  it("knows the site's constructions, sizes and tension", () => {
    expect(constructions.map((c) => c.id)).toEqual([...CONSTRUCTION_IDS]);
    expect(Object.entries(CONSTRUCTIONS)).toEqual(constructions.map((c) => [c.id, c.label]));
    expect(Object.entries(SIZES)).toEqual(sizes.map((s) => [s.id, s.label]));
    expect(TENSION).toEqual({ stitchesPer10cm: defaultTension.stitchesPer10cm, roundsPer10cm: defaultTension.roundsPer10cm });
  });

  it("reads every kind of link as the site does", () => {
    for (const d of designs()) {
      const hash = toHash(d);
      expect(looksLikeDesign(hash.slice(1))).toBe(true);
      same(readDesign(hash.slice(1)), fromHash(hash));
    }
  });

  it("reads old links, and ones it cannot make sense of, as the site does", () => {
    for (const link of [
      "round/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4",
      "round/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/2/ixs",
      "fitted/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/i/rib",
      "raglan/xs/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/i/rib.down",
      "raglan/9xl/99x99/nonsense/526b9b.515e36/7/q/knot/sideways/a.b",
      "fitted/constructor/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/i/rib",
      "fitted/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/i/rib/even/%E0%A4%A.b.c.d",
      "round/s/16.5x20/89.99,-179.99,359/AABBCC.ddeeff.001122.334455/2/-/plain.up/radial/One.Two.Three.Four",
    ])
      same(readDesign(link), fromHash(`#${link}`));
  });

  it("says what the site's card says under it", () => {
    for (const d of designs()) expect(words(readDesign(toHash(d).slice(1)))).toEqual(cardWords(d));
  });

  it("lays the Earth by the map the site does", () => {
    for (const d of designs()) expect(mapOf(readDesign(toHash(d).slice(1)))).toBe(siteMap(d));
  });

  it("draws every jumper on a shape that was baked, at the site's tension", () => {
    const baked = new Set(common.shapes);
    for (const d of designs()) expect(baked.has(shapeOf(readDesign(toHash(d).slice(1))))).toBe(true);
    expect(baked.size).toBe(constructions.length * sizes.length * 2 * 2);
    expect(shapeOf(readDesign(toHash(defaultDesign()).slice(1)))).toBe("raglan-m-28x32-rib-top-down");
  });

  it("names a card by all that changes it, and nothing else", () => {
    for (const d of designs()) {
      const key = cardOf(readDesign(toHash(d).slice(1)));
      expect(looksLikeDesign(key)).toBe(true);
      expect(key).toMatch(/^[a-z0-9/.,x-]+$/);
      // The same card for the jumper's yarns named or not, and at any tension.
      expect(cardOf(readDesign(toHash({ ...d, yarnNames: ["A", "B", "C", "D"], stitchesPer10cm: 20, roundsPer10cm: 24 }).slice(1)))).toBe(key);
      // And read back, the same jumper: its shape, map, Earth and yarns.
      const back = readDesign(key);
      const site = fromHash(toHash(d));
      expect([shapeOf(back), mapOf(back), cellsOf(back), back.yarns, back.twoARound]).toEqual([
        shapeOf({ ...site, ...TENSION }),
        siteMap(site),
        cellsOf(readDesign(toHash(d).slice(1))),
        site.yarns,
        site.twoARound,
      ]);
      back.earth.forEach((v, i) => expect(v).toBeCloseTo(site.earth[i], 3));
    }
    // Anything else in it changes it.
    const base = readDesign(toHash(defaultDesign()).slice(1));
    const keys = new Set(
      [
        base,
        { ...base, construction: "round" as const },
        { ...base, size: "l" },
        { ...base, neck: "plain" as const },
        { ...base, direction: "bottom-up" as const },
        { ...base, earth: facing(10, 15) },
        { ...base, yarns: ["#526b9b", "#515e36", "#f1f1e7", "#bba081"] as Design["yarns"] },
        { ...base, twoARound: true },
        { ...base, iceCaps: false },
        { ...base, newZealand: false },
        { ...base, projection: "even" as const },
        { ...base, sleeves: "seam" as const },
      ].map(cardOf),
    );
    expect(keys.size).toBe(12);
  });

  it("takes only a construction's links for designs", () => {
    expect(looksLikeDesign("raglan/m")).toBe(true);
    expect(looksLikeDesign("cardigan/m/28x32")).toBe(false);
    expect(looksLikeDesign("favicon.ico")).toBe(false);
    expect(looksLikeDesign(`raglan/${"a".repeat(1500)}`)).toBe(false);
  });

  it("is in front of the site at each construction's addresses there, and nowhere else of it", () => {
    const toml = readFileSync(new URL("wrangler.toml", import.meta.url), "utf8");
    const site = /^SITE = "https:\/\/([^"]+)"$/m.exec(toml)![1];
    const routes = [...toml.matchAll(/\{ pattern = "([^"]+)", zone_name = "[^"]+" \}/g)].map((m) => m[1]);
    expect(routes).toEqual(CONSTRUCTION_IDS.map((id) => `${site}/${id}/*`));
  });
});
