import React, { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Stitch, isStep, worksInto } from "../../knitting/pattern/Stitch";
import { type ChartLayout, layOutSweater } from "../../knitting/reading/layout";
import { scrollAcross } from "./scroll-corner";
import type { MarkerLine } from "../../knitting/reading/view";
import type { RoundKind } from "../../knitting/pattern/rounds";
import { Palette, yarnFor } from "../../knitting/reading/palette";
import ChartTiles, { type TilesHandle } from "./ChartTiles";
import ChartNotes from "./ChartNotes";
import { sceneFor } from "./view-scene";
import { type ChartOverlay, defaultColours, leftMargin } from "./chart-painter";
import { StitchLegend, TextRound } from "./ChartHelp";
import { faceAfter, otherFaceRows } from "./chart-marks";
import { type HoldRegion, knittedFromHeld, onHoldAt } from "../../knitting/reading/holds";
import StitchPicker from "./StitchPicker";
import { type Tap, Taps } from "./taps";
import { keyEntryAt } from "../../knitting/reading/stitch-key";
import { useSettings } from "../settings";
import type { Design } from "../../knitting/pattern/design";
import { usePinchZoom } from "./usePinchZoom";
import { Glide } from "./glide";
import { leastCell, maxCell, minCell, stepCell } from "./zoom";
import Button from "../components/ui/Button";
import "./Chart.css";

/**
 * How far above the panel the stitch being worked should sit: a quarter of
 * the way up what shows of the chart, so there is more of what has been
 * knitted in view and less of what is to come. Never under five rounds,
 * so the round you are on and the few just finished are clear of the panel
 * however short the window.
 */
const clearance = 5;
const lift = (showing: number, cell: number, share = 0.25) => Math.max(clearance * cell, showing * share);

/** Whether a pointer is on what floats over the chart - the bubble a tap opens - and not the chart itself. */
const overChart = (target: EventTarget) => target instanceof Element && target.closest(".stitch-picker") !== null;

const reducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/*
 * The size of stitch the knitter last left the chart at, kept on this
 * device, so that the chart opens at it again rather than at the size it
 * starts at: a knitter who reads it larger, or smaller, set it so every
 * time they opened it. Only a size a stitch is drawn at whole - its rules
 * and symbol - is kept: zoomed out past that, to see the whole of a round,
 * is a look, not a way to knit from, and the chart opens at the size before.
 */
const zoomKey = "chartZoom";
const startingZoom = 16;
const keptZoom = (): number => {
  try {
    const kept = Number(localStorage.getItem(zoomKey));
    return Number.isInteger(kept) && kept >= minCell && kept <= maxCell ? kept : startingZoom;
  } catch {
    return startingZoom;
  }
};
const keepZoom = (cell: number) => {
  if (cell < minCell) return;
  try {
    localStorage.setItem(zoomKey, String(Math.round(cell)));
  } catch {
    // Still at that size for this visit; it just won't be remembered.
  }
};

/**
 * A colour from the stylesheet, so the canvas is painted in the same palette
 * as everything round it. Read once and remembered: asking for it forces a
 * style recalculation, and this is on the path of every stitch worked.
 */
const tokens = new Map<string, string>();
const token = (name: string, fallback: string): string => {
  const known = tokens.get(name);
  if (known) return known;
  const value =
    getComputedStyle(document.documentElement).getPropertyValue(name).trim() ||
    fallback;
  tokens.set(name, value);
  return value;
};

interface ChartProps {
  stitches: Stitch[];
  rounds: number[][];
  palette: Palette;
  progress: number;
  /** Mark the next stitch and keep it in view. */
  follow?: boolean;
  /** What each round is, beside its name: "dividing round", "OXO, row 5". See progress.roundWhats. */
  labels?: string[];
  /**
   * Makes the chart tappable: tap a stitch to carry on from it. Given the
   * progress to move to, which is the stitch before the one tapped.
   */
  onJump?: (progress: number) => void;
  /**
   * A tap gives the stitch to whoever asks, and no bubble opens: choosing a
   * stitch for its wool, where the chart is being coloured and not knitted.
   */
  onPick?: (id: number) => void;
  /** What the pattern says about its stitches, for the symbol key. */
  stitchNotes?: Design["stitchNotes"];
  /** How far up the window the followed stitch sits, as a share of it. */
  followAt?: number;
  /**
   * A stitch to bring into view, in place of the next to be knitted, where
   * the chart is being looked over and not knitted: the first of a wool
   * chosen, say. The chart goes to it as it does to a stitch followed.
   */
  showAt?: number;
  /**
   * Where the chart opens, when the knitting is not on it, in place of its
   * foot: the first stitch of a view the knitting comes to part way through -
   * the body's divide, a sleeve's pick-up, the joining round, a graft.
   */
  opensAt?: number;
  /** Painted over the chart: a heat map of the knitter's pace, say. */
  overlay?: ChartOverlay;
  /** More to say about a tapped stitch. */
  pickerNote?: (id: number) => React.ReactNode;
  /** The sweater's pieces, to name the sleeve whose stitches go on hold. */
  pieces?: { id: string; label: string }[];
  /** Which of the rounds are short rows: see Needles.row. */
  kinds?: RoundKind[];
  /** The piece each round belongs to, for laying the whole sweater out as one chart. */
  roundPieces?: string[];
  /** What each round is called in the knitting: "Body, round 23". */
  names?: string[];
  /** The knitting's held regions, to mark as on hold while they are. See holds.ts. */
  holdRegions?: HoldRegion[];
  /**
   * The chart already laid out from these rounds, as the knitting's view of
   * them is - cut and turned at the beginning of the round in force - rather
   * than laid out here. See reading/view.
   */
  layout?: ChartLayout;
  /** The stitch markers on the needles, each a line up the chart: see reading/view. */
  markers?: MarkerLine[];
}

/**
 * The chart, in a window of its own that scrolls both ways, painted on
 * canvas tiles a piece at a time as they come into view: see TileView.
 *
 * On the hat site it began as a CSS grid holding one div per stitch, and
 * here it was one vector drawing; either way every stitch worked rebuilt
 * the whole of it, which for a sweater's forty thousand stitches is most of
 * a second on a phone. The tiles repaint only what a stitch changes.
 *
 * The columns no row in view has a stitch in close up, so that what is on
 * screen stands side by side as it does on the needles, and so do the rows
 * no column on screen has a stitch in: see column-window. Zooming changes
 * only what is inside the window, never the page.
 */
const Chart: React.FC<ChartProps> = ({
  stitches,
  rounds,
  palette,
  progress,
  follow = false,
  labels,
  stitchNotes,
  onJump,
  onPick,
  overlay,
  pickerNote,
  followAt,
  showAt,
  opensAt,
  pieces,
  kinds,
  roundPieces,
  names,
  holdRegions,
  layout: given,
  markers,
}) => {
  const [picked, setPicked] = useState<number>();
  const makeOneLean = stitchNotes?.m1?.lean;
  const closePicker = useCallback(() => setPicked(undefined), []);
  const [zoom, setZoom] = useState(keptZoom);
  const { highContrast: contrast, writtenRounds } = useSettings();
  const [textRound, setTextRound] = useState(1);
  const [showText, setShowText] = useState(false);
  const cellSize = contrast ? Math.max(28, zoom) : zoom;
  const shownPalette = useMemo(() => contrast ? Object.fromEntries(
    Object.entries(palette).map(([key, yarn]) => [key, { ...yarn, hex: "#ffffff" }]),
  ) : palette, [palette, contrast]);
  const yarnLabels = useMemo(() => {
    const names = [...new Set(Object.values(palette).map(yarn => `${yarn.name}|${yarn.hex}`))];
    return Object.fromEntries(Object.entries(palette).map(([key, yarn]) => [key, String(names.indexOf(`${yarn.name}|${yarn.hex}`) + 1)]));
  }, [palette]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  /*
   * The least the chart zooms out to: its whole width fitting the box, read
   * from the box as it is now - see zoom. Found once the scene below is,
   * hence a ref.
   */
  const leastRef = useRef<() => number>(() => minCell);
  const least = useCallback(() => leastRef.current(), []);
  /* Zoomed right out, the chart is kept fitting the box as the box changes size: see below. */
  const fitted = useRef(false);
  const zoomTo = useCallback((cell: number) => {
    fitted.current = cell <= least();
    setZoom(cell);
    keepZoom(cell);
  }, [least]);
  /*
   * The tiles, where the columns and rows are closed up: where a stitch is
   * comes from them rather than from the layout, and a zoom settles about the
   * column and row it began in rather than in proportion.
   */
  const tilesRef = useRef<TilesHandle>(null);
  // A tap on a stitch, read from the pointer that makes it rather than the click after it: see taps.ts.
  const [taps] = useState(() => new Taps((x, y) => tilesRef.current?.stitchAt(x, y)));
  const placeAfter = useCallback(
    (x: number, y: number, screenX: number, screenY: number) => tilesRef.current?.zoomedTo(x, y, screenX, screenY),
    [],
  );
  const zoomAt = usePinchZoom(scrollRef, sheetRef, cellSize, zoomTo, placeAfter, least);
  // Anything over the chart outside the tiles, the picker, is placed again when the columns or rows move.
  const [, moved] = useReducer((count: number) => count + 1, 0);
  /*
   * The cell size the follow below reads, kept out of its dependencies: a
   * zoom leaves the chart where it lands, and only knitting moves it.
   */
  const cellNow = useRef(cellSize);
  cellNow.current = cellSize;
  /*
   * The stitch to be worked next. When a step comes first - a sleeve going on
   * hold part way round, a change of needles - it is the stitch after the
   * step: a step has no cell to mark, and the knitting goes on from there.
   */
  const afterStep = useMemo(() => {
    let id = progress + 1;
    while (stitches[id] && isStep(stitches[id])) id++;
    return id;
  }, [progress, stitches]);
  /*
   * Scrolled away from the stitch being worked, to look along the chart, the
   * way back to it without knitting on: a tap knits a run, and the next is
   * aimed at, but the chart may be wanted at the stitch before then. Which
   * way it is, while it is out of sight: see TileView.onAway. Only for the
   * knitting: a stitch the chart is asked to show is not one to go back to.
   */
  const backable = follow && showAt === undefined && !onPick;
  const [away, setAway] = useState<number>();
  useEffect(() => {
    if (!backable) setAway(undefined);
  }, [backable]);
  // The way it was last, for the arrow while the way back fades out.
  const [pointing, setPointing] = useState(0);
  useEffect(() => {
    if (away !== undefined) setPointing(away);
  }, [away]);

  /*
   * The whole sweater, every stitch over the stitch it was worked into: the
   * yoke, and the body and the sleeves side by side above it; see
   * layOutSweater. The stitch ids are the sweater's own, so progress, the
   * next stitch and a jump all mean what they mean anywhere else on the site.
   */
  const laid = useMemo(
    () => given ?? layOutSweater(stitches, rounds, kinds, roundPieces),
    [given, stitches, rounds, kinds, roundPieces],
  );
  /*
   * A chart shows the knitting from the side you are working on, as the hat
   * site's does. A short row purled back is worked with the wrong side
   * towards you, so while you are on one the chart turns over with you, and
   * reads right to left along it as every row does; working the turn turns
   * it over, and undoing the turn turns it back.
   */
  const turnIds = useMemo(
    () => stitches.filter((stitch) => stitch.type === "turn").map((stitch) => stitch.id),
    [stitches],
  );
  const face = faceAfter(turnIds, progress);
  /*
   * Turned over with it - the line to the left of a column, to the left of
   * the column on its other side, row by row too - and every stitch drawn as
   * it looks from there, with the steps and the marks on it: made once for
   * the view and the side it is seen from, however many times the chart is
   * made for it (see sceneFor).
   */
  const {
    layout,
    scene,
    markers: markerLines,
    needles,
    joins,
    holds,
    turns,
  } = useMemo(
    () => sceneFor(laid, { stitches, rounds, face, makeOneLean, markers, names, pieces, holdRegions }),
    [laid, stitches, rounds, face, makeOneLean, markers, names, pieces, holdRegions],
  );
  /*
   * Where the needle is on this chart, and so which round the knitting is
   * in. The stitch after a step may not be on it: a sleeve going on hold is
   * followed by the underarm cast on in its place, which is on the chart of
   * what is left on the needles, not shown until the step is taken. It is
   * then the last stitch worked before the step.
   */
  const needle = useMemo(() => {
    if (layout.cells.has(afterStep)) return afterStep;
    let id = Math.min(progress, stitches.length - 1);
    while (id > 0 && isStep(stitches[id])) id--;
    return layout.cells.has(id) ? id : afterStep;
  }, [afterStep, layout, progress, stitches]);
  /*
   * A stitch to put on hold next is one already made, in the round below:
   * the step that holds it says which, and its bracket is painted the colour
   * a stitch to work is outlined in.
   */
  const holding = useMemo(() => {
    const next = stitches[progress + 1];
    const held = next?.type === "hold" ? worksInto(next)[0] : undefined;
    return held !== undefined && layout.cells.has(held) ? held : undefined;
  }, [layout, progress, stitches]);
  /*
   * Where the knitting is, on this chart: at the needle, but for a stitch to
   * put on hold. There it is the stitch to be knitted into that one when its
   * piece is taken up, in the cell over the bracket - the stitch is in hand
   * twice, held and then knitted - and nothing is outlined: the bracket is
   * its mark.
   */
  const here = useMemo(() => {
    if (holding === undefined) return needle;
    const over = knittedFromHeld(stitches, holding);
    return over !== undefined && layout.cells.has(over) ? over : holding;
  }, [holding, layout, needle, stitches]);
  /*
   * The stitch the chart goes to and keeps in view: the next to be worked,
   * while it is knitted, or one it is asked to show. Looked around and not
   * knitted, the next stitch is only marked, so that where the knitting has
   * got to is never lost from the chart (see TileView's mark).
   */
  const nextId = showAt ?? (follow ? here : undefined);
  /*
   * And every stitch is drawn as it looks from the side shown: from the right
   * side, as it is there, the rows purled back from the wrong side knits like
   * the rest; from the wrong side, as its pair from behind - see sides.ts. The
   * rounds worked with the other side towards you are hatched, because each
   * stitch there was worked as the opposite of what it shows.
   */
  // Only the rounds on this chart: a sleeve's says nothing of the short rows at the neck.
  const shownRounds = useMemo(() => {
    const rounds = new Set<number>();
    laid.cells.forEach((at) => rounds.add(at.round));
    return rounds;
  }, [laid]);
  const hatch = useMemo(() => otherFaceRows(laid.roundRows, kinds ?? [], face, shownRounds), [laid, kinds, face, shownRounds]);
  /*
   * The regions on hold where the knitting has got to: from the step that
   * held each to the step that takes it up again. Kept the same object
   * between those steps, so the chart is not redrawn on every stitch.
   */
  const heldNow = (holdRegions ? onHoldAt(holdRegions, progress) : []).map((region) => region.heldAt).join(",");
  const onHold = useMemo(() => {
    const now = new Set(heldNow.split(",").filter(Boolean).map(Number));
    return (holdRegions ?? []).filter((region) => now.has(region.heldAt));
  }, [holdRegions, heldNow]);
  // Crosshatched: what is to be knitted from the stitches on hold, not the stitches themselves, which are knitted and only wait.
  const onHoldSets = useMemo(() => onHold.map((region) => region.toKnit), [onHold]);
  leastRef.current = () => {
    const box = scrollRef.current;
    if (!box) return minCell;
    const style = getComputedStyle(box);
    const room = box.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
    return leastCell(room, layout.columns, new Set(scene.breaks.filter((one) => one.apart).map((one) => `${one.right}:${one.left}`)).size);
  };
  // As the box changes width - a phone turned, the knitting opened - a chart zoomed right out is zoomed to fit it again.
  useEffect(() => {
    const box = scrollRef.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    let width = box.clientWidth;
    const watch = new ResizeObserver(() => {
      if (box.clientWidth === width) return;
      width = box.clientWidth;
      if (fitted.current) setZoom(least());
    });
    watch.observe(box);
    return () => watch.disconnect();
  }, [least]);
  /*
   * The words and figures on the chart - its round numbers, a yarn's number -
   * are drawn in the page's own face. Painted before that face has arrived,
   * a tile draws them in another and is never painted again, as nothing it
   * shows has changed: so once the faces still on their way have arrived,
   * the chart is painted afresh.
   */
  const [facesIn, faceArrived] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    const faces = typeof document === "undefined" ? undefined : document.fonts;
    if (!faces || faces.status === "loaded") return;
    let live = true;
    faces.ready.then(() => live && faceArrived());
    return () => {
      live = false;
    };
  }, []);
  const colours = useMemo(
    () => ({
      ...defaultColours,
      ground: token("--paper-raised", defaultColours.ground),
      paper: token("--paper", defaultColours.paper),
      ink: token("--ink", defaultColours.ink),
      faint: token("--ink-faint", defaultColours.faint),
      font: token("--body", defaultColours.font),
    }),
    // A new object each time a face arrives: see facesIn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [facesIn],
  );

  /*
   * A chart is read from the bottom right, so that is where it opens. Only
   * once: after that the knitter's own scrolling, and the follow below, decide
   * where it sits.
   */
  const opened = useRef(false);
  /*
   * Looked around part way through, though, it opens where the knitting has
   * got to, as the knitting does: the next stitch in the middle across, its
   * round a little up from the foot. Coming back to the chart is coming back
   * to your place in it, not to the cast-on, however far up you are. And a
   * view the knitting is not on opens where the knitting comes to it, if it
   * is given: an underarm's at its graft, not at the hem a hundred rows
   * below.
   */
  const looking = nextId === undefined && !onPick;
  const openAt = !looking ? undefined : progress > 0 && layout.cells.has(here) ? here : opensAt !== undefined && layout.cells.has(opensAt) ? opensAt : undefined;
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || opened.current) return;
    opened.current = true;
    scroller.scrollLeft = scrollAcross(scroller)[1];
    scroller.scrollTop = scroller.scrollHeight;
    const sheet = sheetRef.current;
    if (openAt === undefined || !sheet) return;
    const cell = cellNow.current;
    const inBox = { x: scroller.clientWidth / 2 - cell / 2, y: scroller.clientHeight - lift(scroller.clientHeight, cell) - cell };
    const placed = tilesRef.current?.jumpTo(openAt, inBox);
    if (!placed) return;
    scroller.scrollTo({ left: sheet.offsetLeft + placed.x - inBox.x, top: Math.max(placed.y - inBox.y, 0), behavior: "instant" });
    // Once, as it opens: see opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const at = nextId === undefined ? undefined : layout.cells.get(nextId);

  /*
   * Keep the stitch being worked in the middle, sideways, so the chart follows
   * the knitter rather than having to be hunted for, and up and down too, in
   * the same call: its round a few rows up from the bottom edge. A smooth
   * scroll of a box cancels any other still under way in it, so the two
   * directions cannot be sent separately. The round only changes once a
   * round, so within one this moves only sideways.
   */
  const aimedAt = useRef<{ left: number; top: number; behavior: ScrollBehavior }>();
  /*
   * A smooth aim glides there, the scroll written frame by frame from here
   * rather than left to the browser, whose smooth scroll is carried off by
   * the columns opening on the way: see glide.
   */
  const glide = useRef<Glide>();
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    const made = new Glide(scroller, () => {
      // What was held taken into the scroll as it glides (see TileView.absorb): the way there, and where it goes, moved on by as much.
      const by = tilesRef.current?.scrolled();
      if (!by || (!by.left && !by.top)) return;
      made.shift(by);
      const aimed = aimedAt.current;
      if (aimed) aimedAt.current = { ...aimed, left: aimed.left + by.left, top: aimed.top + by.top };
      tilesRef.current?.aimAgain();
    });
    glide.current = made;
    return () => {
      made.destroy();
      glide.current = undefined;
    };
  }, []);
  /** The box sent where it was last aimed: gliding, or there at once. */
  const send = useCallback(() => {
    const scroller = scrollRef.current;
    const aimed = aimedAt.current;
    if (!scroller || !aimed) return;
    if (aimed.behavior === "smooth" && glide.current) glide.current.to(aimed);
    else {
      glide.current?.stop();
      scroller.scrollTo({ left: aimed.left, top: aimed.top, behavior: "instant" });
    }
  }, []);
  /**
   * Where the box can go of `to`: aimed past an end, a glide would go
   * straight there across and up the chart together, and the box, held at
   * the end, go on only up - turning a corner, a round's first stitch at the
   * chart's edge a row further up.
   */
  const reachable = useCallback((to: { left: number; top: number }) => {
    const scroller = scrollRef.current;
    if (!scroller) return to;
    const [lowest, highest] = scrollAcross(scroller);
    const deepest = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    return { left: Math.min(highest, Math.max(lowest, to.left)), top: Math.min(deepest, Math.max(0, to.top)) };
  }, []);
  const aim = useCallback(
    (behavior: ScrollBehavior, afresh = false) => {
      const scroller = scrollRef.current;
      const sheet = sheetRef.current;
      if (!scroller || !sheet || nextId === undefined || !at) return;
      const cell = cellNow.current;
      // Where in the box the stitch goes: the middle across, its round a little up from the foot.
      const inBox = { x: scroller.clientWidth / 2 - cell / 2, y: scroller.clientHeight - lift(scroller.clientHeight, cell, followAt) - cell };
      /*
       * Sent where the stitch will come to rest: where it is drawn now if on
       * screen, held still there as the lines move, and where it will be
       * once there if out of sight, the lines then showing laid out as they
       * will be (see TileView.aimTo); or, sent straight to a chart laid out
       * afresh, laid out first as the box needs it there (see
       * TileView.jumpTo).
       */
      if (!afresh) {
        const to = tilesRef.current?.aimTo(nextId, inBox);
        if (!to) return;
        aimedAt.current = { ...reachable(to), behavior };
        send();
        return;
      }
      const placed = tilesRef.current?.jumpTo(nextId, inBox);
      if (!placed) return;
      aimedAt.current = {
        // From the same edge as the sheet's offset in the box, whichever it is scrolled from: see scroll-corner.
        left: sheet.offsetLeft + placed.x - inBox.x,
        top: Math.max(placed.y - inBox.y, 0),
        behavior,
      };
      send();
    },
    [at, followAt, nextId, reachable, send],
  );
  /*
   * Where the box was last sent, and sent on from there when the stitch it
   * was sent to is moved across on the way: by the columns being kept from
   * carrying the chart's right-hand edge into the box, which outranks holding
   * the stitch still. See TileView.keepColumnsInBox. Told of nothing moved,
   * the sheet having grown under a glide, there is nothing to do: the glide
   * writes the scroll afresh every frame.
   */
  /** Sent instead where the stitch it is going to is now found to come to rest: see TileView.aimTo. */
  const aimMoved = useCallback((to: { left: number; top: number }) => {
    const aimed = aimedAt.current;
    if (!aimed) return;
    aimedAt.current = { ...aimed, ...reachable(to) };
    send();
  }, [reachable, send]);
  const targetMoved = useCallback((by: number) => {
    const aimed = aimedAt.current;
    if (!aimed || (by === 0 && glide.current?.going)) return;
    aimedAt.current = { ...aimed, left: aimed.left + by };
    send();
  }, [send]);
  /*
   * The first aim, as the chart opens - on a view of its own after the
   * knitting moves to another - goes straight there: there is nothing on
   * screen yet to follow on from, and the chart is still being sized for
   * where it is going, which a smooth scroll under way would be thrown by.
   * So does the first on a chart laid out afresh - cut at a new beginning
   * of the round, or turned over for a short row - where the box's scroll
   * was a place on the chart as it was, and gliding on from it would go
   * from nowhere on this one. Either way the chart is laid out first as
   * the box will need it there, so that it is not sent past the chart's
   * edge (see TileView.jumpTo).
   */
  const aimedOn = useRef<ChartLayout>();
  useEffect(() => {
    if (!at) return;
    const afresh = aimedOn.current !== layout;
    aim(reducedMotion() || aimedOn.current !== layout ? "auto" : "smooth", afresh);
    aimedOn.current = layout;
  }, [aim, at, layout]);
  /*
   * The next round's beginning, painted ahead a moment after each stitch,
   * while the knitting is along this one: going on to it is going to the
   * chart's far side, all of it to paint in the frame the box gets there,
   * after the tap that ends a round. See TileView.warm. Only where the
   * knitting is done: the jumper's page's window of the chart, following
   * the stitch too, never goes on to the next round while it is open.
   */
  const nextRound = useMemo(() => {
    if (!backable || !onJump) return undefined;
    const round = layout.cells.get(needle)?.round;
    let id = round === undefined ? undefined : rounds[round]?.[0];
    while (id !== undefined && stitches[id] && isStep(stitches[id])) id++;
    return id !== undefined && layout.cells.has(id) ? id : undefined;
  }, [backable, onJump, layout, needle, rounds, stitches]);
  useEffect(() => {
    if (nextRound === undefined) return;
    const warm = setTimeout(() => {
      const scroller = scrollRef.current;
      if (!scroller) return;
      const cell = cellNow.current;
      tilesRef.current?.warm(nextRound, { x: scroller.clientWidth / 2 - cell / 2, y: scroller.clientHeight - lift(scroller.clientHeight, cell, followAt) - cell });
    }, 900);
    return () => clearTimeout(warm);
  }, [nextRound, progress, followAt]);

  /*
   * When the knitting stops, the box is no longer being sent anywhere: the
   * stitch it was sent to is let go of at once, not at rest, so that columns
   * opening as you scroll straight away can't send the box back to it.
   */
  useEffect(() => {
    if (at) return;
    if (!aimedAt.current) return;
    aimedAt.current = undefined;
    glide.current?.stop();
    tilesRef.current?.hold(undefined);
  }, [at]);

  /*
   * When the window changes size. Scroll positions are counted from the top
   * left, so on their own they hold the top left corner still, and a window
   * grown even for a moment, as a phone may while it takes a screenshot, has
   * its scroll cut back to fit and left there when it shrinks again. But a
   * chart is read from the bottom right: that is the corner to hold. So the
   * window keeps the distance it had from the chart's bottom and right edges,
   * as last seen at its settled size, or, while you knit, re-aims at the
   * stitch; the panel it sits above can grow after the aim (fonts arriving on
   * a fresh load, a hint or a turn, a rotation), which on the first round
   * would leave the stitch just below the window.
   *
   * Not when the knitting opens or closes, though, which moves the window on
   * purpose and holds the chart where it was by itself.
   */
  const aimRef = useRef(aim);
  aimRef.current = aim;
  const followingRef = useRef(false);
  followingRef.current = at !== undefined;
  const toggled = useRef(false);
  const wasFollowing = useRef(follow);
  useLayoutEffect(() => {
    if (wasFollowing.current === follow) return;
    wasFollowing.current = follow;
    // For the resize this commit makes, which is seen in the frame after it.
    toggled.current = true;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        toggled.current = false;
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [follow]);
  useEffect(() => {
    const scroller = scrollRef.current;
    const sheet = sheetRef.current;
    if (!scroller || !sheet || typeof ResizeObserver === "undefined") return;
    let width = scroller.clientWidth;
    let height = scroller.clientHeight;
    let right = 0;
    let bottom = 0;
    const settled = () => scroller.clientWidth === width && scroller.clientHeight === height;
    const note = () => {
      right = scrollAcross(scroller)[1] - scroller.scrollLeft;
      bottom = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
    };
    note();
    // A scroll the browser makes to fit a window mid-resize is not yours.
    const onScroll = () => {
      if (settled()) note();
    };
    const watch = new ResizeObserver(() => {
      // Only the chart changed, in a zoom: where it landed is where it is.
      if (settled()) {
        note();
        return;
      }
      width = scroller.clientWidth;
      height = scroller.clientHeight;
      if (toggled.current) {
        toggled.current = false;
        note();
      } else if (followingRef.current) {
        /*
         * Aimed again as it was last aimed: a smooth scroll under way, to the
         * next round say while the panel below changes height for it, goes on
         * smoothly to where the stitch now is, rather than being cut short
         * by a jump there.
         */
        aimRef.current(aimedAt.current?.behavior === "smooth" && !reducedMotion() ? "smooth" : "auto");
      } else {
        scroller.scrollLeft = scrollAcross(scroller)[1] - right;
        scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight - bottom;
      }
    });
    watch.observe(scroller);
    watch.observe(sheet);
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      watch.disconnect();
      scroller.removeEventListener("scroll", onScroll);
    };
  }, []);

  /** A stitch tapped: given to whoever asks for it, or its bubble opened - or closed again, tapped a second time. */
  const take = (tap: Tap | undefined) => {
    if (!tap) return;
    if (onPick) {
      if (tap.id !== undefined) onPick(tap.id);
      return;
    }
    setPicked((was) => (tap.id === was ? undefined : tap.id));
  };

  // The round in hand: the needle's, where the chart is at a stitch to put on hold, which is of another round.
  const focusRound = (at && holding !== undefined && nextId === here ? layout.cells.get(needle) : at)?.round;

  if (layout.rows === 0) return <p>This pattern has no stitches to chart.</p>;

  return (
    <div className="chart-frame">
      {contrast && <ul className="chart-yarn-numbers">{Object.entries(palette).filter(([key], i, entries) => entries.findIndex(([other]) => yarnLabels[other] === yarnLabels[key]) === i).map(([key, yarn]) => <li key={key}>{yarnLabels[key]}: {yarn.name}</li>)}</ul>}
      <div
        className="chart-scroll"
        ref={scrollRef}
        tabIndex={0}
        role="region"
        aria-label="Scrollable knitting chart. Plus and minus zoom it."
        onKeyDown={(event) => {
          if (event.metaKey || event.ctrlKey || event.altKey) return;
          const step = event.key === "+" || event.key === "=" ? 1 : event.key === "-" ? -1 : 0;
          if (!step) return;
          event.preventDefault();
          // About the middle of what is showing of the chart.
          const view = event.currentTarget.getBoundingClientRect();
          const top = Math.max(view.top, 0);
          const bottom = Math.min(view.bottom, window.innerHeight);
          zoomAt(stepCell(cellSize, step, least()), view.left + view.width / 2, (top + bottom) / 2);
        }}
      >
        <ChartNotes
          layout={layout}
          joins={joins}
          turns={turns}
          holds={holds}
          // Those on this chart: a change between two rounds it shows, or the needles a piece it shows is cast on with.
          needles={needles.filter((change) => !change.takeUp && shownRounds.has(change.after + 1) && (change.castOn || shownRounds.has(change.after)))}
          onHold={onHold}
          hatch={hatch}
          names={names}
          pieces={pieces}
          markers={markerLines}
          breaks={scene.breaks}
        />
        <div
          ref={sheetRef}
          className="chart-sheets chart-pickable"
          // The tiles say how wide and how tall the chart is, as what is in view changes.
          style={{ marginLeft: leftMargin(cellSize) }}
          onPointerDown={(event) => taps.pointerDown(event.nativeEvent, overChart(event.target))}
          onPointerMove={(event) => taps.pointerMove(event.nativeEvent)}
          onPointerUp={(event) => take(taps.pointerUp(event.nativeEvent))}
          onPointerCancel={(event) => taps.pointerCancel(event.nativeEvent)}
          onPointerLeave={(event) => taps.pointerLeave(event.nativeEvent)}
          onContextMenu={() => taps.contextMenu()}
          // A finger's tap, read as it lifted, has no click after it: see Taps.touchEnd.
          onTouchEnd={(event) => {
            if (taps.touchEnd() && event.cancelable) event.preventDefault();
          }}
          // Only a click no pointer made, a screen reader's: the bubble keeps its own clicks to itself.
          onClick={(event) => take(taps.click(event.nativeEvent))}
          role="img"
          aria-label={
            `The chart: ${layout.columns} columns and ${layout.rows} rows.` +
            (focusRound
              ? ` You are on ${[names?.[focusRound - 1] ?? `round ${focusRound}`, labels?.[focusRound - 1]].filter(Boolean).join(": ")}.`
              : "") +
            (face === "wrong"
              ? " The work is turned, with its wrong side towards you, and the chart is turned over to match," +
                " every stitch as it looks from that side."
              : "")
          }
        >
          <ChartTiles
            ref={tilesRef}
            scene={scene}
            cell={cellSize}
            palette={shownPalette}
            yarnLabels={contrast ? yarnLabels : undefined}
            progress={progress}
            hatch={hatch}
            onHold={onHoldSets}
            overlay={overlay}
            colours={colours}
            margin={leftMargin(cellSize)}
            follow={nextId}
            mark={nextId === undefined && !onPick ? here : undefined}
            holding={showAt === undefined ? holding : undefined}
            collapse
            // Placed again in the same frame as the tiles, or it would lag them a frame as lines open and close.
            onMove={picked !== undefined ? (now) => (now ? flushSync(moved) : moved()) : undefined}
            onTargetMoved={targetMoved}
            onAim={aimMoved}
            onAway={backable ? setAway : undefined}
          >
            {picked !== undefined && (
              <StitchPicker
                place={(id) => tilesRef.current?.placeAfloat(id)}
                chartWidth={sheetRef.current?.offsetWidth ?? 0}
                along={tilesRef.current?.afloatShift().x ?? 0}
                box={() => {
                  const scroller = scrollRef.current?.getBoundingClientRect();
                  const sheet = sheetRef.current?.getBoundingClientRect();
                  const shift = tilesRef.current?.afloatShift();
                  if (!scroller || !sheet || !shift) return undefined;
                  // As far up and down as can be seen: inside the box, the sheet - what floats over it is cut off at its edges - and the window.
                  const top = Math.max(scroller.top, sheet.top, 0);
                  const bottom = Math.min(scroller.bottom, sheet.bottom, window.innerHeight);
                  return {
                    left: scroller.left - sheet.left - shift.x,
                    right: scroller.right - sheet.left - shift.x,
                    top: top - sheet.top - shift.y,
                    bottom: bottom - sheet.top - shift.y,
                  };
                }}
                note={pickerNote?.(picked)}
                entry={keyEntryAt(stitches, picked, stitchNotes, face)}
                labels={labels}
                names={names}
                yarn={stitches[picked] && yarnFor(palette, stitches[picked].slot)}
                otherFace={(() => {
                  const row = layout.cells.get(picked)?.row;
                  return row !== undefined && hatch.some(([from, to]) => row >= from && row <= to);
                })()}
                onHold={(() => {
                  const region = onHold.find((one) => one.region.has(picked));
                  return region && {
                    piece: pieces?.find((piece) => piece.id === region.holder)?.label ?? region.holder,
                    waiting: region.stitches.includes(picked),
                  };
                })()}
                id={picked}
                stitches={stitches}
                rounds={rounds}
                layout={layout}
                cell={cellSize}
                progress={progress}
                onJump={onJump}
                onClose={closePicker}
              />
            )}
          </ChartTiles>
        </div>
      </div>
      {backable && (
        <Button
          variant="secondary"
          className="chart-back"
          data-shown={away !== undefined}
          onClick={() => {
            setAway(undefined);
            aim(reducedMotion() ? "auto" : "smooth");
          }}
        >
          {/* An arrow drawn pointing right, turned to point the way the stitch is. */}
          <svg className="chart-back-arrow" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" style={{ transform: `rotate(${away ?? pointing}deg)` }}>
            <path d="M2.5 8h10M8.5 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Back to your stitch
        </Button>
      )}
      <StitchLegend stitches={stitches} notes={stitchNotes} needles={needles} holds={holds} turns={turns} face={face} />
      {writtenRounds && <details className="chart-help" onToggle={e => setShowText(e.currentTarget.open)}>
        <summary>Text round instructions</summary>
        <label>Read round <select value={follow && focusRound ? focusRound : textRound} disabled={follow && !!focusRound} onChange={e => setTextRound(Number(e.target.value))}>
          {rounds.map((_, i) => <option key={i} value={i + 1}>{[names?.[i] ?? `Round ${i + 1}`, labels?.[i]].filter(Boolean).join(" · ")}</option>)}
        </select></label>
        {showText && <TextRound stitches={stitches} rounds={rounds} round={follow && focusRound ? focusRound : textRound} labels={labels} names={names} palette={palette} pieces={pieces} />}
      </details>}
    </div>
  );
};

export default Chart;
