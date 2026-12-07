import { afterEach, describe, expect, it, vi } from "vitest";
import { designIn, designLink, designPageAddress, designPath, hashAddress, isAt, shapeAt, siteRoot } from "./address";
import { defaultDesign, fromHash, toHash } from "./state";

const design = "#raglan/m/28x32/5.03,32.06,-2.03/a96800.3c071b.f1f1e7.bba080/2/i/rib.up/even";

/** The page's address, as a browser has it. */
const at = (url: string) => {
  const u = new URL(url);
  vi.stubGlobal("location", { href: u.href, origin: u.origin, pathname: u.pathname, search: u.search, hash: u.hash });
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the design in an address", () => {
  it("is in its path: the design page's own address, from the site's own path", () => {
    expect(designPath(design)).toBe("/raglan/m/28x32/5.03,32.06,-2.03/a96800.3c071b.f1f1e7.bba080/2/i/rib.up/even");
    expect(designIn({ pathname: designPath(design), hash: "" })).toBe(design);
  });

  it("is after the #, in a link from before or while it is cast on, whatever the path: the last step there", () => {
    expect(designIn({ pathname: "/", hash: design })).toBe(design);
    expect(designIn({ pathname: "/", hash: `#cast-on/${design.slice(1)}` })).toBe(design);
    expect(designIn({ pathname: "/round/l/28x32/0,15,0", hash: design })).toBe(design);
  });

  it("is the path's when what is after the # is not a design: an anchor, or a mark a feed adds", () => {
    for (const hash of ["#top", "#_=_", "#cast-on", "#cast-on/", "#cast-on/top", "#knit", "#cardigan/m"]) {
      expect(designIn({ pathname: designPath(design), hash }), hash).toBe(design);
      expect(designIn({ pathname: "/", hash }), hash).toBeUndefined();
    }
  });

  it("is none at the site's own path, or in a path that is not a design's", () => {
    expect(designIn({ pathname: "/", hash: "" })).toBeUndefined();
    expect(designIn({ pathname: "/index.html", hash: "" })).toBeUndefined();
    expect(designIn({ pathname: "/round", hash: "" })).toBeUndefined();
    expect(designIn({ pathname: "/card.jpg", hash: "" })).toBeUndefined();
  });

  it("is the design itself, from its own address: yarns named at length, in any script, with dots and spaces", () => {
    const d = { ...defaultDesign(), construction: "fitted" as const, size: "2xl", yarnNames: ["Sea & sky", "Moss. Deep", "Ниточка", "藍色"] as [string, string, string, string] };
    // Read as a browser reads it: the path as the address bar has it, then the page's pathname.
    const { pathname } = new URL(designPath(toHash(d)), "https://jumpers.whichlooklike.earth");
    expect(fromHash(designIn({ pathname, hash: "" })!)).toEqual(d);
  });
});

describe("the page's address", () => {
  it("is the design after the site's own path, and while it is cast on, the site's path, then #cast-on/ and the design", () => {
    at("https://jumpers.whichlooklike.earth/round/s/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/is/rib");
    expect(designPageAddress(design, false)).toBe(designPath(design));
    expect(designPageAddress(design, true)).toBe(`/#cast-on/${design.slice(1)}`);
    expect(designLink(design)).toBe(`https://jumpers.whichlooklike.earth${designPath(design)}`);
  });

  it("keeps what is after a ?, the charts' own switches", () => {
    at("https://jumpers.whichlooklike.earth/round/s/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/is/rib?hud");
    expect(designPageAddress(design, false)).toBe(`${designPath(design)}?hud`);
    expect(designPageAddress(design, true)).toBe(`/?hud#cast-on/${design.slice(1)}`);
    expect(hashAddress("#yours")).toBe("/?hud#yours");
    // A link to share is the design alone.
    expect(designLink(design)).toBe(`https://jumpers.whichlooklike.earth${designPath(design)}`);
  });

  it("for a knit, or your knitting, is the site's own path, then the #", () => {
    at("https://jumpers.whichlooklike.earth/raglan/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/is/rib#yours");
    expect(isAt(hashAddress("#yours"))).toBe(false);
    at("https://jumpers.whichlooklike.earth/#yours");
    expect(isAt(hashAddress("#yours"))).toBe(true);
  });

  it("fetches from the site's own path, wherever the page is", () => {
    at("https://jumpers.whichlooklike.earth/raglan/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/is/rib.up");
    expect(siteRoot()).toBe("https://jumpers.whichlooklike.earth/");
    expect(new URL("worn/raglan-m.bin", siteRoot()).href).toBe("https://jumpers.whichlooklike.earth/worn/raglan-m.bin");
  });

  it("asks for a shape by all the shapes' hash, so no cache keeps an old settle from the page", () => {
    at("https://jumpers.whichlooklike.earth/raglan/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/is/rib.up");
    expect(shapeAt("bodies/m.bin").href).toMatch(/^https:\/\/jumpers\.whichlooklike\.earth\/bodies\/m\.bin\?[0-9a-f]{12}$/);
    expect(shapeAt("worn/raglan-m.bin", siteRoot()).search).toBe(shapeAt("bodies/m.bin").search);
  });
});
