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
