import type { Knitting } from "../knitting/pattern/knitting";
import { isFabric, seen } from "../knitting/pattern/Stitch";

/**
 * The jumper's ribs - the neck's, the hem's and each cuff's - and its purls.
 * Per fabric stitch, by its place in the fabric (`index`, by stitch id):
 * whether it is a purl seen from outside, and which rib it is in, or -1.
 */
export const ribsOf = (knitting: Pick<Knitting, "stitches" | "rounds" | "roundPieces">, index: ArrayLike<number>, n: number) => {
  const { stitches, rounds, roundPieces } = knitting;
  // The ribs: each run of rounds of a piece with purls in them, with the cast-on before one and the bind-off after.
  const purl = new Uint8Array(n);
  const rib = new Int32Array(n).fill(-1);
  const isPurl = (s: number) => {
    const kind = seen(stitches[s]);
    return kind === "p1" || kind === "bindOffPurl";
  };
  const ribbed = rounds.map((round) => round.some((s) => isFabric(stitches[s]) && isPurl(s)));
  let group = -1;
  // The last round with fabric in it, and the rib it was in.
  let last = -1;
  let lastRib = -1;
  rounds.forEach((round, r) => {
    const fab = round.filter((s) => isFabric(stitches[s]));
    fab.forEach((s) => (purl[index[s]] = isPurl(s) ? 1 : 0));
    if (!fab.length) return;
    const castOnBefore = !ribbed[r] && ribbed[r + 1] && roundPieces[r + 1] === roundPieces[r] && fab.every((s) => stitches[s].type === "castOn");
    let at = -1;
    if (ribbed[r] || castOnBefore) {
      if (!(lastRib >= 0 && roundPieces[last] === roundPieces[r])) group++;
      at = group;
      fab.forEach((s) => (rib[index[s]] = at));
    }
    last = r;
    lastRib = at;
  });
  return { purl, rib };
};

/**
 * The holes the neck's and the hem's ribs go round, as points on the globe:
 * the cap above the neck and the cap below the hem, which no stitch covers,
 * spread evenly over it, as thickly as its rib's stitches are over the rib
 * and no thinner than `least` points - so that a rib can take the yarn
 * commonest over it and its hole together (see oneYarnARib). Each point has the rib it belongs to (`group`); `ids` is
 * only there to count them, as `dye` reads a fabric. Cuffs are left to
 * themselves: the map's south is round every hem and cuff, so a cuff has no
 * hole of its own on the globe.
 */
export const ribHoles = (
  fabric: { lat: Float32Array; piece: Uint8Array },
  rib: Int32Array,
  most = 20000,
  least = 256,
): { dir: Float32Array; ids: Int32Array; group: Int32Array } => {
  let groups = 0;
  for (let i = 0; i < rib.length; i++) groups = Math.max(groups, rib[i] + 1);
  const lo = new Float64Array(groups).fill(90);
  const hi = new Float64Array(groups).fill(-90);
  const count = new Int32Array(groups);
  const piece = new Int32Array(groups).fill(-1);
  for (let i = 0; i < rib.length; i++) {
    const g = rib[i];
    if (g < 0) continue;
    lo[g] = Math.min(lo[g], fabric.lat[i]);
    hi[g] = Math.max(hi[g], fabric.lat[i]);
    count[g]++;
    piece[g] = fabric.piece[i];
  }
  const sin = (deg: number) => Math.sin((deg * Math.PI) / 180);
  const dir: number[] = [];
  const group: number[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let g = 0; g < groups; g++) {
    // The yoke's rib is the neck's, its hole above it; the body's is the hem's, its hole below. (Pieces as fabric.ts's PIECES.)
    const north = piece[g] === 0;
    if (!north && piece[g] !== 1) continue;
    const band = Math.abs(sin(hi[g]) - sin(lo[g]));
    const [from, to] = north ? [sin(hi[g]), 1] : [-1, sin(lo[g])];
    if (band <= 0 || to <= from) continue;
    const n = Math.max(least, Math.min(most, Math.round((count[g] * (to - from)) / band)));
    for (let k = 0; k < n; k++) {
      const z = from + ((to - from) * (k + 0.5)) / n;
      const r = Math.sqrt(Math.max(0, 1 - z * z));
      dir.push(r * Math.cos(k * golden), r * Math.sin(k * golden), z);
      group.push(g);
    }
  }
  return { dir: Float32Array.from(dir), ids: new Int32Array(group.length), group: Int32Array.from(group) };
};
