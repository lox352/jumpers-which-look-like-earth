/*
 * Links to designs that show the design where they are posted. The design
 * is kept after the # in the site's address, which nothing reading a link
 * for a preview ever sees; so Copy link gives the link maker's link instead
 * (share/): the same design after a / - share.whichlooklike.earth/raglan/m/...
 * - which a chat or a feed reading the link can read, whose preview is the
 * design's card, drawn from the link as it is asked for, and which sends a
 * person straight on to the design here. Nothing is sent anywhere to make
 * it: the link is the design, as the site's own address is. Where there is
 * no link maker - the site run anywhere but at its own address - the link
 * is the site's own, as it was.
 */

/** Where links are made: the site's own link maker, or, while the site is worked on, one named for the purpose. */
const maker = (): string | undefined => {
  const named = import.meta.env.VITE_SHARE as string | undefined;
  if (named) return named;
  return location.hostname === "jumpers.whichlooklike.earth" ? "https://share.whichlooklike.earth" : undefined;
};

/** The longest design the link maker reads (looksLikeDesign in share/src/design.ts): yarns named at length in some scripts are longer. */
const LONGEST = 1500;

/**
 * The link to a design, from its hash (see toHash): the link maker's, or the
 * site's own where there is none, or the design is too long for it.
 */
export const shareLink = (hash: string): string => {
  const origin = maker();
  const design = hash.replace(/^#/, "");
  return origin && design.length <= LONGEST ? `${origin}/${design}` : `${location.origin}${location.pathname}${hash}`;
};
