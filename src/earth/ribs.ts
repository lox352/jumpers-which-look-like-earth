import type { Knitting } from "../knitting/pattern/knitting";
import { isFabric, seen } from "../knitting/pattern/Stitch";
import { ARCTIC_CIRCLE } from "./latitudes";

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
 * What the neck's and the hem's ribs take their yarn from, as points on the
 * globe, spread evenly, as thickly as the rib's stitches are over the rib
 * and no thinner than `least` points. The neck's is the Arctic circle's cap
 * - everything within 23.44 degrees of the top, whatever of it the yoke
 * covers - and the neck takes the yarn commonest there and nowhere else
 * (`alone`): the colour of the jumper's own pole. The hem's is the hole below
 * it, which no stitch covers, and it takes the yarn commonest over it and
 * its hole together (see oneYarnARib). Each point has the rib it belongs to
 * (`group`); `ids` is only there to count them, as `dye` reads a fabric.
 * Cuffs are left to themselves: the map's south is round every hem and
 * cuff, so a cuff has no hole of its own on the globe.
 *
 * With `hemAlone`, the hem is the neck's mirror: the Antarctic circle's cap
 * and nothing else - for the evenly spread map, whose hem stops in the
 * Southern Ocean, short of Antarctica, so that the hole below it was mostly
 * sea and the hem blue with the Earth upright.
 */
export const ribHoles = (
  fabric: { lat: Float32Array; piece: Uint8Array },
  rib: Int32Array,
  { hemAlone = false, most = 20000, least = 256 }: { hemAlone?: boolean; most?: number; least?: number } = {},
): { dir: Float32Array; ids: Int32Array; group: Int32Array; alone: Uint8Array } => {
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
  const alone = new Uint8Array(groups);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let g = 0; g < groups; g++) {
    // The yoke's rib is the neck's, its hole above it; the body's is the hem's, its hole below. (Pieces as fabric.ts's PIECES.)
    const north = piece[g] === 0;
    if (!north && piece[g] !== 1) continue;
    const band = Math.abs(sin(hi[g]) - sin(lo[g]));
    const [from, to] = north ? [sin(ARCTIC_CIRCLE), 1] : [-1, hemAlone ? -sin(ARCTIC_CIRCLE) : sin(lo[g])];
    alone[g] = north || hemAlone ? 1 : 0;
    if (band <= 0 || to <= from) continue;
    const n = Math.max(least, Math.min(most, Math.round((count[g] * (to - from)) / band)));
    for (let k = 0; k < n; k++) {
      const z = from + ((to - from) * (k + 0.5)) / n;
      const r = Math.sqrt(Math.max(0, 1 - z * z));
      dir.push(r * Math.cos(k * golden), r * Math.sin(k * golden), z);
      group.push(g);
    }
  }
  return { dir: Float32Array.from(dir), ids: new Int32Array(group.length), group: Int32Array.from(group), alone };
};
