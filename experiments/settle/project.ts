import type { Knitting } from "../../src/knitting/pattern/knitting";
import { isFabric } from "../../src/knitting/pattern/Stitch";
import { fabricOf } from "../../src/earth/fabric";

/**
 * Three ways to say where on the globe each stitch is, each a direction in
 * the jumper's frame (x the front, y the wearer's left, z up) by stitch id:
 *
 * - knitted: the site's own, laid on the fabric (src/earth/fabric.ts), the
 *   same however the jumper is held;
 * - radial: from the jumper as it hangs on the body, the direction of each
 *   stitch from one point inside it, on the trunk's middle level with the
 *   underarms - the hat's way, on a whole jumper;
 * - hybrid: radial above the underarms, as the hat's crown is; below them a
 *   cylinder round the same upright line, as the hat's sides are - longitude
 *   the way round it, the sine of latitude falling evenly with the height
 *   from the underarms to the hem (a Lambert cylinder), the cuffs that hang
 *   lower than the hem kept at the pole.
 */
export type Projection = "knitted" | "radial" | "hybrid";
export const projections: Projection[] = ["knitted", "radial", "hybrid"];

export const directions = (k: Knitting, worn: Float32Array, how: Projection): Float32Array => {
  const { stitches, rounds, roundPieces } = k;
  const out = new Float32Array(stitches.length * 3);
  if (how === "knitted") {
    const f = fabricOf(k);
    f.ids.forEach((id, i) => out.set(f.dir.subarray(i * 3, i * 3 + 3), id * 3));
    return out;
  }
  const divide = rounds[roundPieces.indexOf("body")].filter((id) => isFabric(stitches[id]));
  const c = [0, 0, 0];
  for (const id of divide) for (let a = 0; a < 3; a++) c[a] += worn[id * 3 + a] / divide.length;
  const hem = rounds[roundPieces.lastIndexOf("body")].filter((id) => isFabric(stitches[id]));
  const hemY = hem.reduce((s, id) => s + worn[id * 3 + 1], 0) / hem.length;
  const depth = c[1] - hemY;
  rounds.forEach((round, r) => {
    const below = roundPieces[r] !== "yoke";
    for (const id of round) {
      if (!isFabric(stitches[id])) continue;
      // World: x the wearer's left, y up, z the front.
      const wx = worn[id * 3] - c[0];
      const wy = worn[id * 3 + 1] - c[1];
      const wz = worn[id * 3 + 2] - c[2];
      let x: number, y: number, z: number;
      if (how === "hybrid" && below) {
        const lon = Math.atan2(wx, wz);
        const s = Math.max(-1, Math.min(0, wy / depth));
        const lat = Math.asin(s);
        x = Math.cos(lat) * Math.cos(lon);
        y = Math.cos(lat) * Math.sin(lon);
        z = Math.sin(lat);
      } else {
        const l = Math.hypot(wx, wy, wz) || 1;
        [x, y, z] = [wz / l, wx / l, wy / l];
      }
      out[id * 3] = x;
      out[id * 3 + 1] = y;
      out[id * 3 + 2] = z;
    }
  });
  return out;
};
