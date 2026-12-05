import { describe, expect, it } from "vitest";
import { defaultTension, knit, type Construction } from "../../design/grade";
import { twinsOf } from "../../design/twin";
import { countedAt, seamLayout, viewChart } from "../../knitting/reading/counted";
import { chartViews, viewFollowedAt } from "../../knitting/reading/views";
import { holdRegions } from "../../knitting/reading/holds";
import { positionOf, roundNames } from "../../knitting/reading/progress";
import { castOnPartWay, keyEntryAt, stitchKey } from "../../knitting/reading/stitch-key";
import { isFabric, worksInto } from "../../knitting/pattern/Stitch";
import { sceneFor } from "./view-scene";
import { holdsIn, joinsIn, needleChangesIn, turnsIn } from "./chart-marks";
import { piecesOf } from "../charting";

/*
 * The chart of a jumper knitted from the hem up: its top-down twin's turned
 * round, the pieces in the order they are knitted, and the steps that are
 * new from the hem up - setting a piece aside, the joining round, the
 * grafts - each read off the knitting as the panel and the chart need them.
 */

const constructions: Construction[] = ["round", "fitted", "raglan"];
const tension = defaultTension;

describe.each(constructions)("the %s yoke's chart, from the hem up", (construction) => {
  const down = knit({ construction, size: "m", tension }).knitted;
  const { knitted: up, counts } = knit({ construction, size: "m", tension, direction: "bottom-up" });

  it("lays every stitch of a whole round where its twin is on the top-down chart, turned round", () => {
    const twins = twinsOf(up, down);
    const T = seamLayout(down);
    const B = seamLayout(up);
    expect([B.rows, B.columns]).toEqual([T.rows, T.columns]);
    const short = new Set(up.rounds.flatMap((round, r) => (up.roundKinds[r] !== "round" ? round : [])));
    let whole = 0;
    let shortRows = 0;
    let shortOff = 0;
    for (const stitch of up.stitches) {
      if (!isFabric(stitch)) continue;
      const at = B.cells.get(stitch.id);
      expect(at, `stitch ${stitch.id}`).toBeDefined();
      if (stitch.type === "graft") continue;
      const twin = T.cells.get(twins.of[stitch.id])!;
      const turned = { row: T.rows + 1 - twin.row, column: T.columns + 1 - twin.column };
      if (short.has(stitch.id)) {
        shortRows++;
        if (at!.row !== turned.row) shortOff++;
        continue;
      }
      whole++;
      expect([at!.row, at!.column], `stitch ${stitch.id} of the ${stitch.piece}`).toEqual([turned.row, turned.column]);
    }
    expect(whole).toBeGreaterThan(70000);
    // The short rows cover the same places as often; only the row that goes on to the end of the round can sit a row off.
    expect(shortOff).toBeLessThanOrEqual(shortRows / 20);
  });

  it("puts every stitch over what it is worked into, and no two in one cell", () => {
    const B = seamLayout(up);
    const taken = new Set<string>();
    for (const stitch of up.stitches) {
      if (!isFabric(stitch)) continue;
      const at = B.cells.get(stitch.id)!;
      const key = `${at.row}:${at.column}`;
      expect(taken.has(key), `stitch ${stitch.id} at ${key}`).toBe(false);
      taken.add(key);
      for (const below of worksInto(stitch)) {
        const under = B.cells.get(below);
        if (under) expect(under.row, `stitch ${stitch.id} over ${below}`).toBeLessThan(at.row);
      }
    }
  });

  it("grafts each underarm in the row over the body's held stitches, a stitch over each", () => {
    const B = seamLayout(up);
    const grafts = up.stitches.filter((stitch) => stitch.type === "graft");
    expect(grafts).toHaveLength(2 * counts.underarm);
    for (const graft of grafts) {
      const at = B.cells.get(graft.id)!;
      const body = B.cells.get(graft.links[0])!;
      expect(at.column).toBe(body.column);
      expect(at.row).toBe(body.row + 1);
    }
  });

  it("has a view for each piece as it is knitted, and follows the knitting through them", () => {
    const pieces = piecesOf(up);
    const views = chartViews(up, pieces);
    expect(views.filter((view) => !view.stageOf).map((view) => view.label)).toEqual(["Left sleeve", "Right sleeve", "Body", "Yoke and neck", "Left underarm", "Right underarm"]);
    // Each sleeve set aside a holder at a time, and the joining round's holds and taking up: stages, each under its tab.
    expect(views.filter((view) => view.stageOf).map((view) => view.stageOf)).toEqual([
      ...["cast-sleeve-left", "cast-sleeve-left", "cast-sleeve-right", "cast-sleeve-right"],
      ...["joined-yoke", "joined-yoke", "joined-yoke"],
    ]);
    // Where the knitting is in each: a piece's cast-on, once the needles are empty, each change of the needles, or the first step of a graft.
    const followed: string[] = [];
    for (let progress = 0; progress < up.stitches.length; progress++) {
      const view = views[viewFollowedAt(views, up, progress)].id;
      if (followed.at(-1) !== view) followed.push(view);
    }
    expect(followed).toEqual(views.map((view) => view.id));
    const firstOf = (piece: string) => up.rounds[up.roundPieces.indexOf(piece)][0];
    expect(views[viewFollowedAt(views, up, firstOf("sleeve-right") - 1)].id).toBe("cast-sleeve-right");
    // The body's goes on into the joining round, until its first underarm goes on hold.
    expect(views[viewFollowedAt(views, up, firstOf("yoke") - 1)].id).toBe("cast-body");
  });

  it("lays every view out, with what is marked on it", () => {
    const pieces = piecesOf(up);
    const { view: counted, index } = countedAt({ pieces }, up, 0);
    const names = roundNames(index);
    const held = holdRegions(up.stitches, up.holds);
    for (const view of chartViews(up, pieces)) {
      const { layout, markers } = viewChart(up, counted, view);
      expect(layout.cells.size, view.id).toBe(view.members.size);
      const made = sceneFor(layout, { stitches: up.stitches, rounds: counted.rounds, face: "right", markers, names, pieces, holdRegions: held });
      /*
       * Each piece cast on is joined in the round on its own chart; the body
       * on the yoke's too, and on each stage on the way to it, which leave a
       * sleeve's underarm, where it is joined, to the sleeve's and to its
       * graft's, the cuff turned round at the top. A sleeve set aside is not,
       * on its stages: its underarm, either side of the join, goes first.
       */
      const joins = made.joins.length;
      expect(joins, view.id).toBe(view.kind === "remaining" && view.stageOf !== "joined-yoke" ? 0 : 1);
    }
  });
});

describe("the steps from the hem up, as the panel reads them", () => {
  const { knitted: up, counts } = knit({ construction: "fitted", size: "m", tension, direction: "bottom-up" });
  const pieces = piecesOf(up);
  const at = (progress: number) => positionOf(up.stitches, progress, countedAt({ pieces }, up, progress).index);
  // The first of each run of steps: a run of holds, one a stitch, onto one holder.
  const steps = (type: string) => up.stitches.filter((stitch, id) => stitch.type === type && (up.stitches[id - 1]?.type !== type || up.stitches[id - 1]?.holder !== stitch.holder));

  it("sets each sleeve aside: its underarm either side of the beginning of the round for a graft, the rest for the joining round", () => {
    const [first, sleeve, last] = steps("hold").slice(0, 3).map((step) => at(step.id - 1).holdNext!);
    expect(first).toMatchObject({ holder: "sleeve-left underarm", count: counts.underarm / 2, then: "aside", for: "graft", of: "sleeve-left", at: "underarm-left", ends: false });
    expect(sleeve).toMatchObject({ holder: "sleeve-left", count: counts.sleeve, then: "aside", for: "round", of: "sleeve-left", at: "yoke", ends: false });
    expect(last).toMatchObject({ holder: "sleeve-left underarm", count: counts.underarm / 2, then: "aside", for: "graft", with: counts.underarm / 2, ends: true });
  });

  it("holds the body's underarm in the joining round, and knits on across the sleeve", () => {
    const joining = up.roundPieces.indexOf("yoke");
    const hold = steps("hold").find((step) => step.holder === "body left underarm")!;
    expect(at(hold.id - 1)).toMatchObject({ round: joining + 1, stitchInRound: counts.half / 2, holdNext: { count: counts.underarm, then: "on", for: "graft", of: "body" } });
    const takeUp = up.stitches.find((stitch) => stitch.type === "takeUp" && stitch.holder === "sleeve-left")!;
    expect(at(takeUp.id - 1)).toMatchObject({ round: joining + 1, takeUpNext: { holder: "sleeve-left", count: counts.sleeve, into: "round", of: "sleeve-left" } });
  });

  it("takes each underarm's stitches up onto two needles to graft them, the body's first", () => {
    const grafts = up.stitches.filter((stitch) => stitch.type === "takeUp" && (stitch.holder ?? "").includes("underarm"));
    expect(grafts.map((step) => step.holder)).toEqual(["body left underarm", "sleeve-left underarm", "body right underarm", "sleeve-right underarm"]);
    const [body, sleeve] = grafts.map((step) => at(step.id - 1));
    expect(body).toMatchObject({ stitchInRound: 0, takeUpNext: { into: "graft", of: "body", count: counts.underarm } });
    expect(body.takeUpNext!.second).toBeUndefined();
    expect(sleeve).toMatchObject({ takeUpNext: { into: "graft", second: true, of: "sleeve-left" } });
    expect(body.piece?.id).toBe("underarm-left");
  });

  it("changes needles to cast each piece after the first on, with no rule across the chart", () => {
    const { index } = countedAt({ pieces }, up, 0);
    const changes = needleChangesIn(up.stitches, up.rounds, roundNames(index));
    expect(changes.filter((change) => change.castOn).map((change) => change.where)).toEqual(["Right sleeve, round 1", "Body, round 27"]);
    expect(joinsIn(up.stitches, up.rounds)).toHaveLength(3);
  });

  it("marks the holds in the joining round, nothing cast on after them", () => {
    const holds = holdsIn(up.stitches, up.rounds, pieces);
    expect(holds.map((hold) => [hold.label, hold.count, hold.then])).toEqual([
      ["Left underarm", counts.underarm, "on"],
      ["Right underarm", counts.underarm, "on"],
    ]);
  });

  it("works the short rows each a little short of the last, the other way from the neck down", () => {
    const lengths = turnsIn(up.stitches, up.rounds).map((turn) => turn.length);
    expect(lengths.slice(1)).toEqual([...lengths.slice(1)].sort((a, b) => b - a));
  });

  it("keys each later cast-on as a piece begun, not an underarm, and the grafts as Kitchener stitch", () => {
    const castOn = (piece: string) => up.rounds[up.roundPieces.indexOf(piece)][0];
    for (const piece of ["sleeve-right", "body"]) expect(castOnPartWay(castOn(piece), (id) => up.stitches[id]), piece).toBe(false);
    expect(keyEntryAt(up.stitches, castOn("body"))?.how).toMatch(/cuff/);
    const graft = up.stitches.find((stitch) => stitch.type === "graft")!;
    expect(keyEntryAt(up.stitches, graft.id)).toMatchObject({ id: "graft", label: expect.stringMatching(/Kitchener/) });
    expect(stitchKey(up.stitches).map((entry) => entry.id)).toContain("graft");
  });

  it("keys the top-down underarm cast-on as cast on part way round, as before", () => {
    const down = knit({ construction: "fitted", size: "m", tension }).knitted;
    const underarm = down.stitches.find((stitch, id) => stitch.type === "castOn" && down.stitches[id - 1]?.type === "hold")!;
    expect(castOnPartWay(underarm.id, (id) => down.stitches[id])).toBe(true);
    expect(castOnPartWay(1, (id) => down.stitches[id])).toBe(false);
    expect(keyEntryAt(down.stitches, 1)?.how).toMatch(/neck/);
    expect(joinsIn(down.stitches, down.rounds)).toHaveLength(1);
    expect(holdsIn(down.stitches, down.rounds).every((hold) => hold.then === "castOn")).toBe(true);
  });
});
