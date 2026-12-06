/*
 * The link maker's parts that need nothing of Cloudflare's, so the site's
 * own tests can try them: the page a link opens, and telling the programs
 * that read a link for its preview from the people who follow it.
 */

/** A card is a JPEG this size, as the site draws its own (src/ui/card). */
export const CARD = { width: 1200, height: 630 } as const;

/** Text set in HTML, in an element or an attribute. */
export const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/**
 * Whether a request comes from a program reading the link for its preview -
 * a chat app, a feed, a search engine - by what it calls itself: the names
 * the readers give, and not the apps' own browsers', which open a link a
 * person tapped. Signal reads a link as WhatsApp, iMessage as Facebook's.
 */
export const isReader = (userAgent: string | null): boolean =>
  !!userAgent &&
  /^whatsapp\/|[a-z]bot[/-]|telegrambot|facebookexternalhit|facebot|facebookcatalog|skypeuripreview|google-pagerenderer|cardyb|mastodon|crawler|spider|embedly|iframely|vkshare|kakaotalk-scrap|preview service|qwantify|bitlybot|tumblr|outbrain|nuzzel/i.test(
    userAgent,
  );

export interface Site {
  /** The site the designs are on, with no / at the end. */
  site: string;
  /** Its name, as a link's preview gives it. */
  name: string;
  /** Where the links are, with no / at the end. */
  here: string;
}

export interface Link {
  /** The design, as the site's address has it after the # and as the link has it after the /. */
  design: string;
  title: string;
  about: string;
  /** The card's address. */
  card: string;
}

/**
 * The page a link opens. What reads it for a preview finds the design's
 * name, a line about it and its card, and stays there: only a person, whose
 * browser runs the page's script, is sent on to the design itself, so no
 * program reading for a preview follows the link through to the site's own
 * page and its picture, which is every design's.
 */
export const linkPage = (link: Link, { site, name, here }: Site, sendOn: boolean): string => {
  const to = `${site}/#${link.design}`;
  // In a script, nothing in it can close the script.
  const script = JSON.stringify(to).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<title>${escape(link.title)} · ${escape(name)}</title>
<meta property="og:type" content="website">
<meta property="og:site_name" content="${escape(name)}">
<meta property="og:title" content="${escape(link.title)}">
<meta property="og:description" content="${escape(link.about)}">
<meta property="og:url" content="${escape(`${here}/${link.design}`)}">
<meta property="og:image" content="${escape(link.card)}">
<meta property="og:image:secure_url" content="${escape(link.card)}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="${CARD.width}">
<meta property="og:image:height" content="${CARD.height}">
<meta property="og:image:alt" content="${escape(`${link.title}: the jumper from the front and the back`)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${escape(link.card)}">
<meta name="description" content="${escape(link.about)}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="${escape(`${site}/favicon.svg`)}" type="image/svg+xml">
${sendOn ? `<script>location.replace(${script});</script>\n` : ""}</head>
<body>
<p><a href="${escape(to)}">${escape(link.title)}</a></p>
</body>
</html>
`;
};
