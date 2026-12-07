import { kernel } from "../kernel/site";
import type { Dyeable } from "../kernel/kernel";
import type { Fabric } from "./fabric";
import type { Mat3 } from "./rotation";

/*
 * Each stitch's yarn for an Earth. The rules are the kernel's (kernel/src, in
 * Rust, compiled to WebAssembly), written once for the page and the link
 * maker's cards alike: these hand them what they read.
 */

/**
 * Each stitch's yarn, for the Earth turned by M: the point of the Earth under
 * each stitch's direction, looked up in the globe (kernel/src/dye.rs). Fast
 * enough to run every frame of a drag - a hundred thousand stitches in about
 * a millisecond - so the jumper follows the globe as it turns.
 */
export const dye = (fabric: Pick<Fabric, "dir" | "ids">, m: Mat3, cells: Uint8Array, out = new Uint8Array(fabric.ids.length)): Uint8Array =>
  kernel.dye(fabric.dir, fabric.ids.length, m, cells, out);

/** Which stitches touch which: each stitch's next along its round, and the one it is worked into, -1 for none; and its rib, -1 for none. */
export interface Links {
  next: Int32Array;
  below: Int32Array;
  rib: Int32Array;
}

/**
 * The same, kept to Fair Isle's two yarns a round: the sea and one other
 * (kernel/src/two.rs). The desert is knitted as land, and the sea and the
 * land stay as they are: ice that shares no round with land stays ice, and
 * ice that does is knitted as land, a sheet at a time - its rounds taken
 * together where ice runs from one into the next - so it is never striped.
 * Each rib keeps its yarn.
 */
export const twoARound = (fabric: Pick<Fabric, "round" | "rounds">, yarns: Uint8Array, links: Pick<Links, "below" | "rib">, out = new Uint8Array(yarns.length)): Uint8Array =>
  kernel.twoARound(fabric.round, fabric.rounds, yarns, links, out);

/** How many rounds want more than two yarns, and how many stitches keeping to two changes. */
export const yarnStats = (fabric: Pick<Fabric, "round" | "rounds">, raw: Uint8Array, kept?: Uint8Array) => {
  const R = fabric.rounds;
  const seen = new Uint8Array(R);
  const rounds = new Uint8Array(R);
  for (let i = 0; i < raw.length; i++) {
    seen[fabric.round[i]] |= 1 << raw[i];
    rounds[fabric.round[i]] = 1;
  }
  let many = 0;
  let total = 0;
  for (let r = 0; r < R; r++) {
    if (!rounds[r]) continue;
    total++;
    let bits = seen[r];
    let k = 0;
    while (bits) {
      k += bits & 1;
      bits >>= 1;
    }
    if (k > 2) many++;
  }
  let changed = 0;
  if (kept) for (let i = 0; i < raw.length; i++) if (kept[i] !== raw[i]) changed++;
  return { rounds: total, manyYarnRounds: many, changed };
};

/**
 * Each rib - the neck's, the hem's, each cuff's - in one yarn: the one the
 * Earth puts under most of it (kernel/src/ribs.rs). `groups` gives each
 * stitch's rib, or -1 for a stitch in none, which keeps its own. `holes`, if
 * given, are what the ribs take their yarn from besides (see ribHoles), each
 * point's yarn and rib: a rib with a hole takes the yarn commonest over the
 * two, each counting for half, and a rib `alone` the yarn commonest over its
 * points alone: the neck, from the Arctic circle's cap.
 */
export const oneYarnARib = (
  yarns: Uint8Array,
  groups: Int32Array,
  out = new Uint8Array(yarns.length),
  holes?: { yarns: Uint8Array; groups: Int32Array; alone?: Uint8Array },
): Uint8Array => kernel.oneYarnARib(yarns, groups, out, holes);

type Painter = ReturnType<typeof kernel.yarnPainter>;
const painters = new Map<object, Painter>();

/**
 * A frame's yarns, all at once, in the kernel (kernel/src/paint.rs): each
 * stitch's for the Earth turned by M, each rib in one, kept to two a round if
 * asked, and the counts - what dye, oneYarnARib, twoARound and yarnStats give
 * one after another. What the knit and its map fix is copied into the
 * kernel's memory once, for `key` - the map, which is never changed once
 * made - and kept for the last two maps, so that each frame of a drag hands
 * over only the Earth's turn.
 */
export const paintYarns = (key: object, fixed: () => Dyeable, m: Mat3, cells: Uint8Array, two: boolean) => {
  let painter = painters.get(key);
  if (!painter) {
    if (painters.size >= 2) {
      const [old, oldPainter] = painters.entries().next().value!;
      oldPainter.free();
      painters.delete(old);
    }
    painter = kernel.yarnPainter(fixed());
    painters.set(key, painter);
  }
  const raw = new Uint8Array(painter.n);
  const kept = two ? new Uint8Array(raw.length) : raw;
  const stats = painter.paint(m, cells, two, raw, kept);
  return { raw, yarnOf: kept, stats, counts: stats.counts };
};
