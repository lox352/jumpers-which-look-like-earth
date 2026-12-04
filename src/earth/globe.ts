import text from "./globe.txt?raw";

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

let decoded: Uint8Array | undefined;
export const globe = (): Uint8Array => (decoded ??= decodeGlobe(text));

/** The yarn at a latitude and longitude, in degrees. */
export const yarnAt = (cells: Uint8Array, lat: number, lon: number): Yarn => {
  let y = Math.floor(((90 - lat) / 180) * HEIGHT);
  y = y < 0 ? 0 : y >= HEIGHT ? HEIGHT - 1 : y;
  let x = Math.floor(((lon + 180) / 360) * WIDTH) % WIDTH;
  if (x < 0) x += WIDTH;
  return cells[y * WIDTH + x] as Yarn;
};
