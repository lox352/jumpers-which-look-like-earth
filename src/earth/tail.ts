/**
 * PROTOTYPE. Antarctica at the foot of every piece, whatever the map: each
 * piece below the yoke - the body, each sleeve - left as its map has it down
 * to `cm` above its last plain round, and from there on to the pole by the
 * last plain round, the ribs past it held at the pole. The same rule for
 * every map: it reads only the latitudes the map gives.
 *
 * `smooth`: the stretch grows steadily from none at `cm` up to the most at
 * the hem - each latitude t of the way from where it starts to the hem's
 * pushed south by t squared of what it takes to reach `to` degrees south,
 * the pole or short of it - so the
 * latitude runs on down the jumper with no kink where the stretch begins.
 * Without it, all the stretch at once from `cm` down (a kink there).
 */
export const polarTail = (
  fabric: { dir: Float32Array; piece: Uint8Array; round: Int32Array },
  rib: Int32Array,
  rowCm: number,
  { cm = 10, smooth = false, to = 90 }: { cm?: number; smooth?: boolean; to?: number } = {},
): Float32Array => {
  const n = fabric.piece.length;
  const lat = new Float64Array(n);
  for (let i = 0; i < n; i++) lat[i] = Math.asin(Math.max(-1, Math.min(1, fabric.dir[i * 3 + 2])));
  const out = fabric.dir.slice();
  const pole = -Math.PI / 2;
  // How far south the hem goes, in degrees: the pole, or short of it to show less of Antarctica. A hem already as far south is left alone.
  const south = (-to * Math.PI) / 180;
  for (const piece of [1, 2, 3]) {
    // Its plain rounds, from the top down by their mean latitude.
    const sum = new Map<number, [number, number]>();
    for (let i = 0; i < n; i++) {
      if (fabric.piece[i] !== piece || rib[i] >= 0) continue;
      const s = sum.get(fabric.round[i]) ?? [0, 0];
      sum.set(fabric.round[i], [s[0] + lat[i], s[1] + 1]);
    }
    const means = [...sum.values()].map(([a, c]) => a / c).sort((a, b) => b - a);
    if (means.length < 2) continue;
    const end = means[means.length - 1];
    const from = means[Math.max(0, means.length - 1 - Math.round(cm / rowCm))];
    if (from <= end || (smooth && end <= south)) continue;
    for (let i = 0; i < n; i++) {
      if (fabric.piece[i] !== piece || lat[i] >= from) continue;
      const t = Math.min(1, (from - lat[i]) / (from - end));
      const l = smooth ? Math.max(pole, lat[i] - (end - south) * t * t) : from + t * (pole - from);
      const k = Math.cos(l) / (Math.cos(lat[i]) || 1e-9);
      out[i * 3] = fabric.dir[i * 3] * k;
      out[i * 3 + 1] = fabric.dir[i * 3 + 1] * k;
      out[i * 3 + 2] = Math.sin(l);
    }
  }
  return out;
};
