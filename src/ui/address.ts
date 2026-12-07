/*
 * The address, where a design is kept. The design page's is the design itself,
 * after the site's own path -
 * jumpers.whichlooklike.earth/raglan/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/4/i/rib
 * - which is also the link to it: a chat or a feed reading it for its preview
 * finds the design's name, a line about it and its card, which the link maker
 * (share/) puts in the site's page there, in front of the site. Copy link gives
 * it, and the address bar has it. Links from before, with the design after a
 * #, still open it, and are written the new way as they do; the link maker's
 * own, at share.whichlooklike.earth, send a person on to it.
 *
 * The site's other pages are after the #, at the site's own path: casting on
 * (#cast-on/ and the design), a knit (#knit/, see projects), your knitting
 * (#yours).
 */

import { isDesignPath } from "../design/constructions";

/** The site's own path, where it is served from: / at its own address (see vite.config.ts). */
export const BASE: string = import.meta.env.BASE_URL;

/** The site's own address, in full, for what is fetched from it - the bodies, the jumpers as they hang - wherever the page is. */
export const siteRoot = (): string => new URL(BASE, location.href).href;

/** A shape the page fetches from the site by name (public/worn, public/bodies), asked for by all the shapes' hash: see vite.config.ts. */
export const shapeAt = (path: string, root: string = siteRoot()): URL => new URL(`${path}?${__SHAPES__}`, root);

/** The design page's address for a design, from its hash (see toHash): the design after the site's own path. */
export const designPath = (hash: string): string => BASE + hash.replace(/^#/, "");

/** The link to a design: its page's address, in full. */
export const designLink = (hash: string): string => location.origin + designPath(hash);

/**
 * The design an address has, as a hash for fromHash: after the # - a link from
 * before, or the design being cast on (#cast-on/ and the design) - or else in
 * its path; or none. Anything else after the # - an anchor, a mark a feed
 * adds - is not the design, which is then the path's.
 */
export const designIn = ({ pathname, hash }: { pathname: string; hash: string }): string | undefined => {
  const after = hash.replace(/^#(cast-on\/)?/, "");
  if (isDesignPath(after)) return `#${after}`;
  const path = pathname.startsWith(BASE) ? pathname.slice(BASE.length) : "";
  return isDesignPath(path) ? `#${path}` : undefined;
};

/**
 * The design page's address: the design after the site's own path; or, while
 * it is cast on, the site's own path, then #cast-on/ and the design. What the
 * address has after a ? (the charts' own switches, say) is kept.
 */
export const designPageAddress = (hash: string, castingOn: boolean): string =>
  castingOn ? `${BASE}${location.search}#cast-on/${hash.replace(/^#/, "")}` : `${designPath(hash)}${location.search}`;

/** A page's address after the #, at the site's own path: a knit's (see projects' linkOf), or your knitting's. What is after a ? is kept. */
export const hashAddress = (hash: string): string => `${BASE}${location.search}${hash}`;

/** Whether the address is this one already. */
export const isAt = (address: string): boolean => location.pathname + location.search + location.hash === address;
