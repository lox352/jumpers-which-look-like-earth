import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { knit, defaultTension, type Construction } from "../design/grade";
import type { Tension } from "../knitting/pattern/design";
import { fabricOf, PIECES } from "./fabric";
import { pose } from "../knitting/physics/pose";
import { adjacentStitchDistance } from "../knitting/constants";
import { unpackWorn, wornPositions } from "../design/worn";
import { ribsOf } from "./ribs";
import { garmentOf } from "./garment";
import { fittedMap } from "./maps";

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
