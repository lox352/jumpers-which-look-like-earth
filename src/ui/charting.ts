import type { Stitch } from "../knitting/pattern/Stitch";
import type { SweaterStitches } from "../knitting/pattern/knitted";
import type { Palette } from "../knitting/reading/palette";

/**
 * What Sweat Shop's chart reads off our jumper: its pieces, in the order they
 * are knitted; the four yarns as the chart's palette; and the stitches with
 * the yarn the Earth gives each.
 */

export const pieces = [
  { id: "yoke", label: "Neck and yoke" },
  { id: "body", label: "Body" },
  { id: "sleeve-right", label: "Right sleeve" },
  { id: "sleeve-left", label: "Left sleeve" },
];

const named = new WeakMap<object, { id: string; label: string }[]>();

/**
 * A knitting's pieces, in the order they are knitted, each named as its
 * pattern's sections name it - "Neck and yoke" from the neck down, "Yoke and
 * neck" from the hem up, "Left underarm" for a graft - and each holder named
 * for the piece its stitches are held for: a sleeve's own stitches, by the
 * sleeve; an underarm's, by the underarm they are grafted at.
 */
export const piecesOf = (built: Pick<SweaterStitches, "stitches" | "roundLabels" | "roundPieces" | "holds">): { id: string; label: string }[] => {
  const known = named.get(built.stitches);
  if (known) return known;
  const out: { id: string; label: string }[] = [];
  built.roundPieces.forEach((id, index) => {
    if (out.some((piece) => piece.id === id)) return;
    const section = built.roundLabels[index]?.split(" · ")[0];
    out.push({ id, label: section || (pieces.find((piece) => piece.id === id)?.label ?? id) });
  });
  for (const held of built.holds) {
    if (out.some((piece) => piece.id === held.holder)) continue;
    const by = held.resumedAt === undefined ? undefined : built.stitches[held.resumedAt]?.piece;
    const label = out.find((piece) => piece.id === by)?.label;
    if (label) out.push({ id: held.holder, label });
  }
  named.set(built.stitches, out);
  return out;
};

/** The chart's name for each yarn, in the design's order: ocean, land, ice and desert. */
export const SLOTS = ["ocean", "land", "ice", "desert"] as const;

export const paletteOf = (hexes: readonly string[], names: readonly string[]): Palette =>
  Object.fromEntries(SLOTS.map((slot, i) => [slot, { name: names[i] || slot, hex: hexes[i], approximate: false }]));

/**
 * The stitches, each fabric stitch in the yarn the Earth puts under it -
 * the rest (steps, and anything not on the globe) as they were. A new list
 * every time the yarns change; what is laid out from the stitches' shape is
 * kept on the knitting, which does not change.
 */
export const dyed = (stitches: Stitch[], ids: Int32Array | number[], yarnOf: Uint8Array | number[]): Stitch[] => {
  const out = stitches.slice();
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    out[id] = { ...stitches[id], slot: SLOTS[yarnOf[i]] ?? SLOTS[0] };
  }
  return out;
};
