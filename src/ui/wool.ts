import type { Knitted } from "./knitted";

/** Jamieson's Spindrift, the default yarns: 105m to a 25g ball. */
export const METRES_A_BALL = 105;

/**
 * How much of each yarn a jumper takes, in metres: each of its stitches a
 * loop of yarn, and, behind every stitch of a round in another yarn, the
 * float of each yarn the round is also worked in. A loop's length is
 * Munden's, from the tension: a plain knitted loop of length l relaxes to
 * about 3.8/l stitches and 5/l rows a centimetre - so l from the stitches
 * and from the rounds, the mean of the two. Then a tenth more, for the
 * swatch, the ends and the joins. Near enough to buy wool by, not to the
 * metre: a knitter's own tension and floats vary more than this does.
 */
export const woolFor = (knitted: Pick<Knitted, "fabric" | "choice">, yarnOf: Uint8Array): number[] => {
  const { stitchesPer10cm, roundsPer10cm } = knitted.choice.tension;
  const loop = (38 / stitchesPer10cm + 50 / roundsPer10cm) / 2;
  const width = 10 / stitchesPer10cm;
  const { round, rounds } = knitted.fabric;
  const inRound = new Uint8Array(rounds);
  const length = new Uint32Array(rounds);
  for (let i = 0; i < yarnOf.length; i++) {
    inRound[round[i]] |= 1 << yarnOf[i];
    length[round[i]]++;
  }
  const cm = [0, 0, 0, 0];
  for (let i = 0; i < yarnOf.length; i++) cm[yarnOf[i]] += loop;
  // The floats: in a round of two or more yarns, each yarn carried behind every stitch of the others.
  const counts = new Uint32Array(rounds * 4);
  for (let i = 0; i < yarnOf.length; i++) counts[round[i] * 4 + yarnOf[i]]++;
  for (let r = 0; r < rounds; r++) {
    for (let y = 0; y < 4; y++) if (inRound[r] & (1 << y)) cm[y] += (length[r] - counts[r * 4 + y]) * width;
  }
  return cm.map((c) => (c * 1.1) / 100);
};
