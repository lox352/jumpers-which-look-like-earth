import { describe, expect, it } from "vitest";
import { constructions, defaultTension, holdersOf, knit, type Choice } from "./grade";
import { isStep, type Stitch } from "../knitting/pattern/Stitch";
import type { SweaterStitches } from "../knitting/pattern/knitted";

/*
 * A jumper knitted bottom up is its top-down twin the other way: see
 * docs/bottom-up.md. These hold the two against each other, round for round.
 */

const tensions = [defaultTension, { stitchesPer10cm: 16, roundsPer10cm: 18 }, { stitchesPer10cm: 36, roundsPer10cm: 44 }];
const pieces = ["yoke", "body", "sleeve-right", "sleeve-left"];

/** Each piece's whole rounds, by how many stitches each makes, in the order knitted. */
const wholeRounds = (k: SweaterStitches) => {
  const out: Record<string, number[]> = {};
  k.rounds.forEach((round, i) => {
    if (k.roundKinds[i] === "round") (out[k.roundPieces[i]] ??= []).push(round.length);
  });
  return out;
};

/**
 * How many short rows cover each place round the back, counted from the
 * beginning of the round: a place past it from 0, one before it from -1.
 */
const shortRowCover = (k: SweaterStitches) => {
  const rows = k.rounds.flatMap((_, i) => (k.roundPieces[i] === "yoke" && k.roundKinds[i] !== "round" ? [i] : []));
  const ring = k.rounds[rows[0] - 1];
  const place = new Map(ring.map((id, i) => [id, i < ring.length / 2 ? i : i - ring.length]));
  const cover = new Map<number, number>();
  for (const id of rows.flatMap((i) => k.rounds[i])) {
    const p = place.get(k.stitches[id].links[0])!;
    place.set(id, p);
    cover.set(p, (cover.get(p) ?? 0) + 1);
  }
  return cover;
};

const made = (k: SweaterStitches, where: (s: Stitch) => boolean = () => true) => k.stitches.filter((s) => s.id !== 0 && !isStep(s) && where(s));

describe("knitted bottom up", () => {
  for (const tension of tensions)
    for (const { id: construction } of constructions)
      for (const neck of ["rib", "plain"] as const) {
        const choice: Choice = { construction, size: "m", tension, neck };
        const name = `${construction}, ${neck} neck, ${tension.stitchesPer10cm}x${tension.roundsPer10cm}`;
        it(`is its top-down twin round for round, the other way: ${name}`, () => {
          const down = knit(choice);
          const up = knit({ ...choice, direction: "bottom-up" });
          expect([...new Set(up.knitted.roundPieces)]).toEqual(["sleeve-left", "sleeve-right", "body", "yoke", "underarm-left", "underarm-right"]);
          const a = wholeRounds(down.knitted);
          const b = wholeRounds(up.knitted);
          for (const piece of pieces) expect(b[piece], piece).toEqual([...a[piece]].reverse());
          // The grafts are rows, a stitch for each pair grafted.
          expect(b["underarm-left"]).toBeUndefined();
          expect(made(up.knitted, (s) => s.type === "graft")).toHaveLength(2 * up.counts.underarm);
          // So every stitch has its twin, but the grafts'.
          expect(made(up.knitted).length).toBe(made(down.knitted).length + 2 * up.counts.underarm);
        });
        it(`raises the back of the neck as high, place for place: ${name}`, () => {
          const down = shortRowCover(knit(choice).knitted);
          const up = shortRowCover(knit({ ...choice, direction: "bottom-up" }).knitted);
          // Bottom-up rounds run the other way round: place p is top-down's -1 - p.
          expect(new Map([...up].map(([p, n]) => [-1 - p, n]))).toEqual(down);
        });
        it(`mirrors every increase with a decrease, and every decrease with an increase: ${name}`, () => {
          const down = knit(choice).knitted;
          const up = knit({ ...choice, direction: "bottom-up" }).knitted;
          const of = (k: SweaterStitches, piece: (p: string) => boolean, types: string[]) => made(k, (s) => piece(s.piece) && types.includes(s.type)).length;
          const sleeves = (p: string) => p.startsWith("sleeve");
          const yoke = (p: string) => p === "yoke";
          expect(of(up, sleeves, ["m1"])).toBe(of(down, sleeves, ["k2tog", "ssk"]));
          expect(of(up, yoke, ["k2tog", "ssk"])).toBe(of(down, yoke, ["m1"]));
          expect(of(up, sleeves, ["k2tog", "ssk"]) + of(up, yoke, ["m1"])).toBe(0);
        });
      }

  it("takes every held stitch up again, or grafts it", () => {
    for (const { id: construction } of constructions) {
      const { knitted, counts } = knit({ construction, size: "m", tension: defaultTension, direction: "bottom-up" });
      for (const side of ["left", "right"] as const) {
        const holders = holdersOf(side);
        const held = (name: string) => knitted.holds.find((one) => one.holder === name)!;
        expect(held(holders.sleeve).stitches).toHaveLength(counts.sleeve);
        expect(held(holders.sleeveUnderarm).stitches).toHaveLength(counts.underarm);
        expect(held(holders.bodyUnderarm).stitches).toHaveLength(counts.underarm);
      }
      expect(knitted.holds.every((one) => one.resumedAt !== undefined)).toBe(true);
      // The sleeve's underarm is one block either side of the beginning of its rounds: the end of the last round, then its start.
      const last = knitted.rounds[knitted.roundPieces.lastIndexOf("sleeve-left")];
      const underarm = knitted.holds.find((one) => one.holder === holdersOf("left").sleeveUnderarm)!.stitches;
      expect(underarm).toEqual([...last.slice(-counts.underarm / 2), ...last.slice(0, counts.underarm / 2)]);
    }
  });

  it("joins the sleeves into the yoke from the middle of the back, the left sleeve first", () => {
    const { knitted, counts } = knit({ construction: "round", size: "m", tension: defaultTension, direction: "bottom-up" });
    const join = knitted.rounds[knitted.roundPieces.indexOf("yoke")];
    expect(join).toHaveLength(counts.yoke);
    const sleeveOf = (id: number) => knitted.stitches[knitted.stitches[id].links[0]].piece;
    const half = counts.half / 2;
    expect(sleeveOf(join[0])).toBe("body");
    expect(sleeveOf(join[half])).toBe("sleeve-left");
    expect(sleeveOf(join[half + counts.sleeve])).toBe("body");
    expect(sleeveOf(join[half + counts.sleeve + counts.half])).toBe("sleeve-right");
    expect(sleeveOf(join[join.length - 1])).toBe("body");
  });

  it("casts on with new yarn for each piece, and grafts with new yarn", () => {
    const { knitted } = knit({ construction: "fitted", size: "m", tension: defaultTension, direction: "bottom-up" });
    const firstOf = (piece: string) => knitted.stitches[knitted.rounds[knitted.roundPieces.indexOf(piece)][0]];
    for (const piece of ["sleeve-right", "body"]) {
      // Nothing before it but the last stitch cast on, which joining the round puts there.
      const first = firstOf(piece);
      expect(first.links.map((id) => knitted.stitches[id].piece), piece).toEqual([piece]);
    }
    for (const piece of ["underarm-left", "underarm-right"]) {
      // Worked into a stitch of the body and one of the sleeve, and no yarn before it; each after it, the yarn from the one before.
      const [first, second] = knitted.rounds[knitted.roundPieces.indexOf(piece)].map((id) => knitted.stitches[id]);
      expect(first.links.map((id) => knitted.stitches[id].piece), piece).toEqual(["body", `sleeve-${piece.split("-")[1]}`]);
      expect(second.links[2]).toBe(first.id);
    }
  });

  it("ribs the neck a round less on a raglan, whose decreases take the round the rib began with", () => {
    for (const neck of ["rib", "plain"] as const) {
      const down = knit({ construction: "raglan", size: "m", tension: defaultTension, neck }).knitted;
      const up = knit({ construction: "raglan", size: "m", tension: defaultTension, neck, direction: "bottom-up" }).knitted;
      const purlRounds = (k: SweaterStitches) => k.rounds.filter((round, i) => k.roundPieces[i] === "yoke" && k.roundKinds[i] === "round" && round.some((id) => k.stitches[id].type === "p1")).length;
      expect(purlRounds(up)).toBe(Math.max(0, purlRounds(down) - 1));
      // And the raglan's markers come off in it, all four.
      const removed = up.stitches.filter((s) => s.type === "marker" && s.removed);
      expect(removed).toHaveLength(4);
    }
  });
});
