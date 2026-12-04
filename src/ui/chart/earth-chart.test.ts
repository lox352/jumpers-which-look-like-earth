import { describe, expect, it } from "vitest";
import { knit, type Construction } from "../../design/grade";
import { countedAt, viewChart } from "../../knitting/reading/counted";
import { chartViews, viewFollowedAt } from "../../knitting/reading/views";
import { holdRegions } from "../../knitting/reading/holds";
import { markerRoutes } from "../../knitting/reading/marker-routes";
import { positionOf, roundNames, totals, whereYouAre } from "../../knitting/reading/progress";
import { isFabric, worksInto } from "../../knitting/pattern/Stitch";
import { sceneFor } from "./view-scene";
import { faceAfter } from "./chart-marks";
import { pieces } from "../charting";

/** Sweat Shop's chart, reading our three constructions: every view laid out, every fabric stitch on it once. */
describe.each(["round", "fitted", "raglan"] as Construction[])("the %s yoke's chart", (construction) => {
  const { knitted: built } = knit({ construction, size: "m", tension: { stitchesPer10cm: 28, roundsPer10cm: 32 } });
  const pattern = { pieces };

  it("has a view from the neck, the body and both sleeves", () => {
    const views = chartViews(built, pieces).filter((v) => !v.stageOf);
    const labels = views.map((v) => v.label);
    expect(labels[0]).toBe("From the neck");
    expect(labels).toEqual(expect.arrayContaining(["Body", "Right sleeve", "Left sleeve"]));
  });

  it("lays every view out with every fabric stitch in it on the chart", () => {
    const { view: counted, index } = countedAt(pattern, built, 0);
    const names = roundNames(index);
    const holds = holdRegions(built.stitches, built.holds);
    for (const view of chartViews(built, pieces)) {
      const { layout, markers } = viewChart(built, counted, view);
      expect(layout.columns).toBeGreaterThan(0);
      const scene = sceneFor(layout, { stitches: built.stitches, rounds: counted.rounds, face: "right", markers, names, pieces, holdRegions: holds });
      expect(scene).toBeTruthy();
    }
    const fabric = built.stitches.filter(isFabric).length;
    expect(counted.layout.cells.size).toBeGreaterThanOrEqual(fabric);
  });

  it("follows the knitting from the neck down to the last cuff", () => {
    const views = chartViews(built, pieces);
    const last = built.stitches.length - 1;
    const { index } = countedAt(pattern, built, last);
    expect(views[viewFollowedAt(views, built, 0)].id).toBe("neck");
    expect(totals(index, last).percent).toBeGreaterThan(99);
    const halfway = Math.floor(last / 2);
    const at = countedAt(pattern, built, halfway);
    expect(whereYouAre(positionOf(built.stitches, halfway, at.index))).toMatch(/\w/);
    const turns = built.stitches.filter((s) => s.type === "turn").map((s) => s.id);
    expect(["right", "wrong"]).toContain(faceAfter(turns, halfway));
  });
});

describe("the raglan's markers", () => {
  const { knitted: built } = knit({ construction: "raglan", size: "m", tension: { stitchesPer10cm: 28, roundsPer10cm: 32 } });

  it("go up all four raglan lines, through the short rows, to the divide", () => {
    const lastYoke = built.knitting.roundPieces.lastIndexOf("yoke");
    const wholeYoke = built.knitting.rounds.filter((_, r) => r <= lastYoke && (built.knitting.roundKinds[r] ?? "round") === "round").length;
    const lines = markerRoutes(built);
    expect(lines.length).toBe(4);
    for (const line of lines) {
      const whole = line.rounds.filter((round) => !round.takenOff).length;
      expect(whole).toBeGreaterThanOrEqual(wholeYoke - 2);
      for (const round of line.rounds) expect(round.before).not.toBe(round.after);
    }
  });

  it("are each drawn as one straight line, from the rib to the divide", () => {
    const { view } = countedAt({ pieces }, built, 0);
    expect(view.markers.length).toBe(4);
    for (const line of view.markers) {
      expect(new Set(line.route.map((row) => row.after)).size).toBe(1);
      expect(line.to - line.from).toBeGreaterThan(40);
    }
  });

  it("each run up a bar of two plain stitches, its increases outside the bar", () => {
    const lastYoke = built.knitting.roundPieces.lastIndexOf("yoke");
    let checked = 0;
    for (const line of markerRoutes(built)) {
      for (const round of line.rounds.slice(1)) {
        const r = built.knitting.rounds.findIndex((ids) => ids.includes(round.after));
        // Above the rib, in the yoke's whole rounds.
        if (round.takenOff || built.knitting.roundKinds[r] !== "round" || built.knitting.rounds[r].some((id) => built.stitches[id].type === "p1")) continue;
        checked++;
        expect(round.makeOne).toBeUndefined();
        for (const id of [round.before, round.after]) {
          expect(built.stitches[id].type).toBe("k1");
          // Worked into the bar's own stitch below, which is a stitch of the bar too.
          const below = worksInto(built.stitches[id]);
          expect(below.length).toBe(1);
        }
      }
      expect(line.rounds.at(-1)!.after).toBeGreaterThan(built.knitting.rounds[lastYoke - 1][0]);
    }
    expect(checked).toBeGreaterThan(4 * 40);
  });
});
