import { polarTail } from "./tail";

/** Each stitch's latitude, in degrees, from which way it looks. */
export const latitudes = (dir: Float32Array): Float32Array => {
  const lat = new Float32Array(dir.length / 3);
  for (let i = 0; i < lat.length; i++) lat[i] = (Math.asin(Math.max(-1, Math.min(1, dir[i * 3 + 2]))) * 180) / Math.PI;
  return lat;
};

/**
 * The fabric laid on the Earth by a map: which way each stitch looks, as the
 * map has it but with every piece's foot stretched on to Antarctica (see
 * tail.ts), and so its latitude. The one step from a map to the stitches'
 * places on the Earth, for the site (useKnit) and for the link maker's bake
 * (share/bake), so that its cards keep to the site's maps: a change to how a
 * jumper is laid belongs here, or before it, and then the shapes are baked
 * again (share/README.md).
 */
export const mapped = <F extends { piece: Uint8Array; round: Int32Array }>(
  fabric: F,
  rib: Int32Array,
  roundsPer10cm: number,
  mapDir: Float32Array,
): F & { dir: Float32Array; lat: Float32Array } => {
  const dir = polarTail({ dir: mapDir, piece: fabric.piece, round: fabric.round }, rib, 10 / roundsPer10cm);
  return { ...fabric, dir, lat: latitudes(dir) };
};
