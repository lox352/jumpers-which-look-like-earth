import { useCallback, useEffect, useMemo, useState } from "react";
import { countedAt, viewChart } from "../knitting/reading/counted";
import { holdRegions } from "../knitting/reading/holds";
import { makeOnesAtMarkers } from "../knitting/reading/marker-routes";
import { currentRun, positionOf, roundNames, roundWhats, totals, whereYouAre } from "../knitting/reading/progress";
import { keyEntryAt } from "../knitting/reading/stitch-key";
import { type ChartView, chartViews, viewFollowedAt } from "../knitting/reading/views";
import Chart from "./chart/Chart";
import { faceAfter, holdsIn, needleChangesIn, turnsIn } from "./chart/chart-marks";
import ViewTabs from "./chart/ViewTabs";
import { dyed, paletteOf, piecesOf } from "./charting";
import { KeySheet } from "./components/KnitKey";
import KnittingPanel from "./components/KnittingPanel";
import Button from "./components/ui/Button";
import { builtInWorker, builtKept, notKnitted, type Knitted } from "./knitted";
import type { Choice } from "../design/grade";
import type { SweaterStitches } from "../knitting/pattern/knitted";

interface Props {
  knitted: Knitted;
  /** Each fabric stitch's yarn, in the fabric's order. */
  yarnOf: Uint8Array;
  yarns: readonly string[];
  names: readonly string[];
  /** A knit's: how far it has got, and how to move it on. None: a design's charts, to look through before casting it on. */
  knit?: { progress: number; onProgress: (progress: number) => void };
  /** Looking through a design's charts: casting it on. */
  onCastOn?: () => void;
}

const undoLimit = 100;

const percentKnitted = (worked: number, percent: number) => `${worked > 0 && percent < 1 ? "Under 1" : Math.floor(percent)}%`;

/**
 * The charts, once the knitting itself - every stitch and step - has come
 * from the worker, which sends it only for them (see builtInWorker): at once
 * when they are shown again, back at the needles from the jumper so far.
 */
export function ChartPage(props: Props) {
  const { choice } = props.knitted;
  const [got, setGot] = useState<{ choice: Choice; built?: SweaterStitches; error?: string }>(() => ({ choice, built: builtKept(choice) }));
  useEffect(() => {
    let live = true;
    builtInWorker(choice).then(
      (built) => live && setGot((old) => (old.choice === choice && old.built === built ? old : { choice, built })),
      (e: unknown) => live && setGot({ choice, error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      live = false;
    };
  }, [choice]);
  const here = got.choice === choice ? got : undefined;
  if (here?.built) return <Charts {...props} built={here.built} />;
  return <p className={here?.error ? "status error" : "status"}>{here?.error ? notKnitted(here.error) : "Charting it…"}</p>;
}

/**
 * The charts, as Sweat Shop has them: every stitch of the jumper in the yarn
 * the Earth puts under it, a tab a view - from the neck, then the body and
 * each sleeve as they are taken up - and, knitting, the panel that says what
 * the next stitches are, with the chart following the needle.
 */
function Charts({ knitted, built, yarnOf, yarns, names: yarnNames, knit, onCastOn }: Props & { built: SweaterStitches }) {
  // Its pieces, as its pattern names them: see piecesOf.
  const pieces = piecesOf(built);
  const pattern = useMemo(() => ({ pieces }), [pieces]);
  const last = built.stitches.length - 1;
  const progress = Math.min(knit?.progress ?? 0, last);
  const [history, setHistory] = useState<number[]>([]);
  // A knit opens at the needles; a design's charts are only looked through.
  const [knitting, setKnitting] = useState(!!knit);
  const [chosenView, setChosenView] = useState<string>();
  const [keyOpen, setKeyOpen] = useState(false);
  const closeKey = useCallback(() => setKeyOpen(false), []);

  const onProgress = knit?.onProgress;
  const moveTo = useCallback((next: number) => onProgress?.(Math.max(0, Math.min(next, last))), [onProgress, last]);
  const setProgress = useCallback(
    (next: number) => {
      setHistory((past) => [...past.slice(-(undoLimit - 1)), progress]);
      moveTo(next);
    },
    [moveTo, progress],
  );
  const undo = useCallback(() => {
    const previous = history.at(-1);
    if (previous === undefined) return;
    moveTo(previous);
    setHistory((past) => past.slice(0, -1));
  }, [history, moveTo]);
  useEffect(() => {
    if (knitting) setChosenView(undefined);
    setKeyOpen(false);
  }, [knitting]);

  // The yarns: a slot each, and the stitches in them. The shape of the chart is read off the knitting, which only changes with the size.
  const palette = useMemo(() => paletteOf(yarns, yarnNames), [yarns, yarnNames]);
  const stitches = useMemo(() => dyed(built.stitches, knitted.fabric.ids, yarnOf), [built, knitted.fabric.ids, yarnOf]);

  const { view: counted, index } = countedAt(pattern, built, progress);
  const holds = useMemo(() => holdRegions(built.stitches, built.holds), [built]);
  const views = useMemo(() => chartViews(built, pieces), [built, pieces]);
  const knittingIn = views[viewFollowedAt(views, built, progress)];
  const finished = useMemo(() => views.filter((one) => !one.stageOf), [views]);
  const tabOf = (view?: ChartView) => view?.stageOf ?? view?.id;
  const chosen = !knitting ? views.find((one) => one.id === chosenView) : undefined;
  const shownView = chosen && chosen.id !== tabOf(knittingIn) ? chosen : knittingIn;
  const chart = shownView ? viewChart(built, counted, shownView) : { layout: counted.layout, markers: counted.markers };
  // A view after the first opens where the knitting comes to it - the divide, a pick-up, the joining round, a graft - at its first stitch on the chart.
  let opensAt: number | undefined;
  if (shownView && shownView !== views[0])
    for (let id = shownView.begins; id < built.stitches.length && opensAt === undefined; id++) if (chart.layout.cells.has(id)) opensAt = id;
  const makeOnes = useMemo(() => makeOnesAtMarkers({ stitches: built.stitches, knitting: built.knitting }), [built]);

  const names = useMemo(() => roundNames(index), [index]);
  const whats = useMemo(() => roundWhats(index), [index]);
  const counts = totals(index, progress);
  const position = positionOf(stitches, progress, index);
  const turnIds = useMemo(() => built.stitches.filter((stitch) => stitch.type === "turn").map((stitch) => stitch.id), [built]);
  const face = faceAfter(turnIds, progress);
  const run = currentRun(stitches, progress, index);
  const currentStitch = run ? keyEntryAt(stitches, run.startId)?.id : undefined;

  return (
    <div className={knitting ? "chart-screen knit-screen" : "chart-screen knit-screen is-looking"}>
      <section className="section chart-page" data-view={shownView?.id} aria-label="Chart">
        {!knitting && finished.length > 1 && shownView && (
          <ViewTabs views={finished} shown={tabOf(shownView)!} current={tabOf(knittingIn)} onShow={setChosenView} />
        )}
        <Chart
          key={shownView?.id}
          stitches={stitches}
          rounds={counted.rounds}
          layout={chart.layout}
          markers={chart.markers}
          palette={palette}
          progress={progress}
          follow={knitting}
          opensAt={opensAt}
          onJump={knitting ? setProgress : undefined}
          labels={whats}
          names={names}
          pieces={pieces}
          kinds={counted.kinds}
          roundPieces={counted.pieces}
          holdRegions={holds}
        />
      </section>
      {knitting ? (
        <KnittingPanel
          stitches={stitches}
          index={index}
          palette={palette}
          progress={progress}
          setProgress={setProgress}
          onStop={() => setKnitting(false)}
          canUndo={history.length > 0}
          onUndo={undo}
          onOpenKey={() => setKeyOpen(true)}
          makeOnesAtMarkers={makeOnes}
        />
      ) : (
        <section className="stage-bar look-bar" aria-label={knit ? "Your progress" : "Casting on"}>
          <div className="stage-bar-text">
            {knit ? (
              <>
                <strong>{position.finished ? "Finished" : whereYouAre(position)}</strong>
                <span className="quiet">{position.finished ? "100%" : percentKnitted(counts.worked, counts.percent)} knitted</span>
              </>
            ) : (
              <>
                <strong>Every stitch of this design</strong>
                <span className="quiet">Cast it on to knit along the chart</span>
              </>
            )}
          </div>
          <Button variant="quiet" onClick={() => setKeyOpen(true)}>
            Key
          </Button>
          {knit ? (
            <Button variant="primary" onClick={() => setKnitting(true)}>
              {position.finished ? "See the last stitch" : counts.worked > 0 ? "Keep knitting" : "Start knitting"}
            </Button>
          ) : (
            onCastOn && (
              <Button variant="primary" onClick={onCastOn}>
                Cast on this jumper
              </Button>
            )
          )}
        </section>
      )}
      {keyOpen && (
        <KeySheet
          stitches={stitches}
          palette={palette}
          current={currentStitch}
          needles={needleChangesIn(stitches, built.rounds, names)}
          holds={holdsIn(stitches, built.rounds, pieces)}
          turns={turnsIn(stitches, built.rounds)}
          face={face}
          onClose={closeKey}
        />
      )}
    </div>
  );
}
