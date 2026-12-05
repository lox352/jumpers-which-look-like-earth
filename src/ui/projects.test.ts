import { describe, expect, it } from "vitest";
import { defaultName, fromLink, linkOf, pin, unpin, type Project } from "./projects";
import { defaultDesign } from "./state";

describe("a knit", () => {
  it("keeps its yarns pinned, two bits a stitch, and only for a knitting of as many stitches", () => {
    const yarns = Uint8Array.from({ length: 40001 }, (_, i) => (i * 7 + (i >> 5)) % 4);
    const packed = pin(yarns);
    expect(packed.length).toBeLessThan(14000);
    expect(unpin(packed, yarns.length)).toEqual(yarns);
    expect(unpin(packed, yarns.length + 1)).toBeUndefined();
    expect(unpin(undefined, 3)).toBeUndefined();
  });

  it("goes in its link and comes back from it, name and all", () => {
    const design = { ...defaultDesign(), size: "xl", neck: "plain" as const, yarnNames: ["Sea", "Moss", "White", "Camel"] as Project["design"]["yarnNames"] };
    const p: Project = { id: "m3x9k2ab", name: "Grandad's Earth / 2", design, progress: 1234, castOn: 1_800_000_000_000 };
    const back = fromLink(linkOf(p))!;
    expect(back).toEqual({ ...p });
    expect(fromLink("#fitted/m/28x32")).toBeUndefined();
    expect(fromLink("#knit/../0")).toBeUndefined();
  });

  it("is named for its construction and size to start with", () => {
    expect(defaultName(defaultDesign())).toBe("Fitted yoke, M");
  });
});
