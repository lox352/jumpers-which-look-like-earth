/*
 * The link maker's parts that need nothing of Cloudflare's, so the site's
 * own tests can try them: a design's preview, in the site's own page.
 */

/** A card is a JPEG this size, as the site draws its own (src/ui/card). */
export const CARD = { width: 1200, height: 630 } as const;

/** Text set in HTML, in an element or an attribute. */
export const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export interface Site {
  /** The site the designs are on, with no / at the end. */
  site: string;
  /** Its name, as a link's preview gives it. */
  name: string;
}

export interface Link {
  /** The design, as its address on the site has it after the /. */
  design: string;
  title: string;
  about: string;
  /** The card's address. */
  card: string;
}

/** Where the site's page has its preview - the tags a program reading it for one reads - in its head: see index.html. */
export const PREVIEW = { from: "<!-- preview -->", to: "<!-- end of the preview -->" } as const;

/** A design's preview: its name, a line about it and its card, as tags for the head of the site's page at its address. */
export const previewTags = (link: Link, { site, name }: Site): string =>
  [
    `<meta name="description" content="${escape(link.about)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${escape(name)}">`,
    `<meta property="og:title" content="${escape(link.title)}">`,
    `<meta property="og:description" content="${escape(link.about)}">`,
    `<meta property="og:url" content="${escape(`${site}/${link.design}`)}">`,
    `<meta property="og:image" content="${escape(link.card)}">`,
    `<meta property="og:image:secure_url" content="${escape(link.card)}">`,
    `<meta property="og:image:type" content="image/jpeg">`,
    `<meta property="og:image:width" content="${CARD.width}">`,
    `<meta property="og:image:height" content="${CARD.height}">`,
    `<meta property="og:image:alt" content="${escape(`${link.title}: the jumper from the front`)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:image" content="${escape(link.card)}">`,
  ].join("\n    ");

/**
 * The site's page, with a design's preview in place of the site's own: from
 * the page's mark for its preview to the mark for its end. Undefined where the
 * page has no such marks, in that order, once each.
 */
export const withPreview = (page: string, tags: string): string | undefined => {
  const from = page.indexOf(PREVIEW.from);
  const to = page.indexOf(PREVIEW.to);
  if (from < 0 || to < from || page.indexOf(PREVIEW.from, from + 1) >= 0 || page.indexOf(PREVIEW.to, to + 1) >= 0) return undefined;
  return `${page.slice(0, from + PREVIEW.from.length)}\n    ${tags}\n    ${page.slice(to)}`;
};
