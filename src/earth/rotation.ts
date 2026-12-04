/**
 * How the Earth is turned inside the jumper.
 *
 * Every stitch has a direction of its own in the jumper's frame (see
 * fabric.ts): x towards the middle of the front, z up through the neck, y
 * towards the wearer's left. The Earth's orientation is one rotation, M,
 * taking that frame to the Earth's - x through 0N 0E, z through the North
 * Pole - so the point of the Earth under a stitch is M times its direction.
 * Turning the globe is multiplying M; nothing about the knitting changes.
 */

/** A 3x3 rotation, row by row. */
export type Mat3 = [number, number, number, number, number, number, number, number, number];
export type Vec3 = [number, number, number];

const D = Math.PI / 180;

export const identity = (): Mat3 => [1, 0, 0, 0, 1, 0, 0, 0, 1];

export const multiply = (a: Mat3, b: Mat3): Mat3 => {
  const out = new Array(9).fill(0) as Mat3;
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) out[r * 3 + c] += a[r * 3 + k] * b[k * 3 + c];
  return out;
};

export const transpose = (m: Mat3): Mat3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

export const apply = (m: Mat3, v: Vec3): Vec3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];

/** A rotation by `angle` radians about a unit axis. */
export const axisAngle = (axis: Vec3, angle: number): Mat3 => {
  const [x, y, z] = axis;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
};

/**
 * A one-finger turn, in the jumper's frame: the Earth spun about its own
 * axis, its poles kept where they are. `right`, `up` and `toward` are the
 * screen's directions in the jumper's frame, `dx` and `dy` a drag in pixels
 * (down the screen positive) at `perPixel` radians each - turned freely,
 * about the axis square to the drag - and only the part of that about the
 * poles is kept. With a pole facing the viewer, a drag across the screen
 * hardly turns the Earth about it, so `around`, the drag's own turn about the
 * middle of the view (clockwise positive), turns it as far as the pole faces
 * the viewer.
 */
export const aboutPoles = (
  earth: Mat3,
  view: { right: Vec3; up: Vec3; toward: Vec3 },
  dx: number,
  dy: number,
  perPixel: number,
  around: number,
): Mat3 => {
  const pole: Vec3 = [earth[6], earth[7], earth[8]];
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const facing = dot(pole, view.toward);
  const angle = perPixel * (dy * dot(view.right, pole) + dx * dot(view.up, pole)) - around * facing * Math.abs(facing);
  return axisAngle(pole, angle);
};

export const toVector = (latDeg: number, lonDeg: number): Vec3 => {
  const lat = latDeg * D;
  const lon = lonDeg * D;
  return [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
};

export const toLatLon = (v: Vec3): { lat: number; lon: number } => ({
  lat: Math.asin(Math.max(-1, Math.min(1, v[2]))) / D,
  lon: Math.atan2(v[1], v[0]) / D,
});

/**
 * The Earth turned so that a place faces the middle of the front, with north
 * up the jumper - and then turned about the front by `tilt` degrees, a
 * clockwise turn as the front is looked at. The hat's own way of saying
 * where the Earth goes.
 */
export const facing = (lat: number, lon: number, tilt = 0): Mat3 => {
  // About the front, by the tilt; then up by the latitude, about the jumper's side; then round by the longitude, about the pole.
  const tiltM = axisAngle([1, 0, 0], tilt * D);
  const latM = axisAngle([0, 1, 0], -lat * D);
  const lonM = axisAngle([0, 0, 1], lon * D);
  return multiply(lonM, multiply(latM, tiltM));
};

/** What faces the middle of the front, and how far north is turned from straight up the jumper, clockwise. */
export const describe = (m: Mat3): { lat: number; lon: number; tilt: number } => {
  const front = apply(m, [1, 0, 0]);
  const { lat, lon } = toLatLon(front);
  // Undo the latitude and longitude, and what is left is the turn about the front.
  const rest = multiply(transpose(multiply(axisAngle([0, 0, 1], lon * D), axisAngle([0, 1, 0], -lat * D))), m);
  const tilt = Math.atan2(rest[7], rest[8]) / D;
  return { lat, lon, tilt };
};

/** Keeps a rotation a rotation as it is multiplied again and again: Gram-Schmidt on its columns. */
export const orthonormalise = (m: Mat3): Mat3 => {
  const col = (i: number): Vec3 => [m[i], m[3 + i], m[6 + i]];
  const norm = (v: Vec3): Vec3 => {
    const l = Math.hypot(...v) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const a = norm(col(0));
  let b = col(1);
  const ab = dot(a, b);
  b = norm([b[0] - ab * a[0], b[1] - ab * a[1], b[2] - ab * a[2]]);
  const c: Vec3 = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  return [a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]];
};

/**
 * The Earth turned further, by a rotation given in the jumper's frame: a
 * stitch that was over Earth point e is now over the point the turn carried
 * there from. See the note at the top.
 */
export const turned = (m: Mat3, turnInJumper: Mat3): Mat3 => orthonormalise(multiply(m, transpose(turnInJumper)));

/** The jumper's frame, from three.js's: there y is up and z towards the front, so the wearer's left is +x. */
export const fromWorld = (v: Vec3): Vec3 => [v[2], v[0], v[1]];
export const toWorld = (v: Vec3): Vec3 => [v[1], v[2], v[0]];

/** As a short string for a link, and back: the place at the front and the tilt, to a hundredth of a degree. */
export const encode = (m: Mat3): string => {
  const { lat, lon, tilt } = describe(m);
  return [lat, lon, tilt].map((n) => (Math.round(n * 100) / 100).toString()).join(",");
};
export const decode = (s: string): Mat3 | undefined => {
  const parts = s.split(",").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return undefined;
  return facing(parts[0], parts[1], parts[2]);
};
