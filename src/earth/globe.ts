import text from "./globe.txt?raw";
import { ARCTIC_CIRCLE } from "./latitudes";

export { ARCTIC_CIRCLE };

/**
 * The Earth in the four yarns it is knitted in, a cell to a third of a
 * degree: ocean, land, ice and desert. Built from the hat site's raster by
 * scripts/build-globe.py, a row of runs a line, from 90N and 180W.
 */
export const Yarn = { Ocean: 0, Land: 1, Ice: 2, Desert: 3 } as const;
export type Yarn = (typeof Yarn)[keyof typeof Yarn];

export const yarns: { id: Yarn; key: string; label: string }[] = [
  { id: Yarn.Ocean, key: "ocean", label: "Ocean" },
  { id: Yarn.Land, key: "land", label: "Land" },
  { id: Yarn.Desert, key: "desert", label: "Desert" },
  { id: Yarn.Ice, key: "ice", label: "Ice" },
];

export const WIDTH = 1080;
export const HEIGHT = 540;

export const decodeGlobe = (source: string): Uint8Array => {
  const cells = new Uint8Array(WIDTH * HEIGHT);
  const rows = source.trim().split("\n");
  if (rows.length !== HEIGHT) throw new Error(`the globe has ${rows.length} rows, not ${HEIGHT}`);
  rows.forEach((row, y) => {
    let x = 0;
    for (const [, letter, count] of row.matchAll(/([OLIS])(\d*)/g)) {
      const n = count ? Number(count) : 1;
      cells.fill("OLIS".indexOf(letter), y * WIDTH + x, y * WIDTH + x + n);
      x += n;
    }
    if (x !== WIDTH) throw new Error(`row ${y} of the globe is ${x} cells, not ${WIDTH}`);
  });
  return cells;
};

/**
 * Where the deserts end and the ice begins, the same either side of the
 * equator: 54N crosses England just north of York, 54S Tierra del Fuego,
 * just south of the Strait of Magellan. The raster's own deserts end there in
 * the north - the Kazakh steppe's reach to 54N and no further - and what it
 * has as desert beyond is ice and snow taken for bare ground: in Scotland's
 * mountains, across northern Canada and Siberia, on South Georgia.
 */
export const DESERT_EDGE = 54;
/** South of this, Antarctica and its islands: nothing but ice and sea. */
export const ANTARCTICA = 60;

/**
 * The poles kept as they are knitted. The raster's desert is any bare
 * ground it found, and beyond DESERT_EDGE that is ice: knitted so. Nearer
 * the equator than that there is no ice, the odd cell of it the raster has
 * there - salt flats and dry lakes in the Sahara, Arabia and Utah, the
 * glaciers of Tibet and the Caucasus, Patagonia's ice fields - single
 * stitches of the ice yarn on a desert or a mountain range, each knitted
 * instead in what is round it most. And Antarctica all ice: its dry valleys
 * and bare peaks, and the islands off its peninsula, are.
 */
export const polar = (cells: Uint8Array): Uint8Array => {
  const out = cells.slice();
  for (let y = 0; y < HEIGHT; y++) {
    const lat = 90 - ((y + 0.5) * 180) / HEIGHT;
    for (let x = 0; x < WIDTH; x++) {
      const at = y * WIDTH + x;
      const c = cells[at];
      if (lat < -ANTARCTICA) {
        if (c === Yarn.Land || c === Yarn.Desert) out[at] = Yarn.Ice;
      } else if (Math.abs(lat) >= DESERT_EDGE) {
        if (c === Yarn.Desert) out[at] = Yarn.Ice;
      } else if (c === Yarn.Ice) out[at] = around(cells, x, y);
    }
  }
  return out;
};

/** The commonest yarn but ice round a cell, in the nearest ring of cells that has any. */
const around = (cells: Uint8Array, x: number, y: number): Yarn => {
  for (let r = 1; r < 30; r++) {
    const count = [0, 0, 0, 0];
    for (let dy = -r; dy <= r; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= HEIGHT) continue;
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const c = cells[yy * WIDTH + ((((x + dx) % WIDTH) + WIDTH) % WIDTH)];
        if (c !== Yarn.Ice) count[c]++;
      }
    }
    const best = count.indexOf(Math.max(...count));
    if (count[best] > 0) return best as Yarn;
  }
  return Yarn.Land;
};

let decoded: Uint8Array | undefined;
export const globe = (): Uint8Array => (decoded ??= polar(decodeGlobe(text)));

/** The yarn at a latitude and longitude, in degrees. */
export const yarnAt = (cells: Uint8Array, lat: number, lon: number): Yarn => {
  let y = Math.floor(((90 - lat) / 180) * HEIGHT);
  y = y < 0 ? 0 : y >= HEIGHT ? HEIGHT - 1 : y;
  let x = Math.floor(((lon + 180) / 360) * WIDTH) % WIDTH;
  if (x < 0) x += WIDTH;
  return cells[y * WIDTH + x] as Yarn;
};

/** A table of latitudes by longitude, read between its entries. */
const byLongitude = (table: [number, number][]) => (lon: number) => {
  const i = table.findIndex(([at]) => at >= lon);
  if (i <= 0) return table[0][1];
  const [[a, la], [b, lb]] = [table[i - 1], table[i]];
  return la + ((lon - a) / (b - a)) * (lb - la);
};

/*
 * The sea ice at the poles, roughly where it lies at the end of summer, at
 * its least: the Arctic's pack from the Fram Strait round to the Beaufort
 * Sea, with the channels of the Canadian islands and the current down east
 * Greenland; and round Antarctica, the pack left in the Weddell Sea and
 * along the coast. Drawn by hand from the median extent of recent decades,
 * a few degrees of longitude at a time.
 */
const arcticEdge = byLongitude([
  [-180, 74], [-150, 73], [-120, 72], [-90, 72], [-70, 77], [-40, 72], [-15, 78],
  [0, 80], [20, 81], [45, 81], [70, 80], [100, 79], [130, 77], [160, 75], [180, 74],
]);
const antarcticEdge = byLongitude([
  [-180, -71], [-120, -70], [-60, -65], [-40, -66], [-20, -69], [0, -69], [60, -66], [120, -65], [180, -71],
]);

/** New Zealand, as the hat site leaves it off: a box of sea over it. */
export const isNewZealand = (lat: number, lon: number) => lat > -50 && lat < -34 && lon > 165 && lon < 180;

/** The globe as a design asks for it: with the polar sea ice on it, and with or without New Zealand. */
export const globeWith = (cells: Uint8Array, { iceCaps, newZealand }: { iceCaps: boolean; newZealand: boolean }): Uint8Array => {
  if (!iceCaps && newZealand) return cells;
  const out = cells.slice();
  for (let y = 0; y < HEIGHT; y++) {
    const lat = 90 - ((y + 0.5) * 180) / HEIGHT;
    for (let x = 0; x < WIDTH; x++) {
      const lon = -180 + ((x + 0.5) * 360) / WIDTH;
      const at = y * WIDTH + x;
      if (!newZealand && isNewZealand(lat, lon)) out[at] = Yarn.Ocean;
      else if (iceCaps && out[at] === Yarn.Ocean && (lat > arcticEdge(lon) || lat < antarcticEdge(lon))) out[at] = Yarn.Ice;
    }
  }
  return out;
};
