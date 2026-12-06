/*
 * The link maker's parts that need nothing of Cloudflare's, so the site's
 * own tests can try them: reading a card's size, naming a link, keeping
 * what it is sent to plain words, and the page a link opens. See worker.
 */

/** A card is a JPEG this size: what the site draws (see src/ui/card). */
export const CARD = { width: 1200, height: 630, most: 400_000 } as const;

/**
 * A JPEG's width and height, from its frame header, or undefined if it is
 * not a JPEG. Read without decoding it: the markers are walked from the
 * start to the first frame's.
 */
export const jpegSize = (bytes: Uint8Array): { width: number; height: number } | undefined => {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return undefined;
  let at = 2;
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) return undefined;
    const marker = bytes[at + 1];
    // Padding between markers.
    if (marker === 0xff) {
      at++;
      continue;
    }
    const length = (bytes[at + 2] << 8) | bytes[at + 3];
    // A frame's start, of any kind but the tables and the arithmetic coding's conditioning.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: (bytes[at + 5] << 8) | bytes[at + 6], width: (bytes[at + 7] << 8) | bytes[at + 8] };
    }
    if (length < 2) return undefined;
    at += 2 + length;
  }
  return undefined;
};

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";

/**
 * A link's name: twelve letters and figures from a hash of everything in
 * it, so the same card made twice is one link, and no link can be taken
 * over by another's.
 */
export const linkId = async (words: string[], card: Uint8Array): Promise<string> => {
  const text = new TextEncoder().encode(words.join("\n") + "\n");
  const all = new Uint8Array(text.length + card.length);
  all.set(text);
  all.set(card, text.length);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", all));
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of hash) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5 && out.length < 12) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    if (out.length === 12) break;
  }
  return out;
};

/** The shape of a link's name: see linkId. */
export const LINK = /^[a-z2-7]{12}$/;

/** Words sent to be shown under a link: on one line, nothing hidden in them, and no longer than `most`. */
export const plainWords = (value: unknown, most: number): string | undefined => {
  if (typeof value !== "string") return undefined;
  // eslint-disable-next-line no-control-regex
  const words = value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
  return words.length > 0 && words.length <= most ? words : undefined;
};

/** Text set in HTML, in an element or an attribute. */
export const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export interface Link {
  id: string;
  /** The design, as the site's address has it after the #. */
  design: string;
  title: string;
  about: string;
}

export interface Site {
  /** The site the designs are on, with no / at the end. */
  site: string;
  /** Its name, as a link's preview gives it. */
  name: string;
  /** Where the links are, with no / at the end. */
  here: string;
}

/**
 * The page a link opens. What reads it for a preview - a chat, a feed -
 * finds the design's name, a line about it and its card; a person is sent
 * straight on to the design itself.
 */
export const linkPage = (link: Link, { site, name, here }: Site): string => {
  const to = `${site}/#${link.design}`;
  const card = `${here}/${link.id}.jpg`;
  // In a script, nothing in it can close the script.
  const script = JSON.stringify(to).replace(/</g, "\\u003c");
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(link.title)} · ${escape(name)}</title>
<meta name="description" content="${escape(link.about)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${escape(name)}">
<meta property="og:title" content="${escape(link.title)}">
<meta property="og:description" content="${escape(link.about)}">
<meta property="og:url" content="${escape(`${here}/${link.id}`)}">
<meta property="og:image" content="${escape(card)}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="${CARD.width}">
<meta property="og:image:height" content="${CARD.height}">
<meta property="og:image:alt" content="${escape(`${link.title}: the jumper from the front and the back`)}">
<meta name="twitter:card" content="summary_large_image">
<meta http-equiv="refresh" content="0; url=${escape(to)}">
<script>location.replace(${script});</script>
</head>
<body>
<p><a href="${escape(to)}">${escape(link.title)}</a></p>
</body>
</html>
`;
};
