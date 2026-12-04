import { type Construction, type Neck, constructions, defaultTension, sizes } from "../design/grade";
import { type Mat3, decode, encode, facing } from "../earth/rotation";

/** How the Earth is laid on the jumper: see earth/fabric (conformal) and earth/even (from the chest, evenly spread). */
export type Projection = "conformal" | "radial" | "even";
export const projections: { id: Projection; label: string; about: string }[] = [
  {
    id: "conformal",
    label: "Conformal",
    about:
      "Laid on the knitting so that every country keeps its shape, only larger or smaller: the yoke is the northern hemisphere, the body and each sleeve the southern, Antarctica round every hem and cuff. The sleeves take the longitudes over the shoulders.",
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
      "The jumper blown up like a balloon until it fills the globe: every place lands somewhere, once, and equal areas of knitting hold equal areas of the Earth - countries their true sizes, though not their true shapes.",
  },
];

/** Everything a design is: what travels in a link, and is kept on the device between visits. */
export interface Design {
  construction: Construction;
  /** The neck's edge: ribbed, or plain from the cast-on. */
  neck: Neck;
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
}

/** Jamieson's Spindrift: Clyde Blue, Moss, White and Camel. */
export const defaultYarns: Design["yarns"] = ["#526b9b", "#515e36", "#f1f1e7", "#bba080"];
export const defaultYarnNames: Design["yarnNames"] = ["Clyde Blue", "Moss", "White", "Camel"];

export const defaultDesign = (): Design => ({
  // Of the three, the one whose rounds come nearest the room a body needs at
  // each depth of the yoke - its stitches the least stretched or bunched.
  construction: "fitted",
  neck: "rib",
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
  projection: "conformal",
});

const hex = /^#?[0-9a-f]{6}$/i;

/**
 * A design as a link's hash: #round/m/28x32/0,15,0/526b9b.515e36.f1f1e7.bba080/2/i/rib -
 * then the map's choices: i for the ice caps, x for no New Zealand, - for neither;
 * and the neck, rib or plain. A link from before the neck was a choice has a ribbed one.
 * Last, the projection, left off for the conformal one, which links from before there was a choice have.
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
    (d.iceCaps ? "i" : "") + (d.newZealand ? "" : "x") || "-",
    d.neck,
    ...(d.projection === "conformal" ? [] : [d.projection]),
  ].join("/");

export const fromHash = (hash: string, base: Design = defaultDesign()): Design => {
  const parts = decodeURIComponent(hash.replace(/^#/, "")).split("/");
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
      if (value !== d.yarns[i]) d.yarnNames[i] = value;
      d.yarns[i] = value;
    });
  }
  if (two === "2") d.twoARound = true;
  if (two === "4") d.twoARound = false;
  if (map !== undefined && /^(-|i?x?)$/.test(map)) {
    d.iceCaps = map.includes("i");
    d.newZealand = !map.includes("x");
  }
  if (neck === "rib" || neck === "plain") d.neck = neck;
  else if (map !== undefined) d.neck = "rib";
  if (projections.some((one) => one.id === projection)) d.projection = projection as Projection;
  else if (map !== undefined) d.projection = "conformal";
  return d;
};

const KEY = "jumpers-which-look-like-earth:design";
export const saved = (): Design | undefined => {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return undefined;
    const { hash, names } = JSON.parse(raw) as { hash: string; names?: string[] };
    const d = fromHash(hash);
    if (Array.isArray(names) && names.length === 4) d.yarnNames = names.map(String) as Design["yarnNames"];
    return d;
  } catch {
    return undefined;
  }
};
export const save = (d: Design) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ hash: toHash(d), names: d.yarnNames }));
  } catch {
    // Private browsing: the link still has it.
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
