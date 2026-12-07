import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { escape, PREVIEW, previewTags, withPreview } from "./src/parts";

const site = { site: "https://jumpers.whichlooklike.earth", name: "Jumpers which look like Earth" };
const link = {
  design: "raglan/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/i/rib/even/Sea%20%26%20sky.b.c.d",
  title: 'The Earth over "Here" & <there>',
  about: "A raglan jumper.",
  card: "https://share.whichlooklike.earth/card/raglan/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/i/rib/even.jpg",
};
// The site's own page, its head as the build keeps it: the scripts it adds come after the preview.
const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");

describe("a design's preview, in the site's own page at its address", () => {
  it("gives the design's name, its line, its card and its address", () => {
    const tags = previewTags(link, site);
    expect(tags).toContain('<meta property="og:title" content="The Earth over &quot;Here&quot; &amp; &lt;there&gt;">');
    expect(tags).toContain(`<meta property="og:image" content="${link.card}">`);
    expect(tags).toContain('<meta property="og:image:width" content="1200">');
    expect(tags).toContain(`<meta property="og:url" content="https://jumpers.whichlooklike.earth/${link.design}">`);
    expect(tags).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(tags).not.toContain("<there>");
    expect(escape(`<a href='x'>&</a>`)).toBe("&lt;a href=&#39;x&#39;&gt;&amp;&lt;/a&gt;");
  });

  it("takes the place of the site's own preview, and of nothing else in the page", () => {
    const tagged = withPreview(page, previewTags(link, site));
    expect(tagged).toBeDefined();
    expect(tagged!.startsWith(page.slice(0, page.indexOf(PREVIEW.from) + PREVIEW.from.length))).toBe(true);
    expect(tagged!.endsWith(page.slice(page.indexOf(PREVIEW.to)))).toBe(true);
    // Each tag a preview reads once, the design's: none of the site's own is left.
    for (const tag of ['property="og:title"', 'property="og:description"', 'property="og:url"', 'property="og:image"', 'name="description"', 'name="twitter:card"'])
      expect(tagged!.split(tag), tag).toHaveLength(2);
    expect(tagged).not.toContain("https://jumpers.whichlooklike.earth/card.jpg");
    // The page's own title, which the tab keeps as the design changes on it.
    expect(tagged).toContain("<title>Jumpers which look like Earth</title>");
  });

  it("finds no place for it in a page without both marks, in order, once each", () => {
    const tags = previewTags(link, site);
    expect(withPreview("<!doctype html><html><head></head></html>", tags)).toBeUndefined();
    expect(withPreview(page.replace(PREVIEW.to, ""), tags)).toBeUndefined();
    expect(withPreview(page.replace(PREVIEW.from, ""), tags)).toBeUndefined();
    expect(withPreview(`${PREVIEW.to}${PREVIEW.from}`, tags)).toBeUndefined();
    expect(withPreview(page + PREVIEW.from, tags)).toBeUndefined();
    expect(withPreview(page + PREVIEW.to, tags)).toBeUndefined();
  });

  it("closes nothing in the page, whatever the design's address has in it", () => {
    const odd = previewTags({ ...link, design: `raglan/m/"><script>alert(1)</script>${PREVIEW.to}` }, site);
    expect(odd).not.toContain("<script");
    expect(odd).not.toContain(PREVIEW.to);
    expect(withPreview(page, odd)).toBeDefined();
  });
});
