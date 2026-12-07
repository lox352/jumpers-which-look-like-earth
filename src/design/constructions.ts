/**
 * The constructions, by id (grade has the rest of each), and so a design's
 * address: its construction, then the rest of the design (toHash in
 * src/ui/state), after the site's own path. The site tells a design's address
 * by it (src/ui/address), and so do its server while it is worked on
 * (vite.config.ts) and the link maker in front of it (share/), whose routes
 * in share/wrangler.toml are these three, held to them by share/design.test.ts.
 */
export const CONSTRUCTION_IDS = ["round", "fitted", "raglan"] as const;

export type Construction = (typeof CONSTRUCTION_IDS)[number];

/** Whether an address, after the site's own path, is a design's: a construction, then the rest of the design. */
export const isDesignPath = (path: string): boolean => CONSTRUCTION_IDS.some((id) => path.startsWith(`${id}/`));
