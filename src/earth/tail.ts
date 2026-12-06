/** How far up from its last plain round each piece's stretch starts, in centimetres of knitting. */
export const TAIL_CM = 15;
/** How far south each piece's last plain round reaches, in degrees: Antarctica, short of the pole. */
export const TAIL_SOUTH = 80;

/**
 * Antarctica at the foot of every piece, whatever the map. Each piece below
 * the yoke - the body, each sleeve - is left as its map has it down to the
 * latitude of its round `cm` above its last plain round; from there it is
 * stretched south so the last plain round reaches `south` degrees, and the
 * rib past it is squeezed into what is left on the way to the pole. The
 * same rule for every map: it reads only the latitudes the map gives, in the
 * jumper's own frame, and moves each stitch by its latitude alone, so a
 * round that does not lie along a line of latitude bends with the Earth
 * under it rather than tearing.
 *
 * The stretch grows steadily, from none where it starts to the most at the
 * hem: a latitude t of the way from where it starts to the last round's is
 * pushed south by t squared of what it takes to get there, so the latitude
 * runs on down the piece with no kink where the stretch begins. A piece
 * whose last round already reaches `south` is left alone. Longitudes are
 * kept; each direction stays a unit vector.
 */
export const polarTail = (
  fabric: { dir: Float32Array; piece: Uint8Array; round: Int32Array },
  rib: Int32Array,
  rowCm: number,
  { cm = TAIL_CM, south = TAIL_SOUTH }: { cm?: number; south?: number } = {},
): Float32Array => {
  const n = fabric.piece.length;
  const lat = new Float64Array(n);
  for (let i = 0; i < n; i++) lat[i] = Math.asin(Math.max(-1, Math.min(1, fabric.dir[i * 3 + 2])));
  const out = fabric.dir.slice();
  const pole = -Math.PI / 2;
  const goal = (-south * Math.PI) / 180;
  const left = goal - pole;
  // Each piece's plain rounds' mean latitudes.
  const sums = new Map<number, Map<number, [number, number]>>();
  for (let i = 0; i < n; i++) {
    const piece = fabric.piece[i];
    if (piece === 0 || rib[i] >= 0) continue;
    const rounds = sums.get(piece) ?? sums.set(piece, new Map()).get(piece)!;
    const s = rounds.get(fabric.round[i]);
    if (s) {
      s[0] += lat[i];
      s[1]++;
    } else rounds.set(fabric.round[i], [lat[i], 1]);
  }
  // Each piece's stretch: where it starts, where its last round is and how much further south that goes.
  const stretch = new Map<number, { start: number; end: number; by: number }>();
  for (const [piece, rounds] of sums) {
    // From the top down.
    const means = [...rounds.values()].map(([a, c]) => a / c).sort((a, b) => b - a);
    if (means.length < 2) continue;
    const end = means[means.length - 1];
    const start = means[Math.max(0, means.length - 1 - Math.round(cm / rowCm))];
    if (start > end && end > goal) stretch.set(piece, { start, end, by: end - goal });
  }
  for (let i = 0; i < n; i++) {
    const s = stretch.get(fabric.piece[i]);
    if (!s || lat[i] >= s.start) continue;
    // How far from where the stretch starts to the last round. Past it - the rib, and the south of a last round that is not level - on
    // towards the pole, as steeply as the stretch ends but slowing so as never to reach it: the rest of the way squeezed into what is left.
    const t = (s.start - lat[i]) / (s.start - s.end);
    const steep = 1 + (2 * s.by) / (s.start - s.end);
    const l = t <= 1 ? lat[i] - s.by * t * t : goal - left * (1 - Math.exp((-steep * (s.end - lat[i])) / left));
    const k = Math.cos(l) / (Math.cos(lat[i]) || 1e-9);
    out[i * 3] = fabric.dir[i * 3] * k;
    out[i * 3 + 1] = fabric.dir[i * 3 + 1] * k;
    out[i * 3 + 2] = Math.sin(l);
  }
  return out;
};
