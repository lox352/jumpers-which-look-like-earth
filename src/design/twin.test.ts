import { describe, expect, it } from "vitest";
import { constructions, defaultTension, knit } from "./grade";
import { fromTwin, twinsOf } from "./twin";
import { fabricOf } from "../earth/fabric";
import { pose } from "../knitting/physics/pose";
import { isFabric, worksInto } from "../knitting/pattern/Stitch";

describe("a bottom-up jumper's twin", () => {
  for (const { id: construction } of constructions)
    for (const neck of ["rib", "plain"] as const) {
      const choice = { construction, size: "m", tension: defaultTension, neck };
      const down = knit(choice).knitted;
      const up = knit({ ...choice, direction: "bottom-up" }).knitted;
      const twins = twinsOf(up, down);

      it(`pairs every stitch with one, but the grafts: ${construction}, ${neck} neck`, () => {
        const mine = up.stitches.filter(isFabric);
        const grafts = mine.filter((s) => s.type === "graft");
        expect(mine.filter((s) => s.type !== "graft").every((s) => twins.of[s.id] > 0)).toBe(true);
        expect(grafts.every((s) => twins.of[s.id] === -1 && twins.body[s.id] > 0 && twins.sleeve[s.id] > 0)).toBe(true);
        // Every top-down stitch is some stitch's twin, and no two stitches share one.
        const used = mine.filter((s) => s.type !== "graft").map((s) => twins.of[s.id]);
        expect(new Set(used).size).toBe(used.length);
        expect(used.length).toBe(down.stitches.filter(isFabric).length);
      });

      it(`lines the columns up: a stitch over what it is worked into, as its twin is under what is worked into it: ${construction}, ${neck} neck`, () => {
        // Each plain stitch worked into a plain stitch: the twin of what it is worked into is worked into its twin.
        let plain = 0;
        let lined = 0;
        for (const s of up.stitches) {
          if (s.type !== "k1" || twins.of[s.id] < 0) continue;
          const [p] = worksInto(s);
          if (up.stitches[p]?.type !== "k1") continue;
          plain++;
          if (worksInto(down.stitches[twins.of[p]]).includes(twins.of[s.id])) lined++;
        }
        // All of them but, on a raglan, a few round the short rows - worked on its wider round bottom up.
        expect(plain).toBeGreaterThan(10000);
        expect(plain - lined).toBeLessThanOrEqual(construction === "raglan" ? 200 : 0);
      });

      it(`grafts each body underarm stitch to the sleeve stitch facing it, its twin picked up from the body's twin: ${construction}, ${neck} neck`, () => {
        const grafts = up.stitches.filter((s) => s.type === "graft");
        for (const g of grafts) {
          const pickedUp = down.stitches[twins.sleeve[g.id]];
          expect(pickedUp.type).toBe("pickUp");
          expect(pickedUp.from).toBe(twins.body[g.id]);
        }
      });
    }

  it("lays the bottom-up jumper out where its twin is", () => {
    const choice = { construction: "fitted" as const, size: "m", tension: defaultTension };
    const down = knit(choice).knitted;
    const up = knit({ ...choice, direction: "bottom-up" }).knitted;
    const fabric = fabricOf(down.knitting);
    const { positions } = pose(down.knitting);
    const laid = fromTwin(twinsOf(up, down), up.knitting, { fabric, positions });
    expect(laid.positions.every(Number.isFinite)).toBe(true);
    expect(laid.fabric.ids.length).toBe(fabric.ids.length + 2 * knit(choice).counts.underarm);
    // Each stitch's Earth is its twin's; a graft's, the body's it joins.
    const graft = laid.fabric.ids.findIndex((id) => up.stitches[id].type === "graft");
    expect(laid.fabric.piece[graft]).toBe(1);
    for (let i = 0; i < laid.fabric.ids.length; i += 97) {
      expect(laid.fabric.lat[i]).toBe(fabric.lat[laid.twinOf[i]]);
      expect(laid.fabric.lon[i]).toBe(fabric.lon[laid.twinOf[i]]);
    }
    // Stitches next to each other round a round are about as far apart as their twins.
    const far = (p: Float32Array, a: number, b: number) => Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]);
    let worst = 0;
    up.rounds.forEach((round, r) => {
      if (up.roundKinds[r] !== "round") return;
      for (let k = 1; k < round.length; k++) worst = Math.max(worst, far(laid.positions, round[k - 1], round[k]));
    });
    expect(worst).toBeLessThan(4);
  });
});
