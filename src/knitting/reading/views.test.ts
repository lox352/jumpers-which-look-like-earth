import { describe, expect, it } from "vitest";
import { defaultTension, knit, type Construction } from "../../design/grade";
import { type Stitch, isFabric, isMakeOne, isStep, worksInto } from "../pattern/Stitch";
import { boundOff } from "../pattern/kinds";
import { piecesOf } from "../../ui/charting";
import { numberedRows } from "../../ui/chart/chart-scene";
import { countedAt, viewChart } from "./counted";
import { holdRegions } from "./holds";
import { rowNumber } from "./layout";
import { type ChartView, chartViews, viewFollowedAt } from "./views";

/*
 * The chart being knitted shows only what is on the needles, everything it
 * was knitted out of and everything to be knitted out of it: stitches put on
 * hold leave it, and held stitches come onto it only as they are taken up
 * again. Worked out here afresh, by playing the knitting through a stitch at
 * a time, and held against the views at every place a knitter can stop.
 */

const constructions: Construction[] = ["round", "fitted", "raglan"];
const directions = ["top-down", "bottom-up"] as const;

/** What a stitch is knitted out of: what it is worked into. */
const below = (stitches: Stitch[], id: number) => worksInto(stitches[id]).filter((one) => isFabric(stitches[one]));

/**
 * What is on the needles and on hold as the knitting is played through, a
 * step at a time: each stitch made takes the place of those it is worked
 * into, a hold slips one onto its holder, and resuming or taking up a holder
 * puts all of its back.
 */
function* played(stitches: Stitch[]) {
  const live = new Set<number>();
  const held = new Map<string, Set<number>>();
  for (const stitch of stitches) {
    if (stitch.type === "hold") {
      const one = stitch.links[0];
      live.delete(one);
      const holder = stitch.holder ?? "";
      if (!held.has(holder)) held.set(holder, new Set());
      held.get(holder)!.add(one);
    } else if (stitch.type === "resume" || stitch.type === "takeUp") {
      for (const one of held.get(stitch.holder ?? "") ?? []) live.add(one);
      held.delete(stitch.holder ?? "");
    } else if (isFabric(stitch)) {
      for (const one of worksInto(stitch)) live.delete(one);
      if (!boundOff(stitch.type)) live.add(stitch.id);
    }
    yield { progress: stitch.id, live, held: [...held.values()].flatMap((one) => [...one]) };
  }
}

/** Live stitches, all they were knitted out of, and all knitted out of them: through a make-one's bar, but not into a graft or a pick-up. */
const closure = (stitches: Stitch[], live: Iterable<number>): Set<number> => {
  const out = new Set(live);
  const waiting = [...out];
  while (waiting.length > 0) {
    for (const one of below(stitches, waiting.pop()!)) {
      if (out.has(one)) continue;
      out.add(one);
      waiting.push(one);
    }
  }
  const after = new Set(live);
  const first = Math.min(...after);
  for (let id = first + 1; id < stitches.length; id++) {
    const stitch = stitches[id];
    if (!isFabric(stitch) || stitch.type === "graft" || stitch.type === "pickUp" || stitch.type === "pickUpPurl") continue;
    const beside = isMakeOne(stitch) ? stitch.links[stitch.links.length - 1] : undefined;
    if ((beside !== undefined && after.has(beside)) || worksInto(stitch).some((one) => after.has(one))) after.add(id);
  }
  after.forEach((id) => out.add(id));
  return out;
};

/** Where a knitter can stop: after a stitch, or after a run of steps the panel says as one, such as a run of stitches slipped onto one holder. */
const atRest = (stitches: Stitch[], progress: number) => {
  const here = stitches[progress];
  const next = stitches[progress + 1];
  return !isStep(here) || !next || next.type !== here.type || next.holder !== here.holder;
};

describe.each(directions)("knitted %s", (direction) => {
  describe.each(constructions)("the %s yoke's chart", (construction) => {
    const { knitted } = knit({ construction, size: "m", tension: defaultTension, direction });
    const { stitches } = knitted;
    const pieces = piecesOf(knitted);
    const views = chartViews(knitted, pieces);
    const viewAt = (progress: number): ChartView => views[viewFollowedAt(views, knitted, progress)];

    it("shows every stitch on the needles and none on hold, wherever the knitter stops", () => {
      let checked = 0;
      for (const { progress, live, held } of played(stitches)) {
        if (!atRest(stitches, progress)) continue;
        const view = viewAt(progress);
        const changing = isStep(stitches[progress]) || isStep(stitches[progress + 1] ?? stitches[progress]);
        if (!changing && progress % 47 !== 0) continue;
        for (const id of live) expect(view.members.has(id), `live stitch ${id} at ${progress}, on ${view.id}`).toBe(true);
        // A graft's view shows the stitches it fastens off from its first step, as they are taken up off their holders.
        if (view.kind !== "graft") for (const id of held) expect(view.members.has(id), `held stitch ${id} at ${progress}, on ${view.id}`).toBe(false);
        checked++;
      }
      expect(checked).toBeGreaterThan(1000);
      // Every round of a whole jumper played through: 2-4s here, and a slow runner has taken over 5.
    }, 20_000);

    it("shows, after each hold or taking up, what is on the needles, what it was knitted out of and what is to be knitted out of it", () => {
      const changes = stitches.filter(
        (stitch, id) =>
          (stitch.type === "hold" || stitch.type === "takeUp") &&
          atRest(stitches, id) &&
          // Taking stitches up to graft them is the graft's view's.
          stitches.slice(id + 1).find((one) => !isStep(one))?.type !== "graft",
      );
      expect(changes.length).toBeGreaterThan(0);
      let staged = 0;
      for (const { progress, live } of played(stitches)) {
        if (!changes.some((change) => change.id === progress)) continue;
        // Once the stitches cast on in its place are on the needles too.
        let done = progress;
        while (stitches[done + 1] && (stitches[done + 1].type === "castOn" || stitches[done + 1].type === "marker")) done++;
        const view = viewAt(progress);
        if (live.size === 0) {
          // Nothing left on the needles: a piece set aside, and the next piece's chart from then.
          expect(view.kind, `at ${progress}`).toBe("cast");
          continue;
        }
        const castOn = stitches.slice(progress + 1, done + 1).filter(isFabric).map((stitch) => stitch.id);
        const expected = closure(stitches, [...live, ...castOn]);
        expect([...view.members].filter((id) => !expected.has(id)), `${view.id}: more than that`).toEqual([]);
        expect([...expected].filter((id) => !view.members.has(id)), `${view.id}: less than that`).toEqual([]);
        staged++;
      }
      expect(staged).toBeGreaterThan(0);
    });

    it("crosshatches what is to be knitted from held stitches, not the held stitches", () => {
      for (const region of holdRegions(stitches, knitted.holds)) {
        for (const id of region.stitches) expect(region.toKnit.has(id)).toBe(false);
        expect(region.toKnit.size).toBe(region.region.size - region.stitches.length);
      }
    });
  });
});

describe.each(constructions)("the %s yoke knitted from the hem up", (construction) => {
  const { knitted } = knit({ construction, size: "m", tension: defaultTension, direction: "bottom-up" });
  const { stitches } = knitted;
  const pieces = piecesOf(knitted);
  const views = chartViews(knitted, pieces);
  const viewAt = (progress: number) => views[viewFollowedAt(views, knitted, progress)];

  it("keeps the body's chart into the joining round, and brings each sleeve onto it as it is taken up", () => {
    const joining = knitted.rounds[knitted.roundPieces.indexOf("yoke")];
    expect(viewAt(joining[0]).id).toBe("cast-body");
    const step = (type: string, holder: string) => stitches.filter((stitch) => stitch.type === type && stitch.holder === holder).at(-1)!.id;
    const sleeve = (holder: string) => knitted.holds.find((held) => held.holder === holder)!.stitches;
    const underarm = (holder: string) => knitted.holds.find((held) => held.holder === holder)!.stitches;
    // Before the underarm goes on hold the body's chart has it; after, not; then the sleeve comes on, the left and then the right.
    const left = step("hold", "body left underarm");
    expect(underarm("body left underarm").every((id) => viewAt(left - 1).members.has(id))).toBe(true);
    expect(underarm("body left underarm").some((id) => viewAt(left).members.has(id))).toBe(false);
    expect(sleeve("sleeve-left").some((id) => viewAt(left).members.has(id))).toBe(false);
    const takeLeft = step("takeUp", "sleeve-left");
    expect(sleeve("sleeve-left").every((id) => viewAt(takeLeft).members.has(id))).toBe(true);
    expect(sleeve("sleeve-right").some((id) => viewAt(takeLeft).members.has(id))).toBe(false);
    const takeRight = step("takeUp", "sleeve-right");
    expect(viewAt(takeRight).id).toBe("joined-yoke");
    expect(sleeve("sleeve-right").every((id) => viewAt(takeRight).members.has(id))).toBe(true);
    // Each stage is shown under the yoke's tab.
    for (const progress of [left, takeLeft, step("hold", "body right underarm")]) expect(viewAt(progress).stageOf).toBe("joined-yoke");
  });

  it("takes a sleeve off its chart as it is set aside, a holder at a time", () => {
    const holds = stitches.filter((stitch, id) => stitch.type === "hold" && stitch.piece === "sleeve-left" && atRest(stitches, id));
    expect(holds.length).toBe(3);
    const [first, second, last] = holds.map((stitch) => viewAt(stitch.id));
    expect([first.stageOf, second.stageOf]).toEqual(["cast-sleeve-left", "cast-sleeve-left"]);
    expect(first.members.size).toBeGreaterThan(second.members.size);
    expect(last.id).toBe("cast-sleeve-right");
  });

  it("lays each graft out over the body's underarm, with the sleeve's turned round to face it head to head", () => {
    const { view: counted } = countedAt({ pieces }, knitted, 0);
    for (const view of views.filter((one) => one.kind === "graft")) {
      const { layout } = viewChart(knitted, counted, view);
      const fronts = view.generator.map((id) => stitches[id].links[0]);
      const backs = view.generator.map((id) => stitches[id].links[1]);
      // The graft, the two sets of stitches it fastens off, and everything each was knitted out of.
      const expected = new Set(view.generator);
      closure(stitches, fronts).forEach((id) => expected.add(id));
      closure(stitches, backs).forEach((id) => expected.add(id));
      expect(view.members).toEqual(expected);
      expect(layout.cells.size).toBe(view.members.size);
      const at = (id: number) => layout.cells.get(id)!;
      const graftRow = at(view.generator[0]).row;
      expect(layout.turnedAbove).toBe(graftRow);
      view.generator.forEach((id, k) => {
        expect(at(id).row).toBe(graftRow);
        expect([at(fronts[k]).row, at(fronts[k]).column]).toEqual([graftRow - 1, at(id).column]);
        expect([at(backs[k]).row, at(backs[k]).column]).toEqual([graftRow + 1, at(id).column]);
      });
      // Both held rows numbered where they meet: the body's round and the sleeve's grafted together.
      expect(numberedRows(layout)).toEqual(expect.arrayContaining([graftRow - 1, graftRow + 1]));
      const sweater = counted.layout;
      const taken = new Set<string>();
      for (const id of view.members) {
        const cell = at(id);
        const key = `${cell.row}:${cell.column}`;
        expect(taken.has(key), `stitch ${id} at ${key}`).toBe(false);
        taken.add(key);
        const turned = view.turned!.has(id);
        expect(cell.row > graftRow, `stitch ${id}`).toBe(turned);
        // Every row keeps the number of its round, as the knitting counts it.
        if (stitches[id].type !== "graft") expect(rowNumber(layout, cell.row)).toBe(sweater.cells.get(id)!.row);
        // The sleeve's over the graft, upside down: each stitch under what it was knitted out of. (A grafted stitch is between its two, above.)
        if (stitches[id].type === "graft") continue;
        for (const one of below(stitches, id)) {
          if (!view.members.has(one)) continue;
          if (turned) expect(at(one).row, `stitch ${id} under ${one}`).toBeGreaterThan(cell.row);
          else expect(at(one).row, `stitch ${id} over ${one}`).toBeLessThan(cell.row);
        }
      }
    }
  });
});
