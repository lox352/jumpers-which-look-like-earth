import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import { knit, defaultTension, type Construction } from "../design/grade";
import type { Tension } from "../knitting/pattern/design";
import { fabricOf, PIECES } from "./fabric";
import { pose } from "../knitting/physics/pose";
import { adjacentStitchDistance } from "../knitting/constants";
import { unpackWorn, wornPositions } from "../design/worn";
import { ribsOf } from "./ribs";
import { garmentOf, Kind, Piece } from "./garment";
import { fittedMap } from "./maps";
import { conformal } from "./conformal";
import { even } from "./even";
import { kernel } from "../kernel/site";
import { NotPositiveDefinite } from "../kernel/kernel";

/** A jumper as it hangs, as the page lays it, as the space site's maps read it. */
const garment = (construction: Construction, tension: Tension = defaultTension) => {
  const choice = { construction, size: "m", tension, neck: "rib" as const };
  const { knitting } = knit(choice).knitted;
  const cmPerUnit = 10 / tension.stitchesPer10cm / adjacentStitchDistance;
  const fabric = fabricOf(knitting, cmPerUnit);
  const b = readFileSync(`public/worn/${construction}-m.bin`);
  const worn = unpackWorn(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
  const positions = wornPositions(knitting, worn, cmPerUnit, pose(knitting, { armAngle: 8 }).positions);
  const n = fabric.ids.length;
  const { rib } = ribsOf(knitting, fabric.index, n);
  return { fabric, rib, n, g: garmentOf(knitting, fabric.index, rib, fabric.lon, positions, 10 / tension.stitchesPer10cm, 10 / tension.roundsPer10cm) };
};

const coarse = { stitchesPer10cm: 16, roundsPer10cm: 18 };

describe("the fitted maps", () => {
  for (const kind of ["conformal", "even"] as const)
    for (const construction of ["fitted", "round", "raglan"] as const) {
      it(`${kind}: lays the ${construction} jumper, the neck up, the chest forward, every stitch somewhere`, () => {
        const { fabric, rib, n, g } = garment(construction);
        const { seam, folded } = fittedMap(kind, g, garment(construction, coarse).g, n);
        const of = (piece: string) => [...fabric.ids.keys()].filter((i) => fabric.piece[i] === PIECES.indexOf(piece as never) && rib[i] < 0);
        const mean = (ids: number[], k: number, d = seam) => ids.reduce((a, i) => a + d[i * 3 + k], 0) / ids.length;
        for (let i = 0; i < n; i++) expect(Math.abs(Math.hypot(seam[i * 3], seam[i * 3 + 1], seam[i * 3 + 2]) - 1), `stitch ${i}`).toBeLessThan(1e-3);
        const yoke = of("yoke"), body = of("body");
        const topRound = Math.min(...yoke.map((i) => fabric.round[i]));
        const bottomRound = Math.max(...body.map((i) => fabric.round[i]));
        const top = yoke.filter((i) => fabric.round[i] === topRound), bottom = body.filter((i) => fabric.round[i] === bottomRound);
        expect(mean(top, 2)).toBeGreaterThan(0.5);
        expect(mean(bottom, 2)).toBeLessThan(-0.5);
        expect(mean(body.filter((i) => Math.abs(fabric.lon[i]) < 20), 0)).toBeGreaterThan(0.3);
        // The fold changes the sleeves only.
        for (const i of [...yoke, ...body]) for (let k = 0; k < 3; k++) expect(folded[i * 3 + k]).toBe(seam[i * 3 + k]);
      }, 120000);
    }
});

describe("the fitted maps, carried back from the coarse jumper", () => {
  for (const kind of ["conformal", "even"] as const)
    it(`${kind}: takes nothing across a sleeve's cut: the stitches either side of the underarm are as far apart as any two round the round`, () => {
      const { g } = garment("raglan");
      const dir = kind === "conformal" ? conformal(g, { coarse: garment("raglan", coarse).g }).directions : even(g, { coarse: garment("raglan", coarse).g });
      const angle = (a: number, b: number) => Math.acos(Math.max(-1, Math.min(1, dir[a * 3] * dir[b * 3] + dir[a * 3 + 1] * dir[b * 3 + 1] + dir[a * 3 + 2] * dir[b * 3 + 2])));
      let checked = 0;
      for (const r of g.rounds) {
        if ((r.piece !== Piece.SleeveLeft && r.piece !== Piece.SleeveRight) || r.rib || r.open) continue;
        // Each step round the round, the last across the cut itself.
        const steps = Array.from({ length: r.length - 1 }, (_, k) => angle(r.start + k, r.start + k + 1));
        const usual = [...steps].sort((a, b) => a - b)[steps.length >> 1];
        // The first and the last stitch, next to the cut, step from their neighbours as the rest do.
        expect(steps[0], `round at ${r.start}`).toBeLessThan(3 * usual);
        expect(steps[steps.length - 1], `round at ${r.start}`).toBeLessThan(3 * usual);
        checked++;
      }
      expect(checked).toBeGreaterThan(100);
    }, 120000);
});

describe("the even map, where rounding leaves its system, with only the pull, not to be factored", () => {
  it("holds every stitch harder, and lays the map all the same", () => {
    const { g } = garment("round", coarse);
    const symmetric = vi.spyOn(kernel, "symmetric").mockImplementationOnce(() => {
      throw new NotPositiveDefinite();
    });
    try {
      const dir = even(g);
      expect(symmetric).toHaveBeenCalledTimes(2);
      const [[first, , , , active], [then]] = symmetric.mock.calls;
      for (let s = 0; s < g.count; s++) {
        if (active[s]) expect(then[s], `stitch ${s}`).toBeGreaterThan(first[s]);
        else expect(then[s], `stitch ${s}`).toBe(first[s]);
        if (g.kind[s] !== Kind.Rib) expect(Math.abs(Math.hypot(dir[s * 3], dir[s * 3 + 1], dir[s * 3 + 2]) - 1), `stitch ${s}`).toBeLessThan(1e-3);
      }
    } finally {
      symmetric.mockRestore();
    }
  }, 120000);

  it("lets anything else that stops it through", () => {
    const { g } = garment("round", coarse);
    const symmetric = vi.spyOn(kernel, "symmetric").mockImplementationOnce(() => {
      throw new RangeError("out of memory");
    });
    try {
      expect(() => even(g)).toThrow(RangeError);
      expect(symmetric).toHaveBeenCalledTimes(1);
    } finally {
      symmetric.mockRestore();
    }
  }, 120000);
});
