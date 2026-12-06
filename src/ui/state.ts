import { type Construction, type Direction, type Neck, constructions, defaultTension, sizes } from "../design/grade";
import { type Mat3, decode, encode, facing } from "../earth/rotation";

/** How the Earth is laid on the jumper: see earth/conformal and earth/even (fitted to it as it hangs, the space site's maps), and earth/even's fromPoint (from the chest). */
export type Projection = "conformal" | "radial" | "even";
export const projections: { id: Projection; label: string; about: string }[] = [
  {
    id: "conformal",
    label: "Conformal",
    about:
      "The knitting laid onto the Earth keeping its shapes as it hangs, so every country keeps its shape, only larger or smaller. Each round is close to a line of latitude: the north pole at the neck, the equator halfway down, Antarctica round the hem. Each sleeve shows the Earth beside it, carried on from the side of the body at the same scale, so a place near the side can be on the body and the sleeve.",
  },
  {
    id: "radial",
    label: "From the chest",
    about:
      "Each stitch shows the place in its direction from the middle of the chest, as if the wearer stood at the middle of the Earth. The sleeves hang beside the body, so each shows the same places as the side under it, drawn out down the arm.",
  },
  {
    id: "even",
    label: "Evenly spread",
    about:
      "Equal areas of knitting, as it hangs, hold equal areas of the Earth, as nearly as they can while each patch keeps its shape: countries nearer their true sizes. Each sleeve shows the Earth beside it, carried on from the side of the body, so a place near the side can be on the body and the sleeve.",
  },
];

/** What a conformal map does under each arm, the space site's choice (see earth/fold) - or the site's first conformal map, cut down the sides. */
export type Sleeves = "folded" | "seam" | "sides";
export const sleeveWays: { id: Sleeves; label: string; about: string; conformalOnly?: true }[] = [
  {
    id: "folded",
    label: "Folded, no seam",
    about:
      "Each sleeve's Earth runs out round the outside of the arm and folds back under it, mirrored: no edge anywhere, only two creases where the Earth turns back, and each sleeve shows half as much of the Earth, twice over.",
  },
  {
    id: "seam",
    label: "A seam under the arm",
    about:
      "Each sleeve's Earth runs once round the arm, all of it different, and meets itself down the inside of the arm, where the rounds begin: a seam, the places either side of it far apart, out of sight with the arm down.",
  },
  {
    id: "sides",
    label: "Seams down the sides",
    about:
      "The site's first conformal map, worked out from the knitting round by round: the yoke is the northern hemisphere, the dividing round the equator, the body and each sleeve the southern, Antarctica round every hem and cuff. Each sleeve takes the longitudes over its shoulder, so the Earth is cut down each side of the body and under each sleeve.",
    conformalOnly: true,
  },
];

/** What a design does under the arms as its projection has it: the first map's seams are the conformal map's alone, and the evenly spread one folds instead. */
export const sleevesOf = (d: Pick<Design, "projection" | "sleeves">): Sleeves => (d.sleeves === "sides" && d.projection !== "conformal" ? "folded" : d.sleeves);

/** Everything a design is: what travels in a link, and is kept on the device between visits. */
export interface Design {
  construction: Construction;
  /** The neck's edge: ribbed, or plain from the cast-on. */
  neck: Neck;
  /** Knitted from the neck down, or from the hem and the cuffs up. */
  direction: Direction;
  size: string;
  stitchesPer10cm: number;
  roundsPer10cm: number;
  /** The Earth's turn inside the jumper: see earth/rotation. */
  earth: Mat3;
  /** The four yarns, by what they knit: ocean, land, ice, desert (the globe's order). */
  yarns: [string, string, string, string];
  /** The yarns' names, as chosen. */
  yarnNames: [string, string, string, string];
  /** Kept to Fair Isle's two yarns a round. */
  twoARound: boolean;
  /** The polar sea ice on the map, as well as the ice on land. */
  iceCaps: boolean;
  /** New Zealand on the map, or left off it. */
  newZealand: boolean;
  projection: Projection;
  /** Under each arm, for the fitted maps. */
  sleeves: Sleeves;
}

/** Jamieson's Spindrift: Clyde Blue, Moss, White and Camel. */
export const defaultYarns: Design["yarns"] = ["#526b9b", "#515e36", "#f1f1e7", "#bba080"];
export const defaultYarnNames: Design["yarnNames"] = ["Clyde Blue", "Moss", "White", "Camel"];

export const defaultDesign = (): Design => ({
  construction: "raglan",
  neck: "rib",
  direction: "top-down",
  size: "m",
  stitchesPer10cm: defaultTension.stitchesPer10cm,
  roundsPer10cm: defaultTension.roundsPer10cm,
  // The Earth's axis up the jumper's: a place at the front off the equator would tip the poles off the neck and the hem.
  earth: facing(0, 15),
  yarns: [...defaultYarns],
  yarnNames: [...defaultYarnNames],
  twoARound: false,
  iceCaps: true,
  newZealand: true,
  // The site's first conformal map, cut down the sides.
  projection: "conformal",
  sleeves: "sides",
});

const hex = /^#?[0-9a-f]{6}$/i;

/**
 * A design as a link's hash: #round/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/2/i/rib -
 * then the map's choices: i for the ice caps, x for no New Zealand, s for a seam under each arm rather than a fold (d for the first conformal map's, down the sides), - for none;
 * and the neck, rib or plain, with .up after it for a jumper knitted from the hem up. A link from before the neck was a choice has a ribbed one,
 * and one from before the direction was, knitted from the neck down.
 * Then the projection, left off for the conformal one, which links from before there was a choice have.
 * Last, the yarns' names, where any is not the one its colour has by default (a yarn of a colour of its own is named
 * for it unless named otherwise): each name's letters escaped, dot between, left off with the projection before them
 * written out only where there are names. The link is the only place a design is kept.
 */
export const toHash = (d: Design): string =>
  "#" +
  [
    d.construction,
    d.size,
    `${d.stitchesPer10cm}x${d.roundsPer10cm}`,
    encode(d.earth),
    d.yarns.map((y) => y.replace("#", "")).join("."),
    d.twoARound ? "2" : "4",
    (d.iceCaps ? "i" : "") + (d.newZealand ? "" : "x") + ({ folded: "", seam: "s", sides: "d" } as const)[d.sleeves] || "-",
    d.neck + (d.direction === "bottom-up" ? ".up" : ""),
    ...(d.projection === "conformal" && !named(d) ? [] : [d.projection]),
    ...(named(d) ? [d.yarnNames.map((name) => encodeURIComponent(name).replace(/\./g, "%2E")).join(".")] : []),
  ].join("/");

/** The name each yarn has without being named: the default's, or its colour. */
const ownName = (d: Design, i: number) => (d.yarns[i] === defaultYarns[i] ? defaultYarnNames[i] : d.yarns[i]);
const named = (d: Design) => d.yarnNames.some((name, i) => name !== ownName(d, i));

export const fromHash = (hash: string, base: Design = defaultDesign()): Design => {
  const raw = hash.replace(/^#/, "").split("/");
  const parts = raw.map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });
  const d = { ...base, yarns: [...base.yarns] as Design["yarns"], yarnNames: [...base.yarnNames] as Design["yarnNames"] };
  const [c, s, g, e, y, two, map, neck, projection] = parts;
  if (constructions.some((one) => one.id === c)) d.construction = c as Construction;
  if (sizes.some((one) => one.id === s)) d.size = s;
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
  if (ys.length === 4 && ys.every((one) => hex.test(one))) {
    ys.forEach((one, i) => {
      const value = `#${one.toLowerCase()}`;
      d.yarns[i] = value;
      // Named as its colour is, unless the link names it (below).
      d.yarnNames[i] = value === defaultYarns[i] ? defaultYarnNames[i] : value;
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
  if (projections.some((one) => one.id === projection)) d.projection = projection as Projection;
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

/**
 * What earlier versions of the page kept on the device - the last design, and
 * whether "where you are" had been answered - so that a visit picked up where
 * the last left off. A visit now starts from the link, or fresh: cleared, so
 * that nothing of it lingers.
 */
export const forgetKept = () => {
  try {
    localStorage.removeItem("jumpers-which-look-like-earth:design");
    localStorage.removeItem("jumpers-which-look-like-earth:where");
  } catch {
    // Nothing kept, or nowhere to keep it.
  }
};

/**
 * Places to put at the front, to start from: turned only about the pole, so
 * the North Pole stays at the neck and the South at the hem. Facing a
 * latitude off the equator would tip the poles - 30 degrees north at the front
 * puts Antarctica 30 degrees round onto the back.
 */
export const places: { label: string; lat: number; lon: number }[] = [
  { label: "Africa and Europe", lat: 0, lon: 15 },
  { label: "The Americas", lat: 0, lon: -75 },
  { label: "Asia", lat: 0, lon: 100 },
  { label: "Australia", lat: 0, lon: 135 },
  { label: "The Pacific", lat: 0, lon: -160 },
  { label: "The North Pole", lat: 90, lon: 0 },
];
