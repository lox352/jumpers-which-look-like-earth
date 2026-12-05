import { describe, expect, it } from "vitest";
import { defaultTension, knit } from "../design/grade";
import { twinsOf } from "../design/twin";
import { pose } from "../knitting/physics/pose";
import { fabricOf } from "./fabric";
import { fromTwin } from "./twin";

describe("a bottom-up jumper's Earth", () => {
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
