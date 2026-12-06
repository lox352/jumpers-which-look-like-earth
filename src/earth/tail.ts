/**
 * PROTOTYPE. Antarctica at the foot of every piece, whatever the map: each
 * piece below the yoke - the body, each sleeve - left as the map has it down
 * to TAIL_CM above its last plain round, and the rest stretched on to the
 * pole by latitude, the ribs past it held at the pole.
 */
const TAIL_CM = 10;

export const polarTail = (
  fabric: { dir: Float32Array; piece: Uint8Array; round: Int32Array },
  rib: Int32Array,
  rowCm: number,
): Float32Array => {
  const n = fabric.piece.length;
  const lat = new Float64Array(n);
  for (let i = 0; i < n; i++) lat[i] = Math.asin(Math.max(-1, Math.min(1, fabric.dir[i * 3 + 2])));
  const out = fabric.dir.slice();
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
    const from = means[Math.max(0, means.length - 1 - Math.round(TAIL_CM / rowCm))];
    if (from <= end) continue;
    const pole = -Math.PI / 2;
    for (let i = 0; i < n; i++) {
      if (fabric.piece[i] !== piece || lat[i] >= from) continue;
      const t = Math.min(1, (from - lat[i]) / (from - end));
      const l = from + t * (pole - from);
      const c = Math.cos(lat[i]) || 1e-9;
      const k = Math.cos(l) / c;
      out[i * 3] = fabric.dir[i * 3] * k;
      out[i * 3 + 1] = fabric.dir[i * 3 + 1] * k;
      out[i * 3 + 2] = Math.sin(l);
    }
  }
  return out;
};
