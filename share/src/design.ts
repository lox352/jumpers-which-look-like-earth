/*
 * A design from a link: what the site's address has after the # (toHash in
 * src/ui/state), read as the site's own fromHash reads it, but with none of
 * the site's knitting, so the Worker stays small. design.test.ts holds it to
 * the site's: the same design, words and map for every kind of link.
 */
import { decode, encode, facing, type Mat3 } from "../../src/earth/rotation";

export type Construction = "round" | "fitted" | "raglan";
export type Projection = "conformal" | "radial" | "even";
export type Sleeves = "folded" | "seam" | "sides";

export interface Design {
  construction: Construction;
  size: string;
  neck: "rib" | "plain";
  direction: "top-down" | "bottom-up";
  stitchesPer10cm: number;
  roundsPer10cm: number;
  earth: Mat3;
  yarns: [string, string, string, string];
  yarnNames: [string, string, string, string];
  twoARound: boolean;
  iceCaps: boolean;
  newZealand: boolean;
  projection: Projection;
  sleeves: Sleeves;
}

/** As src/design/grade has them. */
export const CONSTRUCTIONS: Record<Construction, string> = { round: "Round yoke", fitted: "Fitted yoke", raglan: "Raglan" };
export const SIZES: Record<string, string> = { xs: "XS", s: "S", m: "M", l: "L", xl: "XL", "2xl": "2XL", "3xl": "3XL", "4xl": "4XL" };
export const TENSION = { stitchesPer10cm: 28, roundsPer10cm: 32 };
/** As src/ui/state has them: Jamieson's Spindrift, Clyde Blue, Moss, White and Camel. */
const YARNS: Design["yarns"] = ["#526b9b", "#515e36", "#f1f1e7", "#bba080"];
const YARN_NAMES: Design["yarnNames"] = ["Clyde Blue", "Moss", "White", "Camel"];

const defaults = (): Design => ({
  construction: "raglan",
  size: "m",
  neck: "rib",
  direction: "top-down",
  ...TENSION,
  earth: facing(0, 15),
  yarns: [...YARNS],
  yarnNames: [...YARN_NAMES],
  twoARound: false,
  iceCaps: true,
  newZealand: true,
  projection: "conformal",
  sleeves: "sides",
});

/** A design from its part of a link, as fromHash reads it: anything missing or not understood is the default's. */
export const readDesign = (text: string): Design => {
  const raw = text.replace(/^#/, "").split("/");
  const parts = raw.map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });
  const d = defaults();
  const [c, s, g, e, y, two, map, neck, projection] = parts;
  if (Object.hasOwn(CONSTRUCTIONS, c ?? "")) d.construction = c as Construction;
  if (Object.hasOwn(SIZES, s ?? "")) d.size = s;
  const gauge = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(g ?? "");
  if (gauge) {
    const st = Number(gauge[1]);
    const rd = Number(gauge[2]);
    if (st >= 14 && st <= 40 && rd >= 14 && rd <= 50) {
      d.stitchesPer10cm = st;
      d.roundsPer10cm = rd;
    }
  }
  const m = e ? decode(e) : undefined;
  if (m) d.earth = m;
  const ys = (y ?? "").split(".");
  if (ys.length === 4 && ys.every((one) => /^#?[0-9a-f]{6}$/i.test(one))) {
    ys.forEach((one, i) => {
      const value = `#${one.toLowerCase()}`;
      d.yarns[i] = value;
      d.yarnNames[i] = value === YARNS[i] ? YARN_NAMES[i] : value;
    });
  }
  if (two === "2") d.twoARound = true;
  if (two === "4") d.twoARound = false;
  // A link from before the map's choices: folded under the arms, as such links were shown when the fold was the default.
  if (map === undefined) d.sleeves = "folded";
  if (map !== undefined && /^(-|i?x?[sd]?)$/.test(map)) {
    d.iceCaps = map.includes("i");
    d.newZealand = !map.includes("x");
    d.sleeves = map.includes("s") ? "seam" : map.includes("d") ? "sides" : "folded";
  }
  const [edge, way] = (neck ?? "").split(".");
  if ((edge === "rib" || edge === "plain") && (way === undefined || way === "up")) {
    d.neck = edge;
    d.direction = way === "up" ? "bottom-up" : "top-down";
  } else if (map !== undefined) {
    d.neck = "rib";
    d.direction = "top-down";
  }
  if (projection === "conformal" || projection === "radial" || projection === "even") d.projection = projection;
  else if (map !== undefined) d.projection = "conformal";
  const names = raw[9]?.split(".");
  if (names?.length === 4)
    names.forEach((one, i) => {
      try {
        const name = decodeURIComponent(one).trim().slice(0, 60);
        if (name) d.yarnNames[i] = name;
      } catch {
        // A name mangled on the way: the yarn keeps the one it has.
      }
    });
  return d;
};

/** Whether an address's path, after its /, is a design's: its construction first, as the site's are (src/ui/address.ts), and wrangler.toml's routes. */
export const isDesignPath = (text: string): boolean => /^(round|fitted|raglan)\//.test(text);

/** Whether a link's path is a design this reads: a design's, and not named at such length as to be more than a link. */
export const looksLikeDesign = (text: string): boolean => text.length <= 1500 && isDesignPath(text);

/** What a link to the design says under it, as the site's cardWords: its name, and a line about it. */
export const words = (d: Design): { title: string; about: string } => {
  const construction = CONSTRUCTIONS[d.construction];
  const size = SIZES[d.size] ?? d.size.toUpperCase();
  const yarns = d.yarnNames.some((name) => !name || name.startsWith("#")) ? "four yarns" : `${d.yarnNames[0]}, ${d.yarnNames[1]}, ${d.yarnNames[2]} and ${d.yarnNames[3]}`;
  const knitted = d.direction === "bottom-up" ? "from the hem up" : "from the neck down";
  return {
    title: `${construction}, ${size}`,
    about: `A ${construction.toLowerCase()} jumper with the whole Earth knitted round it, in ${yarns}: size ${size}, knitted ${knitted}.`,
  };
};

/**
 * Which of a shape's maps the design lays its Earth by, as the site's
 * useKnit chooses: the first conformal map's, cut down the sides; the one
 * from the chest; or a fitted map's, folded or with a seam under each arm.
 */
export const mapOf = (d: Design): string => {
  const sleeves = sleevesOf(d);
  if (d.projection === "conformal" && sleeves === "sides") return "sides";
  if (d.projection === "radial") return "radial";
  return `${d.projection}-${sleeves}`;
};

/** The sleeves as the design's map has them: only the first conformal map is cut down the sides, and the map from the chest has no seams. */
const sleevesOf = (d: Design): Sleeves => (d.projection === "radial" || (d.sleeves === "sides" && d.projection !== "conformal") ? "folded" : d.sleeves);

/**
 * The baked shape a design's card is drawn on: its own construction, size,
 * neck and direction, at the site's own tension. A jumper at any other
 * tension is the same jumper with its stitches a little larger or smaller,
 * which a card cannot show.
 */
export const shapeOf = (d: Design): string => `${d.construction}-${d.size}-${TENSION.stitchesPer10cm}x${TENSION.roundsPer10cm}-${d.neck}-${d.direction}`;

/** Which of the globe's maps the design asks for, as the bake names them. */
export const cellsOf = (d: Design): string => (d.iceCaps ? "i" : "") + (d.newZealand ? "" : "x") || "plain";

/**
 * The design's card, named by all that changes it, as the site's address
 * has them: so a jumper's card is one card, whatever its yarns are called
 * and whatever its tension, and its address has nothing in it a program
 * reading it might escape again.
 */
export const cardOf = (d: Design): string =>
  [
    d.construction,
    d.size,
    `${TENSION.stitchesPer10cm}x${TENSION.roundsPer10cm}`,
    encode(d.earth),
    d.yarns.map((y) => y.slice(1)).join("."),
    d.twoARound ? "2" : "4",
    (d.iceCaps ? "i" : "") + (d.newZealand ? "" : "x") + ({ folded: "", seam: "s", sides: "d" } as const)[sleevesOf(d)] || "-",
    d.neck + (d.direction === "bottom-up" ? ".up" : ""),
    d.projection,
  ].join("/");
