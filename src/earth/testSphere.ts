import type { Mat3 } from "./rotation";

/*
 * A test sphere to put in the Earth's place, for seeing how the Earth is laid
 * on the jumper: every place its own colour, so that any patch of knitting
 * says where on the globe it is. As the space site's, on the Earth's
 * latitude and longitude.
 *
 * In the Earth's own frame, so that it turns as the Earth does:
 * - hue follows longitude, once round from red at 0° (Greenwich), through
 *   yellow at 60°E, green at 120°E, blue at 120°W, and back;
 * - lightness follows latitude, from black at the South Pole to white at
 *   the North;
 * - a dark grid every 30° of longitude and of latitude;
 * - the equator and the Greenwich meridian in white, the 90°E meridian
 *   dashed, so that east can be told from west;
 * - each pole a cap 10° across: white in the north, black in the south.
 */

const DEG = Math.PI / 180;
/** Half the width of a grid line, in degrees of arc. */
const LINE = 1.1;

const hsl = (h: number, s: number, l: number): [number, number, number] => {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
};

/** The test sphere's colour, red, green and blue from 0 to 1, at a place on the Earth given as a direction (x to 0°N 0°E, z to the North Pole). */
export const testColour = (x: number, y: number, z: number): [number, number, number] => {
  const lon = ((Math.atan2(y, x) / DEG) + 360) % 360;
  const lat = Math.asin(Math.max(-1, Math.min(1, z))) / DEG;
  if (lat > 80) return [1, 1, 1];
  if (lat < -80) return [0, 0, 0];
  // Distances to the grid, over the ground.
  const toParallel = Math.abs(lat - Math.round(lat / 30) * 30);
  const meridian = Math.round(lon / 30) * 30;
  const toMeridian = Math.abs(lon - meridian) * Math.cos(lat * DEG);
  if ((toParallel < LINE && Math.round(lat / 30) === 0) || (toMeridian < LINE && meridian % 360 === 0)) return [1, 1, 1];
  if (toMeridian < LINE && meridian === 90) return Math.floor((lat + 90) / 6) % 2 ? [1, 1, 1] : [0.08, 0.08, 0.1];
  if (toParallel < LINE * 0.8 || toMeridian < LINE * 0.8) return [0.08, 0.08, 0.1];
  return hsl(lon / 360, 0.85, 0.5 + (0.36 * lat) / 90);
};

/** Each stitch's colour on the test sphere, three numbers a stitch, for directions in the jumper's frame and the Earth turned by m. */
export const testColours = (dir: Float32Array, m: Mat3): Float32Array => {
  const out = new Float32Array(dir.length);
  for (let i = 0; i < dir.length; i += 3) {
    const [x, y, z] = [dir[i], dir[i + 1], dir[i + 2]];
    out.set(testColour(m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z), i);
  }
  return out;
};
