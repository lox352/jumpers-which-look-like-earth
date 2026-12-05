import type { ChartScene } from "./chart-scene";
import type { Break } from "./breaks";
import {
  type ChartColours,
  type ChartOverlay,
  type PaintState,
  gutter,
  markerRowsChanging,
  numberInset,
  numberSize,
  paintRegion,
  roundNumbers,
} from "./chart-painter";
import { scrollAcross, scrollsFromRight } from "./scroll-corner";
import { type ColumnMap, LiveColumns, LiveRows, type RowMap, everyColumn, everyRow, mapOf, rowMapOf, rowsWithin } from "./column-window";
import type { Palette } from "../../knitting/reading/palette";
import { rowNumber } from "../../knitting/reading/layout";
import { torn } from "./zoom";
import { type Course, type Places, absorb, blockNear, boxAt, middleLine } from "./scroll-model";
import { farOff as glideFarOff } from "./glide";
export { type Places, Reach, along, reach } from "./scroll-model";

/**
 * The chart on canvases, a tile at a time, inside the box it scrolls in.
 *
 * The box scrolls as any box does, so a fling is the browser's and costs
 * nothing here. What this keeps up is the tiles: one canvas for each square
 * of the chart in view or about to be, painted once and kept until something
 * it shows changes. A stitch worked repaints the tiles across its row and no
 * others, and a zoom or a change of wool repaints what is on screen - a few
 * milliseconds, where the chart as one drawing redrew all of itself.
 *
 * It also decides where each column and each row goes. Asked to close up,
 * it counts, as the box scrolls, which columns the rows in view need and
 * which rows the columns on screen need - see column-window, which closes up
 * a line only between two stitches that touch in the knitting - and when
 * either changes, lays those lines out again, easing them to their new
 * places rather than jumping.
 *
 * Nothing here writes the box's scroll while it is moving: a phone ignores
 * a scroll set mid-fling, or stops the fling for it, and a smooth scroll set
 * going by the chart is cancelled by one. So the sheet keeps its size while
 * the box moves, and the tiles sit on a layer that slides across it with the
 * box's scroll: a scroll the part so far along the room the sheet gives it
 * shows the chart the same part of the way along, about a pivot that far
 * across the box, however many lines have opened or closed since - see
 * along. A scroll at an end shows that edge of the chart, either way and
 * both ways, so there is no blank sheet past one; the lines either side of
 * the pivot open out from it and close in on it; and where the layer goes
 * depends only on the scroll and the lines showing, never on how they came
 * to show, so nothing creeps. Only the stitch being worked, or one being
 * scrolled to, while on screen, or the point a zoom was about, is held
 * still, the layer moved on by as much - and what is in the middle of the
 * box, as a block of lines opens or closes near it, which the pivot would
 * have shove everything beyond it along at once (see sendLines): the block
 * opens past the box's edge, which may then be out of reach until rest. But
 * at an end of the scroll, that end's edge is held at the box's before any
 * of these but the stitch scrolled to and a zoom's point (see boxAtEnd):
 * at the foot of the chart, its foot stays at the box's foot as rows open
 * and close above it, and what is above moves up or down instead. Once
 * the box has come to rest, the sheet takes the chart's size, the layer goes
 * back to its corner and the box is scrolled to match, in the same frame, so
 * nothing on screen moves, and every edge is in reach.
 *
 * But for a finger on the chart, which has hold of the stitch it came down
 * on until it lifts: that stitch stays under it, and the lines open and
 * close about it - save as the box nears an end of the scroll, where the
 * chart is caught up with the end so that its edge is there. Where the
 * chart is and which of its lines show are worked out from the stitch held
 * and where the finger is alone, so a finger brought back to where it was
 * has the chart back as it was (see fingerHold). Flung, the chart goes as
 * above from where the finger left it.
 */

/** A tile's side, in CSS pixels. */
export const tileSize = 256;
/** How far past the box tiles are kept painted, for the next moment's scrolling. */
const ahead = 128;
/**
 * And on the side the box is going, as far as it goes in this many
 * milliseconds, up to `furthest`: flung, an iPhone scrolled the box 100
 * points a frame, two frames and more before the page painted for it, and
 * the chart's leading edge came in blank, painted a frame later.
 */
const lead = 80;
const furthest = 384;
/** The most canvases kept beyond those in view: at three device pixels to one, about two megabytes each. */
const most = 24;
/**
 * How long lines take to ease to their new places, in milliseconds: from
 * where each is and as fast as it is going - a line sent on again while on
 * its way, as one opening after another comes into view while the box
 * scrolls, goes on as fast as it was going rather than stopping for a frame
 * and setting off afresh - to its place, coming to rest there.
 */
const easing = 150;
/** A frame's length: an easing is begun a frame back, so a line set off moves in the frame it is set off in. */
const frameTime = 1000 / 60;
/** How long after the box last moved it counts as at rest. */
const settling = 150;
/**
 * Where the browser tells when a scroll has ended, how long after the box
 * last moved by a scroll the knitter set going it is waited for, before
 * the box counts as at rest without being told: see TileView.scrolling.
 */
const endAfter = 1000;
/**
 * How long after the box is put right at rest the browser may yet be found
 * to have put it back: a frame or two, as an iPhone does at its next move of
 * the box. A scroll after that is somebody's own. See TileView.checkPutRight.
 */
const putRightFor = 150;
/** Whether the browser tells when a scroll has ended: Safari since 26.2, Chrome since 114. */
const scrollEnds = () => typeof window !== "undefined" && "onscrollend" in window;
/**
 * Painting slower than this a frame, lines are moved at once rather than
 * eased: two frames' worth, so only a phone that can't ease them at all
 * moves them at once. Set much lower, one slow frame on a quick laptop was
 * enough to have the next lines to open jump there, now and then.
 */
const budget = 32;
/** And no more than this a frame on tiles out of view, to have them ready. */
const spare = 6;
/**
 * How many times a frame the columns and the rows are let settle on each
 * other: the rows in view decide the columns, the columns on screen the rows.
 */
const rounds = 4;
/** And under a finger, where they are worked out afresh every frame from the lines as it came down (see TileView.settleGrabbed): as many again. */
const grabRounds = 8;

export interface TileContent {
  scene: ChartScene;
  cell: number;
  palette: Palette;
  yarnLabels?: Record<string, string>;
  progress: number;
  hatch: [number, number][];
  onHold: Set<number>[];
  overlay?: ChartOverlay;
  colours: ChartColours;
  /** How far left of the chart's own left edge there is room to draw: a join's arrow reaches into it. */
  margin: number;
  /** Close up the columns no row in view has a stitch in, and the rows no column on screen has, wherever that brings together stitches that touch in the knitting: see column-window. */
  collapse?: boolean;
  /** The stitch to be worked next: outlined, and held still when lines move. */
  follow?: number;
  /**
   * Or, where the chart is looked around and not knitted, the stitch to be
   * worked next only outlined: where the knitting has got to, said on the
   * chart, but nothing held still for it and nothing scrolled to it.
   */
  mark?: number;
  /** The stitch to put on hold next, where that is what is to be done: marked by its bracket, painted in another colour, and nothing outlined. See PaintState.holding. */
  holding?: number;
}

interface Tile {
  key: string;
  tx: number;
  x: number;
  y: number;
  canvas: HTMLCanvasElement;
  /** What it shows: stale once the content moves on. */
  painted: number;
  /** Painted only in part, while lines eased: that part, from the chart's own top left, and the rest stale. */
  part?: Rect;
  /** Painted as the chart is, and stale only for lines having moved since: to paint again, as a frame of easing does. */
  again?: boolean;
  used: number;
  /** Put in its place on the layer: only once first painted, see paint. */
  placed: boolean;
}

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** How far past the box tiles are painted while lines ease, but on the side it is going: see paintTiles. */
const easingMargin = 64;
/** How long, in milliseconds, the box is taken to be going the way it last went: see paintTiles. */
const headingFor = 250;

/** A length in whole pixels, as the sheet is sized (see TileView.size); and how much that adds to it. */
const whole = (length: number) => Math.ceil(length - 1e-6);
const roundedUp = (length: number) => Math.max(0, whole(length) - length);

const covers = (a: Rect, b: Rect) => a.x0 <= b.x0 && a.y0 <= b.y0 && a.x1 >= b.x1 && a.y1 >= b.y1;

/** Lines laid out side by side, each as many cells in as there are lines showing before it. */
const placesFrom = (before: Int32Array, shows: Uint8Array, cell: number): Places => {
  const start = new Float64Array(before.length);
  const size = new Float64Array(before.length);
  for (let line = 0; line < start.length; line++) {
    start[line] = before[line] * cell;
    size[line] = shows[line] ? cell : 0;
  }
  return { start, size };
};

/**
 * The columns laid out side by side, and kept a little apart where the chart
 * is torn (see breaks): two stitches either side of a break, the columns
 * between them closed up, would otherwise stand together as if worked one
 * after the other. The room goes in at the left-hand edge of the stitch on
 * the right, and only as much of it as the columns showing between the two
 * leave wanting - none with the underarm's open between them, and none
 * while either of the two is itself closed up, with no stitch in view to
 * keep from the other.
 */
export const columnPlaces = (map: ColumnMap, cell: number, breaks: Break[] = []): Places => {
  const places = placesFrom(map.leftOf, map.shows, cell);
  if (breaks.length === 0) return places;
  const room = Math.round(cell * torn);
  const pairs = new Map<string, Break>();
  for (const one of breaks) if (one.apart) pairs.set(`${one.right}:${one.left}`, one);
  // The narrowest first, so that one inside another counts as room the wider already has.
  const kept = new Map<number, number>();
  for (const { right, left } of [...pairs.values()].sort((a, b) => a.left - a.right - (b.left - b.right))) {
    if (!map.shows[right] || !map.shows[left]) continue;
    let open = (map.leftOf[right] - map.leftOf[left] - map.shows[left]) * cell;
    for (const [at, gap] of kept) if (at >= right && at < left) open += gap;
    if (open < room) kept.set(right, Math.max(kept.get(right) ?? 0, room - open));
  }
  if (kept.size === 0) return places;
  // Every column at or to the right of the room kept moves right by it.
  let extra = 0;
  for (let column = places.start.length - 1; column >= 0; column--) {
    extra += kept.get(column) ?? 0;
    places.start[column] += extra;
  }
  return places;
};
const rowPlaces = (map: RowMap, cell: number) => placesFrom(map.above, map.shows, cell);

/**
 * The line a point `at` along an axis is in, by `places`, and how far into
 * it at the new `cell`, `ratio` times the old. Lines run from line `lines + 1`
 * at the sheet's edge, nought, to line 0 at the chart's far edge; a point
 * past either edge is held by that edge.
 */
const lineAt = (places: Places, lines: number, at: number, cell: number, ratio: number) => {
  const { start, size } = places;
  if (at >= start[0]) return { line: 0, offset: (at - start[0]) * ratio };
  if (at < start[lines + 1]) return { line: lines + 1, offset: (at - start[lines + 1]) * ratio };
  // The furthest line showing that begins before the point.
  let found = -1;
  for (let line = 1; line <= lines; line++) {
    if (size[line] > 0 && start[line] <= at && (found < 0 || start[line] > start[found])) found = line;
  }
  if (found < 0) return { line: lines + 1, offset: 0 };
  return { line: found, offset: (Math.min(at - start[found], size[found]) / size[found]) * cell };
};

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Whether lines the pivot is measured along, laid out `ref`, can stay so
 * once the lines laid out `rest` are those the sheet has the size of: where
 * they differ by no more than the length `size` of the box, at `cell` a
 * line, and only a line or a few at a time - as a round of decreases or
 * make-ones closes or opens them.
 *
 * Measured along the lines as the sheet last had them, every rest would move
 * the pivot a little, and a round up into a hat's crown and back down, its
 * decreases closing columns either side of the box at once, left the chart
 * a pixel or two further across each time. Measured along the same lines
 * there and back, the pivot found again is the one it was, and the box comes
 * back to the pixel. But a block of lines closed up there and open now - a
 * sleeve's, opened by its rounds coming into view - would stand at its full
 * length rather than at a point, which the box moves past at once: what of
 * it opens either side would swing over a pixel of scroll. A line or two on
 * its own is shared out as evenly as ever. So the lines measured along move
 * on with the sheet once a block, or more than a box of lines, has changed.
 * Anywhere along the chart, not only round the box: where the lines were
 * measured along is where the pivot is, and lines changed well away from
 * the box move it there, so that lines off screen would count as round the
 * pivot, and opening, move what is on it. Either way nothing moves for it:
 * at rest, the lines are those the sheet has the size of, and laid out so
 * they reach just as far before the pivot, whatever it is measured along.
 */
export const keepsRef = (ref: Places, rest: Places, size: number, cell: number) => {
  let differs = 0;
  let run = 0;
  for (let line = 1; line < rest.size.length - 1; line++) {
    if (ref.size[line] > 0 === rest.size[line] > 0) {
      run = 0;
      continue;
    }
    differs += cell;
    run++;
    if (run > blockOf || differs > size) return false;
  }
  return true;
};

/** More lines than this side by side, closed one way and open the other, are a block: see keepsRef. */
const blockOf = 3;

/** A scroll timeline, which the DOM's types here have yet to name. */
type Timeline = AnimationTimeline;
type TimelineMaker = new (options: { source: Element; axis: "x" | "y" }) => Timeline;
/** What a slide's keyframes were made for: the lines, the box, and the stretch of scroll sampled - and whether lines were easing, which move on. */
interface Made {
  key: string;
  from: number;
  to: number;
  easing: boolean;
}

/**
 * The browser's scroll timelines, where it has them and they are not turned
 * off - by `window.__noSlider`, for the stutter lab to measure the chart
 * without them, or `slider=off` in the address, to try it so on a phone:
 * see slideWithScroll.
 */
const scrollTimelines = (): TimelineMaker | undefined => {
  if (typeof window === "undefined") return undefined;
  const found = window as unknown as { ScrollTimeline?: TimelineMaker; __noSlider?: boolean };
  if (found.__noSlider || /[?&]slider=off\b/.test(window.location.href)) return undefined;
  return found.ScrollTimeline;
};

/** Each layout of lines a number of its own, to tell whether a slide's keyframes were made for it: see slideWithScroll. */
const placesIds = new WeakMap<Places, number>();
let placesCount = 0;

/** Nought for what the sums of a slide come to by way of rounding: far less than a pixel. */
const clean = (shift: number) => (Math.abs(shift) < 1e-6 ? 0 : shift);

/**
 * How near an end of the scroll the box, `near` that end or nearer, counts
 * as at it (see caughtUp), the scroll `room` long: never so near the other
 * end too.
 */
const endNear = (near: number, room: number) => Math.min(near, room / 4);

/**
 * How far from an end of the scroll a chart's edge, `past` that end, is
 * caught up with it at all (see caughtUp), the box `size` long, the scroll
 * `room` long, and the box counting as at the end `near` it: a box, or
 * twice as far as it is out where that is further - but never into where
 * the box counts as at the other end, so that what is caught up with the
 * two ends together comes to all of it at either, and less between.
 */
const catchUpZone = (past: number, size: number, room: number, near: number) => Math.min(room - near, Math.max(size, 2 * Math.abs(past) + near));

/**
 * How much of `past` - how far a chart's edge is past an end of the scroll,
 * on beyond it, or short of it where less than nought - is caught up with
 * the box `from` that end along its scroll, `size` long, the scroll `room`
 * long: all of it at the end, or `near` it, which keeps the edge just as
 * far past the box's as the box is from the end; none of it from
 * catchUpZone on; and as much as lies between in between. Taken out of how
 * far a finger moves the chart, at most half of it again where the scroll
 * is long enough; and short of the end, never so little that paper shows
 * past the edge: see TileView.catchUpOf.
 */
const caughtUp = (past: number, from: number, size: number, room: number, near: number) => {
  if (past === 0) return 0;
  const zone = catchUpZone(past, size, room, near);
  return past * Math.max(0, 1 - Math.max(0, from - near) / Math.max(1e-9, zone - near));
};

/** Whether the same lines show, by the flags of each. */
const sameLines = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((shows, line) => shows === b[line]);

/**
 * How far along the layer goes, put `shift` along, for a box `box` along the
 * sheet to show the chart only between its two edges, as its scroll can show
 * them (see Course): `shift`, or as near it as that leaves.
 */
const insideChart = (course: Course, box: number, shift: number) =>
  box - Math.min(Math.max(box - shift, -course.near), Math.max(-course.near, course.places.start[0] + course.far - course.size));

/**
 * One way across the chart, the columns or the rows: where its lines are
 * drawn now, where they are going, and how far the layer is moved along it.
 * The layer slides with the box's scroll, so that the box shows the chart
 * from edge to edge whatever lines have opened or closed since the sheet
 * last took the chart's size (see along, and `slide`), and is moved on from
 * there by `held`, to hold a line still when one is held. Or, a finger
 * having hold of a line, it is put by that line alone: see grab.
 */
class Axis {
  places: Places;
  /** Where the lines are going, and where the layer will be when they get there. */
  target: Places;
  /** The lines the sheet was last given the size of. */
  rest: Places;
  /** And those where the pivot is measured along: see keepsRef. */
  ref: Places;
  shift = 0;
  targetShift = 0;
  /** How far the layer is moved on from where the scroll puts it, now and once the lines arrive. */
  held = 0;
  targetHeld = 0;
  /** Where the box's scroll puts the layer, with lines laid out so: nowhere but the sheet's edge until told. */
  slide: (places: Places) => number = () => 0;
  /** While easing: when it began, and where the lines and what is held were then, and how fast they were going. */
  private ease?: { start: number; from: Places; speed: Places; held: number; heldSpeed: number };
  /** How fast each line, and what is held, was going at the last frame, in pixels a millisecond: nothing at rest. */
  private speed?: { lines: Places; held: number };
  /** The line held still while the lines ease, and where on the sheet: see retarget. */
  private kept?: { line: number; at: number };
  /**
   * The line a finger has hold of, and where on the sheet, for as long as it
   * has: see grab. And whether the chart is caught up with the end of the
   * scroll it is scrolled from, as the box nears it (see catchUp).
   */
  private grabbed?: { line: number; at: number; catching: boolean };
  /**
   * How far the layer goes on from `shift`, where a finger has it, with
   * lines laid out `places` and the box `at` along its scroll that way - the
   * box's scroll as it is, unless told: to catch the chart up with the end
   * of the scroll it is scrolled from. See TileView.catchUpOf.
   */
  catchUp: (places: Places, shift: number, at?: number) => number = () => 0;

  constructor(places: Places) {
    this.places = this.target = this.rest = this.ref = places;
  }

  /** Laid out afresh, at once, with the layer back at the sheet's edge: let go of, if a finger had it. */
  reset(places: Places) {
    this.places = this.target = this.rest = this.ref = places;
    this.held = this.targetHeld = 0;
    this.ease = undefined;
    this.speed = undefined;
    this.kept = undefined;
    this.grabbed = undefined;
    this.follow();
  }

  /**
   * The layer put where the scroll and what is held put it, for the scroll
   * as it is - or, a finger having hold of a line, where that keeps the
   * line, and what is held made up to that.
   */
  follow() {
    if (this.grabbed) {
      this.shift = clean(this.grabShift(this.places));
      this.targetShift = clean(this.grabShift(this.target));
      this.held = this.shift - this.slide(this.places);
      this.targetHeld = this.targetShift - this.slide(this.target);
      return;
    }
    this.shift = clean(this.slide(this.places) + this.held);
    this.targetShift = clean(this.slide(this.target) + this.targetHeld);
  }

  /**
   * A finger takes hold of `line`, where it is drawn now. Until it lets go,
   * that line stays there on the sheet - which goes with the finger -
   * whatever lines are sent for, wherever the box is scrolled and however
   * the sheet has moved under the layer: the layer is put by the line
   * alone, from where the line is among the lines as they are, every
   * frame. Nothing that happens on the way is kept, so nothing can be left
   * over from it.
   */
  grab(line: number) {
    /*
     * Not caught up, this time, where that would move the chart as the
     * finger comes down: its edge left past the end of the scroll by a touch
     * or a fling before, which the chart has not come to rest from yet. It
     * is in reach once it has.
     */
    const catching = Math.abs(this.catchUp(this.places, this.shift)) < 0.5;
    this.grabbed = { line, at: this.at(line), catching };
    this.kept = undefined;
    this.follow();
  }

  get grabbing() {
    return this.grabbed !== undefined;
  }

  /** How far along the layer is put by the line a finger has hold of, with lines laid out `places`. */
  shiftBy(places: Places): number {
    const grabbed = this.grabbed!;
    return grabbed.at - places.start[grabbed.line];
  }

  /** And on from there, caught up with the end of the scroll it is scrolled from, the box `at` along it (see catchUp): where the layer goes. */
  grabShift(places: Places, at?: number): number {
    const by = this.shiftBy(places);
    return this.grabbed!.catching ? by + this.catchUp(places, by, at) : by;
  }

  /** What the keyframes the browser slides the layer by are made for, with a finger on the chart: the line it has, where, and the lines. See TileView.slideWithScroll. */
  get grabKey(): string {
    const grabbed = this.grabbed;
    return grabbed ? `${grabbed.line}@${grabbed.at}${grabbed.catching ? "+" : ""}` : "";
  }

  /**
   * Let go of: the layer goes where the scroll puts it again, from where it
   * is, the difference held. Lines still on their way arrive with the line
   * the finger had kept where it left it.
   */
  release() {
    const grabbed = this.grabbed;
    if (!grabbed) return;
    this.grabbed = undefined;
    this.hold(this.shift, this.targetShift);
    // Where it is drawn now, caught up or not.
    if (this.ease) this.kept = { line: grabbed.line, at: this.at(grabbed.line) };
    // What is held was made up every frame to keep the line, and went no way of its own: from here it sets off from rest.
    if (this.speed) this.speed = { lines: this.speed.lines, held: 0 };
  }

  /** What is held made up to put the layer at `shift` now, and at `target` once the lines arrive. */
  private hold(shift: number, target: number) {
    const was = this.held;
    this.shift = shift;
    this.targetShift = target;
    this.held = shift - this.slide(this.places);
    this.targetHeld = target - this.slide(this.target);
    if (this.ease) this.ease.held += this.held - was;
  }

  /** Where a line is drawn now, from the sheet's edge. */
  at(line: number) {
    return this.shift + this.places.start[line];
  }

  /** Send the lines to `to`, the layer going where the scroll puts it, holding nothing more than it holds now - or kept by the line a finger has. */
  send(to: Places) {
    this.target = to;
    this.kept = undefined;
    if (this.grabbed) this.follow();
    else this.targetShift = this.slide(to) + this.targetHeld;
  }

  /** Or to where it holds `line` where it is drawn now. */
  retarget(to: Places, line: number) {
    this.target = to;
    this.hold(this.shift, this.at(line) - to.start[line]);
    this.kept = { line, at: this.at(line) };
  }

  /**
   * And the layer only as near there as leaves the box, `from` along the
   * sheet and `size` long, inside the chart once the lines arrive, as its
   * scroll will have to at rest: never back past `lowest`, where its scroll
   * is nought, nor on past the chart's far edge, line 0, and the `room` the
   * box scrolls on beyond it.
   */
  keepBox(from: number, size: number, lowest: number, room = 0) {
    const highest = Math.max(lowest, this.target.start[0] + room - size);
    this.limit(from - Math.min(Math.max(from - this.targetShift, lowest), highest));
  }

  /**
   * Which end of the chart the box, `from` along the sheet and `size` long,
   * is at once the lines arrive - of those keepBox keeps it within: `lowest`,
   * where its scroll is nought, or the chart's far edge, line 0, and the
   * `room` the box scrolls on beyond it - or within `near` of, and how far
   * from it inwards. None, at neither, or where the chart has nothing to
   * scroll that way.
   */
  endOf(from: number, size: number, lowest: number, room: number, near: number): { end: "low" | "high"; by: number } | undefined {
    const highest = Math.max(lowest, this.target.start[0] + room - size);
    if (highest - lowest < 1) return undefined;
    const at = from - this.targetShift;
    if (at - lowest <= near) return { end: "low", by: at - lowest };
    if (highest - at <= near) return { end: "high", by: highest - at };
    return undefined;
  }

  /** And the layer sent to where the box is as far from that end of the chart, once the lines arrive: see endOf. */
  keepEnd(from: number, size: number, lowest: number, room: number, { end, by }: { end: "low" | "high"; by: number }) {
    const highest = Math.max(lowest, this.target.start[0] + room - size);
    this.limit(from - (end === "low" ? lowest + by : highest - by));
  }

  /** The layer sent to `target` instead, once the lines arrive. */
  limit(target: number) {
    // Sent on from where it was held, the line eases there with the rest.
    if (Math.abs(target - this.targetShift) > 1e-6) this.kept = undefined;
    this.hold(this.shift, target);
  }

  /**
   * Set off for the target: eased over the next frames from where the lines
   * are now, as fast as they are going, or there at once.
   */
  go(time: number, now: boolean) {
    if (now) {
      this.places = this.target;
      this.held = this.targetHeld;
      this.ease = undefined;
      this.speed = undefined;
      this.kept = undefined;
    } else {
      const lines = this.places.start.length;
      this.ease = {
        start: time - frameTime,
        from: { start: this.places.start.slice(), size: this.places.size.slice() },
        speed: this.speed?.lines ?? { start: new Float64Array(lines), size: new Float64Array(lines) },
        held: this.held,
        heldSpeed: this.speed?.held ?? 0,
      };
    }
    this.follow();
  }

  get moving() {
    return this.ease !== undefined;
  }

  /** What is held made `held`, now and once the lines arrive, the box's scroll having taken the rest of it (see TileView.absorb). */
  absorbed(held: number) {
    this.held = this.targetHeld = held;
    this.follow();
  }

  /**
   * A frame of the easing, or its end at once when `finish`: each line on a
   * cubic from where it was and how fast it was going when the easing began
   * to its place, at rest. What is held eases the same way, so a line held
   * stays where it is all the way.
   */
  step(time: number, finish: boolean) {
    const ease = this.ease!;
    const s = finish ? 1 : Math.min(1, (time - ease.start) / easing);
    if (s >= 1) {
      this.places = this.target;
      this.held = this.targetHeld = this.keeping(this.target) ?? this.targetHeld;
      this.ease = undefined;
      this.speed = undefined;
      this.kept = undefined;
      this.follow();
      return;
    }
    // Hermite's: where it was, how fast it was going, and where it comes to rest.
    const s2 = s * s;
    const s3 = s2 * s;
    const [from, by, to] = [2 * s3 - 3 * s2 + 1, (s3 - 2 * s2 + s) * easing, -2 * s3 + 3 * s2];
    // And how fast it is going, a millisecond.
    const [fromNow, byNow, toNow] = [(6 * s2 - 6 * s) / easing, 3 * s2 - 4 * s + 1, (6 * s - 6 * s2) / easing];
    const lines = ease.from.start.length;
    const places = { start: new Float64Array(lines), size: new Float64Array(lines) };
    const speed = { start: new Float64Array(lines), size: new Float64Array(lines) };
    for (const key of ["start", "size"] as const) {
      const [a, v, b] = [ease.from[key], ease.speed[key], this.target[key]];
      const [p, q] = [places[key], speed[key]];
      for (let line = 0; line < lines; line++) {
        p[line] = from * a[line] + by * v[line] + to * b[line];
        q[line] = fromNow * a[line] + byNow * v[line] + toNow * b[line];
      }
    }
    this.places = places;
    this.held = this.keeping(places) ?? from * ease.held + by * ease.heldSpeed + to * this.targetHeld;
    this.speed = { lines: speed, held: fromNow * ease.held + byNow * ease.heldSpeed + toNow * this.targetHeld };
    this.follow();
  }

  /**
   * What is held, with lines laid out `places`, to keep the line held where
   * it was on the sheet. Eased with the lines instead, it came to rest where
   * the scroll then put the layer, which had moved on meanwhile: the box
   * glided to the stitch and it crept on a few pixels as the lines arrived.
   */
  private keeping(places: Places): number | undefined {
    const kept = this.kept;
    return kept && kept.at - this.slide(places) - places.start[kept.line];
  }

  /** The layer put `shift` along from the sheet's edge, at once, and kept there. */
  anchor(shift: number) {
    this.kept = undefined;
    this.hold(shift, shift);
  }

  /**
   * The sheet's edge moved by `by` under the layer, from where it was when
   * the layer was last put: the layer moved back by as much, so nothing on
   * it moves, whatever the scroll now puts it at.
   */
  offset(by: number) {
    if (this.kept) this.kept.at -= by;
    if (this.grabbed) this.grabbed.at -= by;
    this.hold(this.shift - by, this.targetShift - by);
  }

  /**
   * At rest: the layer put back at the sheet's edge, and the lines as they
   * are made those the sheet has the size of. Says how far it had moved.
   */
  rebase(keepRef = false): number {
    const shift = this.shift;
    this.rest = this.places;
    if (!keepRef) this.ref = this.places;
    this.held = this.targetHeld = 0;
    this.shift = this.targetShift = 0;
    this.kept = undefined;
    this.grabbed = undefined;
    return shift;
  }
}

/**
 * What the scroll harness (e2e/scroll) reads of a view, each frame: see
 * TileView.probe. A page opts in by setting `window.__chartViews` to an
 * array before it loads; then every view puts itself in it while it lives.
 */
export interface ViewProbe {
  /** The box's scroll and size, and the sheet's place and size in it. */
  scroll: { left: number; top: number; width: number; height: number; clientWidth: number; clientHeight: number };
  sheet: { left: number; top: number; width: number; height: number };
  /** How far the layer is moved across the sheet, now and once the lines arrive. */
  shift: { x: number; y: number; targetX: number; targetY: number };
  moving: { columns: boolean; rows: boolean };
  touching: boolean;
  /** What is held still: a stitch scrolled to, a zoom's column and row. */
  target?: number;
  /** The stitch to be worked next, outlined. */
  follow?: number;
  point?: { column: number; row: number };
  columnsShowing: number;
  rowsShowing: number;
  cell: number;
  /** The chart's width and height as drawn now, and as the sheet was last sized for. */
  chart: { width: number; height: number };
  /** The tiles in the box not yet painted as the chart is now, as a share of its area; and in it and a little round it. */
  unpainted: number;
  unpaintedNear: number;
  /** What a frame's painting has cost of late, in milliseconds. */
  cost: number;
  /** How many tiles have been painted since the view was made, and how long that took in all, in milliseconds. */
  paints: number;
  paintTime: number;
  /** How far the box's scroll has been moved in all to take in what was held, nothing on screen moving for it: see TileView.absorb. */
  absorbed: { x: number; y: number };
}

type Registry = { __chartViews?: TileView[] };
const registry = (): TileView[] | undefined =>
  typeof window === "undefined" ? undefined : (window as unknown as Registry).__chartViews;

export class TileView {
  private tiles = new Map<string, Tile>();
  private spare: HTMLCanvasElement[] = [];
  private content?: TileContent;
  /**
   * How many times it has been given something to show: for the scroll
   * harness, which reads it as a frame is drawn and again as it samples the
   * frame, to tell a frame sampled after the chart was changed under it.
   */
  shows = 0;
  private version = 0;
  private frame = 0;
  private clock = 0;
  private ratio = 1;

  /** The layer the tiles and the next stitch's outline are on, moved across the sheet by the axes' shifts. */
  private readonly layer: HTMLDivElement;
  /**
   * The tiles in view and painted ahead of it, on a layer of their own that
   * Safari keeps the pictures of: see `.chart-tiles-keep`. The rest - tiles
   * kept for scrolling back - are on the layer itself.
   */
  private readonly hot: HTMLDivElement;
  private readonly next: HTMLDivElement;
  private columns = new Axis({ start: new Float64Array(0), size: new Float64Array(0) });
  private rows = new Axis({ start: new Float64Array(0), size: new Float64Array(0) });
  private liveColumns?: LiveColumns;
  private liveRows?: LiveRows;
  private columnMap?: ColumnMap;
  private rowMap?: RowMap;
  /** Where the lines were before the cell size last changed, and at what size, to zoom about. */
  private before?: { columns: Places; rows: Places; x: number; y: number; cell: number };
  /** A stitch to hold still while lines move: one the chart is scrolling to. */
  private target?: number;
  /** Or the stitch being worked as the knitting closed, held still until rest whatever the box is no longer sent to: see show. */
  private stillFor?: number;
  /** Where the box was last sent for the stitch it is going to, and whether it was on screen then: see aimTo. */
  private aimed?: { id: number; inBox: { x: number; y: number }; left: number; top: number; showing: string };
  /** Told where to send the box instead, as the stitch it is going to is found somewhere else: see aimTo. */
  onAim?: (to: { left: number; top: number }) => void;
  /** A column and row to hold still while lines move: those a zoom was about. */
  private point?: { column: number; row: number };
  private touching = false;
  /**
   * One finger on the chart, panning it: where on the tiles' box it is, as
   * last told. The box scrolls under it as it moves, so that is where it
   * stays between tellings. None with two fingers, which zoom. See fingerHold.
   */
  private finger?: { x: number; y: number };
  /**
   * A finger's hold on the chart (see fingerHold): the lines as they were
   * going as it came down, and which showed - the column and the row it
   * took hold of are the axes' own (see Axis.grab) - and the box's place by
   * those lines when the lines were last worked out.
   */
  private grab?: {
    columns: { map: ColumnMap; places: Places };
    rows: { map: RowMap; places: Places };
    seen?: string;
  };
  private movedAt = 0;
  /**
   * A scroll the knitter set going - a finger, a wheel - where the browser
   * tells when one has ended: whether one is under way, whether it has
   * moved the box and not ended yet, fling and all, and when it last moved
   * it. An iPhone goes on scrolling the box itself after a fling seems to
   * have stopped, its last few pixels further apart than `settling`, and
   * keeps its own scroll over one set meanwhile (see checkPutRight); so
   * where the browser can say, the box is at rest only once it has said
   * so. See fitSheet.
   */
  private gesture = false;
  private scrolling = false;
  private scrolledAt = 0;
  /**
   * The box's scroll as it was when it was put right at rest, and by how
   * much each way, until the browser is seen to have kept it, or not: see
   * checkPutRight. Only when a finger has been on the box since it was last
   * at rest: only then can the browser have a scroll of its own going on.
   */
  private putRight?: { time: number; left: number; top: number; x: number; y: number };
  private touched = false;
  /** What painting the tiles in view costs a frame while lines move, smoothed; easing stops while it is over budget. */
  private cost = 0;
  /** Where the box showed the chart when the tiles were last painted, and which way it was last seen going, and when. */
  private lastView = { x: 0, y: 0 };
  private heading = { x: 0, y: 0, at: { x: 0, y: 0 }, speed: { x: 0, y: 0 }, time: 0 };
  /** How many tiles have been painted, and how long that took: for the scroll harness. */
  private paints = 0;
  private paintTime = 0;
  /** How far the box's scroll has been moved in all to take in what was held: for the scroll harness. */
  private absorbedTotal = { x: 0, y: 0 };
  private hud?: Hud;
  /** How far past the box tiles were last painted, each side: see paintTiles. */
  private past = { x0: 0, x1: 0, y0: 0, y1: 0 };
  /** Lines moved while the chart was being drawn, which is told of on the next frame instead. */
  private toTell = false;
  /** How many columns and rows show, as the tiles' data attributes say. */
  private shown = "";
  /**
   * Told when lines move, for anything placed over the chart outside the
   * tiles: `now` from a frame of the chart's own, where what is placed over
   * it should be placed again before the frame is drawn, or it lags the
   * tiles by a frame.
   */
  onMove?: (now?: boolean) => void;
  /**
   * What is placed over the tiles and moves with them, if anything: given
   * the layer's own shift every frame, so that what is on it stays on its
   * stitch however the layer slides with the box's scroll (see along).
   */
  afloat?: HTMLElement;
  /**
   * Where the round numbers are put, if anywhere, rather than painted on the
   * chart: in a strip down the right-hand edge of the box wherever it is
   * along the chart, the strip pinned to the box's edge across, and this,
   * inside it, moved down with the layer; the strip shown only while the box
   * is at rest. See placeRuler and stillRuler.
   */
  ruler?: HTMLElement;
  /** The numbers in the ruler, each row's; and what they were put there for. */
  private readonly rulerLabels = new Map<number, HTMLSpanElement>();
  private rulerFor?: { on: boolean; places: Places; cell: number; scene: ChartScene };
  /** The box's padding to its right, which the ruler stays inside: see rulerAt. */
  private rulerPad?: number;
  /** How far the layer is put along now, in whole pixels of the screen: see onPixels. */
  private drawn = { x: 0, y: 0 };
  /**
   * The browser moving the layer, and what floats over it, with the box's
   * scroll itself, where it can: see slideWithScroll. Each element's
   * animations across and down, and what they were last made for.
   */
  private slider?: {
    across: Timeline;
    down: Timeline;
    moved: Map<HTMLElement, [Animation, Animation]>;
    /** The ruler's strip, slid across to stay at the box's edge and down with the layer: see rulerAt. */
    ruler?: { strip: HTMLElement; across: Animation; down: Animation };
    made: { across?: Made; down?: Made };
  };
  /**
   * Told how far across the stitch being scrolled to has been moved: by
   * keeping the box inside the chart, which comes before holding it still.
   * Wherever the box was sent was worked out from where the stitch was, so it
   * is sent on by as much - or sent again, by nothing, when the sheet grows
   * under a smooth scroll on its way there.
   */
  onTargetMoved?: (by: number) => void;
  /**
   * Told, once the box has come to rest with the stitch being followed out
   * of it, which way the stitch is from the middle of the box: in degrees
   * clockwise from straight across to the right, to the nearest eighth of a
   * turn. Told nothing - undefined - once it is in the box again, or the box
   * is on its way to it. For the way back to it: see lookForFollow.
   */
  onAway?: (towards: number | undefined) => void;
  /** What onAway was last told. */
  private away?: number;
  /** A look at whether the stitch is out of sight, once the box comes to rest. */
  private awayLook = 0;
  /** A look at whether the box has come to rest, to show the round numbers again: see stillRuler. */
  private rulerLook = 0;
  /** The rest of the tiles to paint ahead, a couple at a time: see warm. */
  private warming = 0;
  /** When the view was made: until the box has had time to be sent to the stitch, it is not out of sight, only not there yet. */
  private readonly madeAt = performance.now();

  private readonly onScroll = () => {
    this.movedAt = performance.now();
    this.container.classList.add("chart-tiles-keep");
    this.schedule();
  };
  /** The box scrolled, by whatever: by a scroll the knitter set going, it is not at rest until the browser says that has ended. */
  private readonly onScrolled = () => {
    if (this.gesture) {
      this.scrolling = true;
      this.scrolledAt = performance.now();
    }
    this.checkPutRight();
    this.onScroll();
  };
  /** The browser says a scroll has ended, fling and all. */
  private readonly onScrollEnd = () => {
    this.scrolling = false;
    this.gesture = this.touching;
    this.schedule();
  };
  /** A wheel sets a scroll going, as a finger does. */
  private readonly onWheel = () => {
    this.gesture = scrollEnds();
    this.onScroll();
  };
  /** Any scroll of the knitter's own: the box is theirs, and whatever it does now is not the browser putting back a scroll put right at rest. */
  private readonly onOwnInput = () => {
    this.putRight = undefined;
  };
  private readonly onTouch = (event: TouchEvent) => {
    this.touching = event.touches.length > 0;
    // A finger sets a scroll going, whose end the browser may tell; lifted without having moved the box, it set none.
    if (event.type === "touchstart") {
      this.gesture = scrollEnds();
      this.touched = true;
    } else if (!this.touching && !this.scrolling) this.gesture = false;
    this.onFinger(event);
    // A finger takes the chart from whatever it was being sent to, or held still for: see fingerHold.
    if (event.type === "touchstart" && this.finger) this.target = this.stillFor = this.aimed = undefined;
    this.onScroll();
  };
  private readonly onFinger = (event: TouchEvent) => {
    const touch = event.touches.length === 1 ? event.touches[0] : undefined;
    const box = touch && this.container.getBoundingClientRect();
    this.finger = box && { x: touch.clientX - box.left, y: touch.clientY - box.top };
  };
  private readonly watch?: ResizeObserver;

  constructor(
    private readonly container: HTMLDivElement,
    private readonly scroller: HTMLElement,
    private readonly sheet: HTMLElement,
  ) {
    this.columns.slide = (places) => this.slideAcross(places);
    this.rows.slide = (places) => this.slideDown(places);
    this.columns.catchUp = (places, shift, at = this.scrolledTo().left) => this.catchUpOf(true, places, shift, at);
    this.rows.catchUp = (places, shift, at = this.scrolledTo().top) => this.catchUpOf(false, places, shift, at);
    this.layer = document.createElement("div");
    this.layer.className = "chart-layer";
    container.appendChild(this.layer);
    const Timeline = scrollTimelines();
    if (Timeline) {
      this.slider = {
        across: new Timeline({ source: scroller, axis: "x" }),
        down: new Timeline({ source: scroller, axis: "y" }),
        moved: new Map(),
        made: {},
      };
    }
    this.hot = document.createElement("div");
    this.hot.className = "chart-hot";
    this.layer.appendChild(this.hot);
    this.next = document.createElement("div");
    this.next.className = "chart-next";
    this.next.hidden = true;
    this.layer.appendChild(this.next);
    scroller.addEventListener("scroll", this.onScrolled, { passive: true });
    scroller.addEventListener("scrollend", this.onScrollEnd, { passive: true });
    scroller.addEventListener("wheel", this.onWheel, { passive: true });
    scroller.addEventListener("touchstart", this.onTouch, { passive: true });
    scroller.addEventListener("touchmove", this.onFinger, { passive: true });
    for (const event of ["touchstart", "wheel", "pointerdown", "keydown"]) scroller.addEventListener(event, this.onOwnInput, { passive: true });
    scroller.addEventListener("touchend", this.onTouch, { passive: true });
    scroller.addEventListener("touchcancel", this.onTouch, { passive: true });
    if (typeof ResizeObserver !== "undefined") {
      this.watch = new ResizeObserver(this.onScroll);
      this.watch.observe(scroller);
    }
    registry()?.push(this);
    // Diagnostics for a phone, from the address: see Hud, and .chart-tiles-layered.
    if (/[?&]hud\b/.test(window.location.href)) this.hud = new Hud();
    if (/[?&]tiles=layered\b/.test(window.location.href)) container.classList.add("chart-tiles-layered");
  }

  /** What the scroll harness reads of the view: see ViewProbe. */
  probe(): ViewProbe {
    const { scroller, sheet } = this;
    const view = this.showing();
    /*
     * The tiles across the box and the chart, from the chart's own top left,
     * that show an older chart than this one - and across the box and `by`
     * round it, which a phone may show for a moment before it tells of its
     * scroll, or bouncing at an end. The tiles are cut off at the chart's
     * edges, and a tile not made yet shows nothing at all.
     */
    const blankIn = (by: number) => {
      if (!this.content) return 0;
      const { width, height } = this.size();
      const [x0, x1] = [Math.max(view.x - by, -this.content.margin), Math.min(view.x + view.width + by, width)];
      const [y0, y1] = [Math.max(view.y - by, 0), Math.min(view.y + view.height + by, height)];
      const area = (a: Rect) => Math.max(0, a.x1 - a.x0) * Math.max(0, a.y1 - a.y0);
      const within = (a: Rect, b: Rect): Rect => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });
      let blank = area({ x0, y0, x1, y1 });
      for (const tile of this.tiles.values()) {
        const shown = within({ x0: tile.x, y0: tile.y, x1: tile.x + tileSize, y1: tile.y + tileSize }, { x0, y0, x1, y1 });
        // Painted in part, what shows beyond the part is as old as a tile not painted at all.
        if (tile.painted === this.version) blank -= tile.part ? area(within(shown, tile.part)) : area(shown);
      }
      return Math.max(0, blank);
    };
    const blank = blankIn(0);
    // Half the margin painted round the box while lines ease: what is left of it once the box has moved on a frame.
    const near = blankIn(easingMargin / 2);
    const size = this.content ? this.size() : { width: 0, height: 0 };
    return {
      scroll: {
        left: scroller.scrollLeft,
        top: scroller.scrollTop,
        width: scroller.scrollWidth,
        height: scroller.scrollHeight,
        clientWidth: scroller.clientWidth,
        clientHeight: scroller.clientHeight,
      },
      sheet: { left: sheet.offsetLeft, top: sheet.offsetTop, width: sheet.offsetWidth, height: sheet.offsetHeight },
      shift: { x: this.columns.shift, y: this.rows.shift, targetX: this.columns.targetShift, targetY: this.rows.targetShift },
      moving: { columns: this.columns.moving, rows: this.rows.moving },
      touching: this.touching,
      target: this.target,
      follow: this.content?.follow,
      point: this.point,
      columnsShowing: this.columnMap?.count ?? 0,
      rowsShowing: this.rowMap?.count ?? 0,
      cell: this.content?.cell ?? 0,
      chart: size,
      unpainted: view.width * view.height > 0 ? blank / (view.width * view.height) : 0,
      unpaintedNear: view.width * view.height > 0 ? near / (view.width * view.height) : 0,
      cost: this.cost,
      paints: this.paints,
      paintTime: this.paintTime,
      absorbed: { ...this.absorbedTotal },
    };
  }

  /**
   * Show this. Whatever changed is repainted: everything in view for a new
   * layout, size or wool, and only the rows a stitch has changed for progress.
   */
  show(content: TileContent) {
    const was = this.content;
    /*
     * The stitch being worked, held still while it showed, stays held when
     * it stops being outlined - the knitting closed - until the box comes to
     * rest: rounds out of view closing up as the box shows more of the chart
     * would otherwise slide it a few pixels, and the chart be seen to move.
     * Held so even once the box is no longer being sent to it (see hold),
     * which the page says as the knitting closes, before or after this: let
     * go of then, the rounds eased shut with nothing held, and the stitch
     * slid 5 pixels down, as the knitting closed, more often than not.
     */
    if (
      was?.follow !== undefined &&
      content.follow === undefined &&
      was.scene === content.scene &&
      (this.target === undefined || this.target === was.follow) &&
      this.followShowing()
    ) {
      this.target = this.stillFor = was.follow;
      this.movedAt = performance.now();
    }
    this.content = content;
    this.shows++;
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    if (!was || was.scene !== content.scene || !!was.collapse !== !!content.collapse) {
      this.reset(content);
    } else if (was.cell !== content.cell) {
      this.before = {
        columns: this.columns.places,
        rows: this.rows.places,
        x: this.columns.shift,
        y: this.rows.shift,
        cell: was.cell,
      };
      // The same lines showing, at the new size; which show is looked at again once the box has its new scroll.
      this.columns.reset(columnPlaces(this.columnMap!, content.cell, content.scene.breaks));
      this.rows.reset(rowPlaces(this.rowMap!, content.cell));
      this.version++;
    }
    const same =
      was !== undefined &&
      was.scene === content.scene &&
      was.cell === content.cell &&
      was.palette === content.palette &&
      was.yarnLabels === content.yarnLabels &&
      was.hatch === content.hatch &&
      was.onHold === content.onHold &&
      was.overlay === content.overlay &&
      was.colours === content.colours &&
      was.margin === content.margin &&
      !!was.collapse === !!content.collapse &&
      ratio === this.ratio;
    this.ratio = ratio;
    if (!same) this.version++;
    else if (was.progress !== content.progress) this.progressed(was.progress, content.progress);
    // The bracket of the stitch to hold next is painted in another colour: its tile and the last one's, painted again.
    if (same && was.holding !== content.holding) this.repaintOver([was.holding, content.holding]);
    /*
     * Drawn again with nothing new to show - what is placed over the tiles
     * placed again, as the lines move - there is nothing to bring up to date
     * here: the frame under way does that. Brought up to date anyway, the
     * lines eased on a step after what was placed over them was placed.
     */
    if (same && was.progress === content.progress && was.follow === content.follow && was.mark === content.mark && was.holding === content.holding) return;
    this.update(true);
  }

  /** A new chart: every line showing to begin with, then those the box needs, laid out at once. */
  private reset(content: TileContent) {
    const { layout, index } = content.scene;
    this.container.dataset.columns = String(layout.columns);
    this.container.dataset.rows = String(layout.rows);
    this.liveColumns = new LiveColumns(index, content.scene.joins.across);
    this.liveRows = new LiveRows(content.scene.columns, content.scene.joins.up);
    this.columnMap = everyColumn(layout.columns);
    this.rowMap = everyRow(layout.rows);
    this.columns.reset(columnPlaces(this.columnMap, content.cell, content.scene.breaks));
    this.rows.reset(rowPlaces(this.rowMap, content.cell));
    this.anchorColumns();
    if (content.collapse) this.settle(true);
    this.version++;
  }

  /**
   * A chart laid out afresh, its right-hand edge put at the sheet's, which
   * the box is scrolled from (see scroll-corner), whatever width the sheet
   * still is from the chart before: then what is in view is as far from that
   * edge as the box is, and the sheet takes the chart's width at rest with
   * nothing on screen moving. A box scrolled from the left has the chart at
   * the sheet's left-hand edge instead. Closed up, the layer slides with the
   * box's scroll to show the chart from edge to edge, whatever width the
   * sheet is (see along), and nothing more is needed.
   */
  private anchorColumns() {
    if (this.content?.collapse) return;
    const width = parseFloat(this.sheet.style.width) || 0;
    this.columns.anchor(scrollsFromRight(this.scroller) && width > 0 ? width - this.size().width : 0);
  }

  /**
   * Give the sheet a width, and keep everything on it where it is on screen
   * if `keep`: scrolled from its right-hand edge, the box holds that edge
   * still, so the sheet's left-hand edge moves as it grows or shrinks, and the
   * layer is moved back by as much. Scrolled from the left, nothing moves.
   */
  private sheetWidth(width: number, keep: boolean) {
    const was = this.sheet.offsetLeft;
    this.sheet.style.width = `${width}px`;
    if (keep) this.columns.offset(this.sheet.offsetLeft - was);
  }

  /**
   * Where the box's scroll across puts the layer, with columns laid out
   * `places`: from where the box is along the room it has to scroll, as the
   * sheet now is, to as far along those columns (see along). The box goes
   * past the chart by its own padding, the margin left for a join's arrow,
   * and the round numbers.
   */
  private slideAcross(places: Places, left = this.scrolledTo().left): number {
    const course = this.courseAcross(places);
    if (!course) return 0;
    const box = this.within(left - this.sheet.offsetLeft, course.near, course.room);
    return box - boxAt(course, box);
  }

  /**
   * The way across as the box's scroll sees it, with columns laid out
   * `places` (see Course): nothing while the sheet has no size yet, or no
   * room to scroll along, when the layer stays at its edge. The box goes
   * past the chart by its own padding, the margin left for a join's arrow,
   * and the round numbers.
   */
  private courseAcross(places: Places): Course | undefined {
    const content = this.content;
    const width = parseFloat(this.sheet.style.width) || 0;
    if (!content?.collapse || width <= 0) return undefined;
    const style = getComputedStyle(this.scroller);
    const near = (parseFloat(style.paddingLeft) || 0) + content.margin;
    const far = gutter(content.cell) + (parseFloat(style.paddingRight) || 0);
    const size = this.scroller.clientWidth;
    const room = width - gutter(content.cell) + near + far - size;
    if (room <= 2) return undefined;
    const home = scrollsFromRight(this.scroller) ? 1 : 0;
    // The sheet is in whole pixels (see size): the part of one it is wider than the lines at rest is room past them.
    const over = roundedUp(this.columns.rest.start[0] + gutter(content.cell));
    return { places, rest: this.columns.rest, ref: this.columns.ref, size, near, far: far + over, room, home, cell: content.cell };
  }

  /** And down, with rows laid out `places`, the box going past the chart by its padding. */
  private slideDown(places: Places, top = this.scrolledTo().top): number {
    const course = this.courseDown(places);
    if (!course) return 0;
    const box = this.within(top - this.sheet.offsetTop, course.near, course.room);
    return box - boxAt(course, box);
  }

  private courseDown(places: Places): Course | undefined {
    const content = this.content;
    const height = parseFloat(this.sheet.style.height) || 0;
    if (!content?.collapse || height <= 0) return undefined;
    const style = getComputedStyle(this.scroller);
    const near = parseFloat(style.paddingTop) || 0;
    const far = parseFloat(style.paddingBottom) || 0;
    const size = this.scroller.clientHeight;
    const room = height + near + far - size;
    if (room <= 2) return undefined;
    const over = roundedUp(this.rows.rest.start[0]);
    return { places, rest: this.rows.rest, ref: this.rows.ref, size, near, far: far + over, room, home: 0, cell: content.cell };
  }

  /**
   * A box `at` along the sheet as far as its scroll can take it: a phone
   * bouncing the box past an end moves what is on the sheet with it, as any
   * scroll would, the layer staying where the end put it.
   */
  private within(at: number, near: number, room: number) {
    return Math.min(room - near, Math.max(-near, at));
  }


  /**
   * Where the box is scrolled to, within the scrolls it can take. Bouncing
   * past an end, an iPhone tells of scrolls beyond it, which the box springs
   * back from by itself: taken as they came, the lines were laid out and the
   * chart's edges kept in the box for a box past the end, and the chart came
   * to rest as far short of its corner as the box had bounced past it.
   */
  private scrolledTo() {
    const box = this.scroller;
    const [lowest, highest] = scrollAcross(box);
    const deepest = box.scrollHeight - box.clientHeight;
    // A way it can't be scrolled at all, it doesn't bounce either.
    const within = (at: number, low: number, high: number) => (high > low ? Math.min(high, Math.max(low, at)) : at);
    return { left: within(box.scrollLeft, lowest, highest), top: within(box.scrollTop, 0, deepest) };
  }

  /** What of the chart the box shows, from the chart's own top left: where the lines are drawn, or going. */
  private showing(going = false) {
    const scroll = this.scrolledTo();
    const x = scroll.left - this.sheet.offsetLeft - (going ? this.columns.targetShift : this.columns.shift);
    const y = scroll.top - this.sheet.offsetTop - (going ? this.rows.targetShift : this.rows.shift);
    return { x, y, width: this.scroller.clientWidth, height: this.scroller.clientHeight };
  }

  /**
   * A finger on the chart has hold of it. As one comes down - with nothing
   * else having the chart: a zoom's point, a stitch the box is being sent
   * to - it takes hold of the column and the row under it (see takeHold),
   * and until it lifts those two lines stay where they were on the sheet,
   * which goes with the finger as the box scrolls: the stitch it came down
   * on stays under it. The layer does not slide along with the scroll (see
   * along), where the chart went faster or slower than the finger wherever
   * lines had opened or closed since it last came to rest; and lines open
   * and close about the stitch held, before the stitch being worked.
   *
   * Under a finger nothing is remembered from one frame to the next but
   * what it took hold of. Where the layer goes is worked out from that
   * alone (see Axis.grab), and so is which lines show (see settleGrabbed):
   * wherever the finger is, the chart under it is one chart, however it got
   * there, and brought back to where it came down, the chart it came down
   * on. It was the line under the finger at the time that was held, and a
   * chart's edge kept out of the box came before it: the short rows at a
   * neck closing under a finger on the yoke, the yoke was slid down to keep
   * the chart's foot at the box's, the finger was then on another row, and
   * opening again about that, they pushed the rib off the foot of the box -
   * six rows down from where a pan there and back had begun.
   *
   * So nothing comes before the finger but the ends of the scroll. Lines
   * opening or closing between the finger and an edge of the chart carry
   * that edge on past the end of the scroll, or short of it with paper
   * past it; and the sheet keeps its size while the finger is down - grown
   * or shrunk at the top or the side the box is scrolled from, the box's
   * scroll would have to move by as much, and grown at the foot or the
   * other side, the end of the scroll would go on away from a box that was
   * at it, the chart's bottom rows cut off. So as the box nears an end the
   * chart is caught up with it, and at the end its edge is there (see
   * catchUpOf): out of reach nowhere, paper past it nowhere, and at the
   * bottom of the scroll the chart's foot at the box's however the rows
   * above open and close - the one place the stitch under the finger may
   * slip from it. And the
   * box's scroll is not where the chart is shown from until then. Lifted,
   * flung or still, the layer slides with the scroll again as it did, from
   * where the finger left it, the difference held (see Axis.held) and taken
   * into the scroll at rest.
   */
  private fingerHold() {
    const on = this.touching && !!this.finger && !!this.content?.collapse && !this.point && this.target === undefined;
    // A chart laid out afresh under the finger was let go of by that: taken hold of again as it is now.
    if (on && this.grab && this.columns.grabbing && this.rows.grabbing) return;
    if (this.grab) this.letGo();
    if (on) this.takeHold();
  }

  /** The column and row under the finger taken hold of, where they are drawn now - the chart's edge that way, for a finger past it. */
  private takeHold() {
    const { scene, cell, margin } = this.content!;
    const finger = this.finger!;
    // Where the scroll has the layer now, which may be a frame on from where it was last put.
    this.columns.follow();
    this.rows.follow();
    const column = lineAt(this.columns.places, scene.layout.columns, finger.x - margin - this.columns.shift, cell, 1).line;
    const row = lineAt(this.rows.places, scene.layout.rows, finger.y - this.rows.shift, cell, 1).line;
    this.columns.grab(column);
    this.rows.grab(row);
    this.grab = {
      columns: { map: this.columnMap!, places: this.columns.target },
      rows: { map: this.rowMap!, places: this.rows.target },
    };
  }

  /**
   * How far the layer goes on from `shift`, where a finger has it, with
   * lines laid out `places` and the box `at` along its scroll that way: the
   * chart caught up with the end of the scroll it is scrolled from - the
   * top, and the right-hand side, from which the box is scrolled across (see
   * scroll-corner) - where lines opening between the finger and that end
   * have put the chart's edge past it. The sheet can't grow that way while
   * the finger is down: it would have to move the box's scroll by as much,
   * and on an iPhone the next move of the finger puts the scroll back. So
   * as the box nears that end the chart is caught up instead, a part of how
   * far it is past at a time (see caughtUp), and at the end its edge is
   * there: never out of reach, and never paper past it on that account. A
   * function of the lines and the scroll alone, as the rest is under a
   * finger: brought back where it came down, the chart is as it was.
   */
  private catchUpOf(across: boolean, places: Places, shift: number, at: number): number {
    let by = 0;
    // Away from each end, the way the box's scroll goes from it.
    for (const end of this.endsOf(across, places, shift)) by += end.away * caughtUp(end.past, (at - end.end) * end.away, end.size, end.room, end.near);
    return by;
  }

  /** The box's scrolls that way from which the chart is no longer caught up with an end (see catchUpOf), with a finger putting the layer `shift` along: where its slide bends. */
  private catchUpBends(across: boolean, places: Places, shift: number): number[] {
    return this.endsOf(across, places, shift)
      .filter((end) => end.past !== 0)
      .flatMap((end) => [end.end + end.away * end.near, end.end + end.away * catchUpZone(end.past, end.size, end.room, end.near)]);
  }

  /**
   * The ends of the scroll that way, each as the box's scroll there, and
   * which way along the scroll is away from it; the box's length that way,
   * and the scroll's; and how far the chart's edge at that end is past the
   * sheet's edge - on beyond it, or, less than nought, short of it - a
   * finger putting the layer `shift` along with lines laid out `places`.
   * With nothing to scroll that way, only the end it is scrolled from: the
   * other edge goes where the lines put it, as at rest.
   */
  private endsOf(across: boolean, places: Places, shift: number): { end: number; away: number; size: number; room: number; near: number; past: number }[] {
    const box = this.scroller;
    const content = this.content;
    if (!content) return [];
    // Within a cell of an end the box counts as at it: a finger drawn along the box moves it a pixel or two the other way as well.
    const cell = content.cell;
    if (!across) {
      const height = parseFloat(this.sheet.style.height) || 0;
      if (height <= 0) return [];
      const room = Math.max(0, box.scrollHeight - box.clientHeight);
      const [size, near] = [box.clientHeight, endNear(cell, room)];
      // The chart's top, and its foot.
      const top = { end: 0, away: 1, size, room, near, past: -shift };
      if (room <= 1) return [{ ...top, room: Infinity, near: cell }];
      return [top, { end: room, away: -1, size, room, near, past: shift + places.start[0] - height }];
    }
    const width = parseFloat(this.sheet.style.width) || 0;
    if (width <= 0) return [];
    const [lowest, highest] = scrollAcross(box);
    const [room, size] = [highest - lowest, box.clientWidth];
    const near = endNear(cell, room);
    // The chart's left-hand edge, and its right-hand one, with its round numbers.
    const left = { end: lowest, away: 1, size, room, near, past: -shift };
    const right = { end: highest, away: -1, size, room, near, past: shift + places.start[0] + gutter(cell) - width };
    if (room > 1) return [left, right];
    return [{ ...(scrollsFromRight(box) ? right : left), room: Infinity, near: cell }];
  }

  /**
   * The finger lifted, or the chart taken from it. Where it let paper show
   * past an edge of the chart, the chart goes back to that edge, eased: the
   * box's scroll can't show past it, and left there the chart would jump
   * back as the box came to rest.
   */
  private letGo() {
    this.grab = undefined;
    const time = performance.now();
    const ways = [
      { axis: this.columns, keep: () => this.keepColumnsInBox(false) },
      { axis: this.rows, keep: () => this.keepRowsInBox() },
    ];
    for (const { axis, keep } of ways) {
      if (!axis.grabbing) continue;
      axis.release();
      const was = axis.targetShift;
      keep();
      if (Math.abs(axis.targetShift - was) >= 0.5) axis.go(time, reducedMotion());
    }
  }

  /**
   * The lines the box needs with a finger on the chart, worked out afresh:
   * from the lines as they were when it came down, with the box where it is
   * now by the two it has hold of - the rows in view deciding the columns
   * and the columns on screen the rows, as ever (see settle), until they
   * agree. Never from the lines as the frame before left them: then which
   * showed would turn on the way the finger came, where the rows and the
   * columns can settle on each other more ways than one. Says which
   * changed where they are going.
   */
  private settleGrabbed(): { columns: boolean; rows: boolean } {
    const grab = this.grab!;
    const { cell, scene } = this.content!;
    const scroll = this.scrolledTo();
    const corner = { x: scroll.left - this.sheet.offsetLeft, y: scroll.top - this.sheet.offsetTop };
    // The box where it was by the lines held when this was last worked out, and of the same size: the same lines.
    const seen = `${corner.x - this.columns.grabShift(grab.columns.places)}|${corner.y - this.rows.grabShift(grab.rows.places)}|${this.scroller.offsetWidth}|${this.scroller.offsetHeight}`;
    if (seen === grab.seen) return { columns: false, rows: false };
    grab.seen = seen;
    const [liveColumns, liveRows] = [this.liveColumns!, this.liveRows!];
    // Lines laid out for those that show: as the finger came down, as they are going, or laid out now.
    const known = {
      columns: [grab.columns, { map: this.columnMap!, places: this.columns.target }],
      rows: [grab.rows, { map: this.rowMap!, places: this.rows.target }],
    };
    const columnsShowing = () => {
      let found = known.columns.find((one) => sameLines(one.map.shows, liveColumns.shows));
      if (!found) {
        const map = mapOf(liveColumns);
        known.columns.push((found = { map, places: columnPlaces(map, cell, scene.breaks) }));
      }
      return found;
    };
    const rowsShowing = () => {
      let found = known.rows.find((one) => sameLines(one.map.shows, liveRows.shows));
      if (!found) {
        const map = rowMapOf(liveRows);
        known.rows.push((found = { map, places: rowPlaces(map, cell) }));
      }
      return found;
    };
    let [columns, rows] = [grab.columns, grab.rows];
    for (let round = 0; round < grabRounds; round++) {
      // What the box shows of the chart, the lines held where the finger has them, caught up with the end of the scroll.
      liveColumns.moveTo(...this.rowsInView(corner.y - this.rows.grabShift(rows.places), rows.places));
      const nextColumns = columnsShowing();
      liveRows.moveTo(this.onScreen(corner.x - this.columns.grabShift(nextColumns.places), nextColumns.map, nextColumns.places));
      const nextRows = rowsShowing();
      const settled = nextColumns === columns && nextRows === rows;
      [columns, rows] = [nextColumns, nextRows];
      if (settled) break;
    }
    const changed = { columns: columns.places !== this.columns.target, rows: rows.places !== this.rows.target };
    if (changed.columns) {
      this.columnMap = columns.map;
      this.columns.send(columns.places);
    }
    if (changed.rows) {
      this.rowMap = rows.map;
      this.rows.send(rows.places);
    }
    return changed;
  }

  /**
   * Let the columns and rows settle on each other: the rows in view decide
   * the columns, and the columns on screen decide the rows, each counted by
   * where the lines are going, so that easing never moves the window. Says
   * which changed. `fresh` lays them out at once, with nothing to hold still,
   * and `view` is where the box's top left corner is on the chart.
   */
  private settle(fresh: boolean, view: () => { x: number; y: number } = () => this.showing(true)): { columns: boolean; rows: boolean } {
    // What a finger has hold of comes before anything else there is to hold, and is worked out its own way: see fingerHold.
    if (!fresh && this.grab) return this.settleGrabbed();
    const content = this.content!;
    const { cell } = content;
    let columns = false;
    let rows = false;
    for (let round = 0; round < rounds; round++) {
      let moved = false;
      if (this.liveColumns!.moveTo(...this.rowsInView(view().y))) {
        this.columnMap = mapOf(this.liveColumns!);
        const to = columnPlaces(this.columnMap, cell, content.scene.breaks);
        if (fresh) {
          this.columns.reset(to);
          this.anchorColumns();
        } else {
          const end = this.boxAtEnd(true);
          const held = this.columnHeld();
          if (end) this.sendAtEnd(true, to, end);
          else if (held !== undefined) {
            this.columns.retarget(to, held);
            this.keepColumnsInBox();
          } else if (this.sendLines(this.columns, to, view().x, this.scroller.clientWidth)) this.keepColumnsInBox(false);
        }
        columns = moved = true;
      }
      if (this.liveRows!.moveTo(this.onScreen(view().x))) {
        this.rowMap = rowMapOf(this.liveRows!);
        const to = rowPlaces(this.rowMap, cell);
        if (fresh) this.rows.reset(to);
        else {
          const end = this.boxAtEnd(false);
          const held = this.rowHeld();
          if (end) this.sendAtEnd(false, to, end);
          else if (held !== undefined) {
            this.rows.retarget(to, held);
            this.keepRowsInBox();
          } else if (this.sendLines(this.rows, to, view().y, this.scroller.clientHeight)) this.keepRowsInBox();
        }
        rows = moved = true;
      }
      if (!moved) break;
    }
    return { columns, rows };
  }

  /**
   * `axis`'s lines sent on, with nothing held, from where they are going now
   * to `to`, the box `from` along the chart and `size` long: where the box's
   * scroll puts them (see along) - unless they open or close in a block near
   * the box (see blockNear), when the line in the middle of the box is held
   * still instead, and the rest open and close about it. The scroll's pivot
   * shares out what opens or closes about it, and a block opening there
   * shoved everything beyond it in the box along at once - at an end of the
   * chart, where the pivot is the box's edge, everything: flung down a raglan
   * from its neck, its columns opening beyond the round's first went by in a
   * frame; along the foot of the chart, past the short rows at the back of
   * the neck, the yoke went up and down the box. Held, the block opens past
   * the box's edge, there to scroll to, and nothing in the box moves but
   * with the finger. Lines opening here and there, as a yoke's make-ones do,
   * go as the scroll puts them, an edge the box is at kept at its own. Not
   * while the box is being sent to a stitch, or zoomed about a point, which
   * hold what they do. Says whether it held anything.
   */
  private sendLines(axis: Axis, to: Places, from: number, size: number): boolean {
    const was = axis.target;
    const held = this.target === undefined && !this.point && blockNear(was, to, from, size, blockOf) ? middleLine(was, to, from + size / 2) : undefined;
    if (held === undefined) {
      axis.send(to);
      return false;
    }
    axis.retarget(to, held);
    return true;
  }

  /**
   * What is held let go of as far as it would carry the chart's edge into
   * the box, where the box's scroll can't follow: held for lines opened at
   * the top of the chart (see sendLines), and the box then scrolled on down
   * to the foot before it came to rest, the foot would come up the box by as
   * much, blank paper under it, and the chart jump down for it at rest. So
   * as the box nears an edge the chart stays at it, as it does with nothing
   * held, while the scroll goes on to its end. Not under a finger, which
   * nothing comes before (see fingerHold).
   */
  private keepHeldInChart() {
    if (this.target !== undefined || this.point || this.grab) return;
    const ways = [
      { axis: this.columns, course: () => this.courseAcross(this.columns.places), at: () => this.scrolledTo().left - this.sheet.offsetLeft },
      { axis: this.rows, course: () => this.courseDown(this.rows.places), at: () => this.scrolledTo().top - this.sheet.offsetTop },
    ];
    for (const { axis, course: courseOf, at } of ways) {
      if (axis.moving || Math.abs(axis.held) < 0.5) continue;
      const course = courseOf();
      if (!course) continue;
      const to = insideChart(course, this.within(at(), course.near, course.room), axis.shift);
      if (Math.abs(to - axis.shift) >= 0.5) axis.absorbed(axis.held + to - axis.shift);
    }
  }

  /**
   * The rows in view, by where they are going, with the box `y` down the
   * chart: those any part of which is in it. Never none: a box off the chart,
   * flung past its edge while the sheet is still large or not yet caught up
   * with a zoom, counts the rows nearest it, as a box at that edge would.
   * With no rows there would be no columns, and so no rows ever again.
   *
   * Measured by the box's outer size, so a scrollbar coming or going cannot
   * feed back into it; and so are the columns on screen.
   */
  private rowsInView(y: number, places: Places = this.rows.target): [number, number] {
    const lines = this.content!.scene.layout.rows;
    const { start, size } = places;
    const span = this.scroller.offsetHeight;
    const within = (from: number) => rowsWithin(start, size, lines, from, from + span);
    let [first, last] = within(y);
    if (last < first) [first, last] = within(y < 0 ? 0 : Math.max(0, start[0] - span));
    return last < first ? [1, lines] : [first, last];
  }

  /** The columns on screen, by where they are going: those any part of which is in the box, and never none, as for the rows. */
  private onScreen(x: number, map: ColumnMap = this.columnMap!, places: Places = this.columns.target): Int32Array {
    const order = map.order;
    const { start, size } = places;
    const span = this.scroller.offsetWidth;
    const firstWhere = (test: (k: number) => boolean) => {
      let low = 0;
      let high = order.length;
      while (low < high) {
        const k = (low + high) >> 1;
        if (test(k)) high = k;
        else low = k + 1;
      }
      return low;
    };
    // Left to right along the order, so both edges rise.
    const within = (left: number) => [
      firstWhere((k) => start[order[k]] + size[order[k]] > left),
      firstWhere((k) => start[order[k]] >= left + span),
    ];
    let [from, to] = within(x);
    if (from >= to) [from, to] = within(x < 0 ? 0 : Math.max(0, start[0] - span));
    return from < to ? order.subarray(from, to) : order;
  }

  /**
   * Mark stale the tiles lines moving from `was` to `now` change: columns if
   * `across`, rows if not. A line keeps its place while none before it - to
   * its left, or above it - opens or closes, so only the tiles from the
   * first line that moved on are drawn differently: those before it are
   * left as they are, which while lines ease is often half of what is in
   * view or more, a frame. A little before it, too, for what is drawn over
   * the edge of a cell: a marker's arrow, a round's number.
   */
  private movedOn(was: Places, now: Places, across: boolean) {
    if (was === now) return;
    let from = Infinity;
    for (let line = 0; line < now.start.length; line++) {
      if (was.start[line] !== now.start[line] || was.size[line] !== now.size[line]) {
        from = Math.min(from, was.start[line], now.start[line]);
      }
    }
    if (from === Infinity) return;
    const edge = from - 3 * this.content!.cell;
    this.tiles.forEach((tile) => {
      if ((across ? tile.x : tile.y) + tileSize > edge) {
        tile.again ||= tile.painted === this.version;
        tile.painted = -1;
      }
    });
  }

  /**
   * Mark stale the tiles over the stitches that changed from done to to do,
   * or back, and a few cells either side, for what is drawn over the edge of
   * a cell; and across the whole chart, the rows whose marker lines change
   * tense as they are worked (see markerRowsChanging), wherever the line is
   * along them. Only the tiles over the stitches: marked stale all the way
   * across their rows, the tiles of a round's beginning were stale by its
   * end, and painted afresh as the knitting went on to the next round, in
   * the frame it got there (see warm).
   */
  private progressed(from: number, to: number) {
    const { scene, cell } = this.content!;
    const [low, high] = from < to ? [from, to] : [to, from];
    if (high - low > 5000) {
      this.version++;
      return;
    }
    const { start: top, size: height } = this.rows.places;
    const { start: left, size: width } = this.columns.places;
    let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let id = low + 1; id <= high; id++) {
      const row = scene.rowOf[id];
      if (!row) continue;
      const column = scene.columnOf[id];
      x0 = Math.min(x0, left[column]);
      x1 = Math.max(x1, left[column] + width[column]);
      y0 = Math.min(y0, top[row]);
      y1 = Math.max(y1, top[row] + height[row]);
    }
    const reach = 3 * cell;
    const across = { x0: x0 - reach, x1: x1 + reach };
    let [b0, b1] = [Infinity, -Infinity];
    const rows = scene.layout.rows;
    for (const row of markerRowsChanging(scene, from, to)) {
      if (row < 1 || row > rows) continue;
      b0 = Math.min(b0, top[row]);
      b1 = Math.max(b1, top[row] + height[row]);
    }
    this.tiles.forEach((tile) => {
      // A row up and down too: a turned stitch's veil covers its part in the row above (see paintRegion's doubles).
      const over = tile.y < y1 + cell && tile.y + tileSize > y0 - cell && tile.x < across.x1 && tile.x + tileSize > across.x0;
      const lined = tile.y < b1 && tile.y + tileSize > b0;
      if (over || lined) tile.painted = -1;
    });
  }

  /** The tiles over these stitches, to be painted again. */
  private repaintOver(ids: (number | undefined)[]) {
    const { scene, cell } = this.content!;
    const { start: top, size: height } = this.rows.places;
    const { start: left, size: width } = this.columns.places;
    for (const id of ids) {
      const row = id === undefined ? 0 : scene.rowOf[id];
      if (id === undefined || !row) continue;
      const column = scene.columnOf[id];
      this.tiles.forEach((tile) => {
        const over =
          tile.x < left[column] + width[column] + cell && tile.x + tileSize > left[column] - cell &&
          tile.y < top[row] + height[row] + cell && tile.y + tileSize > top[row] - cell;
        if (over) tile.painted = -1;
      });
    }
  }

  private schedule() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.update();
    });
  }

  /** Whether the stitch to be worked next is on screen, as drawn now. */
  private followShowing(): boolean {
    const follow = this.content!.follow;
    return follow !== undefined && this.showingOf(follow);
  }

  /** Whether a stitch is on screen, as drawn now. */
  private showingOf(id: number): boolean {
    return this.showingAcross(id) && this.showingDown(id);
  }

  /** Whether a stitch's column is in the box, as drawn now, and its row; whether or not the other is. */
  private showingAcross(id: number): boolean {
    const at = this.placeOnLayer(id);
    const view = this.showing();
    return !!at && at.x < view.x + view.width && at.x + at.width > view.x;
  }

  private showingDown(id: number): boolean {
    const at = this.placeOnLayer(id);
    const view = this.showing();
    return !!at && at.y < view.y + view.height && at.y + at.height > view.y;
  }

  /**
   * Which column to hold still as the columns move, if any: one being
   * scrolled or zoomed to, or the stitch being worked if it is on screen.
   * Otherwise the layer goes only where the box's scroll puts it (see
   * along), and holds no column of its own.
   */
  private columnHeld(): number | undefined {
    const { scene, follow } = this.content!;
    if (this.point) return this.point.column;
    if (this.target !== undefined && scene.rowOf[this.target] && this.showingAcross(this.target)) return scene.columnOf[this.target];
    if (this.followShowing()) return scene.columnOf[follow!];
    return undefined;
  }

  /**
   * Where to send the box for the stitch `id`, out of sight, to come to rest
   * `inBox` - from the box's top left - once it is there: with the lines then
   * showing laid out as they will be, and nothing held still on the way, so
   * that the lines open and close about the scroll's own pivot as the box
   * goes (see along), as for a scroll by hand. What opens or closes between
   * here and there comes into it only through where the scroll puts the
   * pivot; the rest is what the box will show once there. Worked out as
   * settle would, at each scroll: for the lines as they are going, the scroll
   * that puts the stitch where it should be - where the box is along the
   * chart only ever grows as it scrolls on, so it is found by halving - then
   * the rows in view there, the columns those need and the rows those need,
   * and again, until the lines stop changing. A scroll the box can't take is
   * held at the end it can. As a scroll of the box's own.
   */
  destination(id: number, inBox: { x: number; y: number }, held = { across: false, down: false }): { left: number; top: number } | undefined {
    const content = this.content;
    if (!content?.collapse || !this.liveColumns || !this.liveRows || !this.columnMap) return undefined;
    const { scene, cell } = content;
    const row = scene.rowOf[id];
    if (!row) return undefined;
    const column = scene.columnOf[id];
    const box = this.scroller;
    const [lowest, highest] = scrollAcross(box);
    const deepest = Math.max(0, box.scrollHeight - box.clientHeight);
    const sheetLeft = this.sheet.offsetLeft;
    const sheetTop = this.sheet.offsetTop;
    // The scroll, between `low` and `high`, at which `off` - how far the stitch is from where it should be - comes to nought.
    const solve = (low: number, high: number, off: (at: number) => number) => {
      if (high <= low || off(low) >= 0) return low;
      if (off(high) <= 0) return high;
      for (let k = 0; k < 48 && high - low > 0.01; k++) {
        const mid = (low + high) / 2;
        if (off(mid) < 0) low = mid;
        else high = mid;
      }
      return (low + high) / 2;
    };
    let columns = this.columns.target;
    let rows = this.rows.target;
    // An axis the stitch is held still on goes where it is drawn now, and shows the chart from its place there as the lines are going.
    const drawn = this.place(id)!;
    let left = box.scrollLeft;
    let top = box.scrollTop;
    for (let round = 0; round < 8; round++) {
      const across = (at: number) => this.slideAcross(columns, at) + this.columns.targetHeld;
      const down = (at: number) => this.slideDown(rows, at) + this.rows.targetHeld;
      left = held.across ? sheetLeft + drawn.x - inBox.x : solve(lowest, highest, (at) => at - (sheetLeft + across(at) + columns.start[column] - inBox.x));
      top = held.down ? drawn.y - inBox.y : solve(0, deepest, (at) => at - (down(at) + rows.start[row] - inBox.y));
      // What the box shows there, from the chart's own top left, and the lines it needs.
      const x = held.across ? columns.start[column] - inBox.x : left - sheetLeft - across(left);
      const y = held.down ? rows.start[row] - inBox.y : top - sheetTop - down(top);
      const live = new LiveColumns(this.liveColumns.index, scene.joins.across);
      live.moveTo(...this.rowsInView(y, rows));
      const nextMap = mapOf(live);
      const nextColumns = columnPlaces(nextMap, cell, scene.breaks);
      const liveRows = new LiveRows(this.liveRows.index, scene.joins.up);
      liveRows.moveTo(this.onScreen(x, nextMap, nextColumns));
      const nextRows = rowPlaces(rowMapOf(liveRows), cell);
      const same = (a: Places, b: Places) => a.start.length === b.start.length && a.start.every((v, k) => Math.abs(v - b.start[k]) < 0.01);
      const settled = same(nextColumns, columns) && same(nextRows, rows);
      columns = nextColumns;
      rows = nextRows;
      if (settled) break;
    }
    return { left, top };
  }

  /** And which row, likewise. */
  private rowHeld(): number | undefined {
    const { scene, follow } = this.content!;
    if (this.point) return this.point.row;
    if (this.target !== undefined && scene.rowOf[this.target] && this.showingDown(this.target)) return scene.rowOf[this.target];
    if (this.followShowing()) return scene.rowOf[follow!];
    return undefined;
  }


  /**
   * Have the rows, once there, fill the box up and down as its scroll will
   * at rest. Rows closing between the row held and an edge of the chart in
   * view would pull that edge into the box, and leave a gap for the box to
   * jump across when it comes to rest; then the edge is held still instead.
   * Not while the box is being scrolled to a stitch, or zoomed about one:
   * where it is going was worked out from that stitch's place on the sheet.
   * The box goes past the chart's foot by its own padding, as its scroll
   * takes it at rest: held short of that, at the foot of the chart rows
   * opening far above, out of view, pulled the chart up the box by as much.
   */
  private keepRowsInBox() {
    if (this.target !== undefined || this.point) return;
    const { from, size, lowest, room } = this.boxAlong(false);
    this.rows.keepBox(from, size, lowest, room);
  }

  /**
   * Where the box is along the sheet that way, its length, the least it can
   * be along - where its scroll is nought - and how far its scroll goes on
   * past the chart's far edge: down, the box's own padding; across, the
   * round numbers and its padding past them. What Axis.keepBox keeps it
   * within.
   */
  private boxAlong(across: boolean): { from: number; size: number; lowest: number; room: number } {
    const box = this.scroller;
    const style = getComputedStyle(box);
    if (!across) {
      const top = this.sheet.offsetTop;
      return { from: this.scrolledTo().top - top, size: box.clientHeight, lowest: -top, room: parseFloat(style.paddingBottom) || 0 };
    }
    const left = this.sheet.offsetLeft;
    const room = gutter(this.content!.cell) + (parseFloat(style.paddingRight) || 0);
    return { from: this.scrolledTo().left - left, size: box.clientWidth, lowest: scrollAcross(box)[0] - left, room };
  }

  /**
   * Which end of the chart the box is at that way, as the lines are going,
   * or within a cell of: where lines open or close, its edge there is kept
   * where it is in the box, before the stitch being worked or anything in
   * the middle of the box - the chart's foot at the foot of the box, however
   * the rows above it open and close as it scrolls across. Within a cell,
   * as a finger drawn across the box moves it a pixel or two down or up as
   * well. Not while the box is being sent to a stitch, or zoomed about a
   * point, which hold what they do.
   */
  private boxAtEnd(across: boolean): { end: "low" | "high"; by: number } | undefined {
    if (this.target !== undefined || this.point) return undefined;
    const { from, size, lowest, room } = this.boxAlong(across);
    return (across ? this.columns : this.rows).endOf(from, size, lowest, room, this.content!.cell);
  }

  /** The lines that way sent to `to`, the box kept as far from the `end` of the chart it is at: see boxAtEnd. */
  private sendAtEnd(across: boolean, to: Places, end: { end: "low" | "high"; by: number }) {
    const axis = across ? this.columns : this.rows;
    axis.send(to);
    const { from, size, lowest, room } = this.boxAlong(across);
    axis.keepEnd(from, size, lowest, room, end);
  }

  /**
   * Scrolled from the right, whether the chart's right-hand edge, as drawn
   * now, is within a box of the box's: near enough for the box to be
   * scrolled to it before rest, past which it can't be until then (see
   * keepColumnsInBox). Further off, columns opening between the two can
   * run on out of sight.
   */
  private nearRight(): boolean {
    if (!scrollsFromRight(this.scroller)) return false;
    const view = this.showing();
    return this.columns.places.start[0] <= view.x + 2 * view.width;
  }

  /**
   * And the columns, always but while zoomed about a point: the box stays
   * inside the chart as the columns move, however those between the line
   * held and an edge open or close. Above all, the chart's right-hand edge -
   * column 1, and the round numbers beside it - is never carried into the
   * box, as it would be when columns close between it and a stitch held
   * still near it: the box can't be scrolled past that edge, so there would
   * be nothing in the gap, and the box would only be put right at rest, by a
   * scroll a phone can lose. A chart narrower than the box has nothing to
   * scroll, and is left as it is. `reach`: nor carried out of the box's
   * reach, past its right-hand edge - but for what is held still so that
   * nothing in the box moves (see sendLines), where it is let go there as
   * the top of the chart is, to scroll to once at rest: pulled back, it
   * shoved what was in the box along, 150 pixels in a frame, flung down a
   * raglan from its neck as its columns opened beyond the round's first.
   */
  private keepColumnsInBox(reach = true) {
    if (this.point) return;
    // The chart, its round numbers, and the box's own padding past them.
    const { from, size, lowest: least, room } = this.boxAlong(true);
    if (this.columns.target.start[0] + room < size) return;
    const left = this.sheet.offsetLeft;
    const was = this.columns.targetShift;
    const highest = scrollAcross(this.scroller)[1];
    this.columns.keepBox(from, size, least, room);
    if (reach && this.nearRight()) {
      /*
       * Nor carried out past the furthest right the box can go, which
       * holding a stitch still would do as columns close between it and
       * the edge: the box can't follow it there, and what it held would be
       * out of reach. Scrolled from the left, the sheet grows to meet it.
       *
       * Only with that edge within a box of the box, though. Further off,
       * columns opening between the two run on out of sight, and are taken
       * into the sheet at rest, as those closing there are: held back only
       * as they opened, the stitch held would creep a column each time.
       */
      const most = highest - left - (this.columns.target.start[0] + room - size);
      if (this.columns.targetShift > most) this.columns.targetShift = most;
    }
    const by = this.columns.targetShift - was;
    if (this.target !== undefined && Math.abs(by) >= 0.5) this.onTargetMoved?.(by);
  }

  /** The chart's width on the sheet, with room for the round numbers, and its height. */
  private size() {
    const content = this.content!;
    /*
     * In whole pixels: zoomed out, a cell is a part of a pixel and so the
     * chart may be, and the sheet's offset in the box, read in whole pixels,
     * would then be a pixel out from where its scroll puts it - the layer
     * slid a pixel at an end, never quite at rest.
     */
    return {
      width: whole(this.columns.places.start[0] + gutter(content.cell)),
      height: whole(this.rows.places.start[0]),
    };
  }

  /**
   * While the box is moving the sheet only ever grows, which never moves its
   * scroll. At rest, the layer goes back to the sheet's corner, the sheet
   * takes the chart's size, and the box is scrolled by however far the layer
   * moved. Says whether the layer moved, and with it every place on the sheet.
   */
  private fitSheet(time: number): boolean {
    const content = this.content!;
    const wanted = this.size();
    const style = this.sheet.style;
    if (!content.collapse) {
      style.width = `${wanted.width}px`;
      style.height = `${wanted.height}px`;
      return false;
    }
    // Where the browser tells when a scroll the knitter set going has ended, not until it has, or a while has gone by without.
    const ended = !this.scrolling || time - this.scrolledAt >= endAfter;
    const still = !this.touching && !this.columns.moving && !this.rows.moving && time - this.movedAt >= settling && ended;
    const width = parseFloat(style.width) || 0;
    const height = parseFloat(style.height) || 0;
    // Moved by a hundredth of a pixel or more: the sums of where the scroll puts the layer may come to less.
    const shifted = Math.abs(this.columns.shift) >= 0.01 || Math.abs(this.rows.shift) >= 0.01;
    if (!still) {
      if (width === 0) {
        // Nothing on it yet to keep still.
        this.sheetWidth(wanted.width, false);
        style.height = `${wanted.height}px`;
      } else if (this.target !== undefined && wanted.width > width) {
        /*
         * While the box is being sent to a stitch, a sheet too narrow for it
         * would leave the stitch out of reach until rest. So it grows,
         * keeping everything where it is on screen, and the box is sent
         * again to the same place, which the browser now counts from an
         * edge further away.
         */
        this.sheetWidth(wanted.width, true);
        this.onTargetMoved?.(0);
      }
      if (width > 0 && this.target !== undefined && wanted.height > height) {
        /*
         * And too short for it, the box would stop short of the stitch, held
         * at the sheet's foot, and be left there at rest with the stitch out
         * of sight. It grows downwards, which moves nothing above, the rows
         * held where they are against the box's longer way to scroll.
         */
        style.height = `${wanted.height}px`;
        this.rows.limit(this.rows.targetShift);
        this.onTargetMoved?.(0);
      }
      /*
       * Otherwise the sheet keeps its size until rest, whatever opens and
       * closes meanwhile: the layer slides with the box's scroll so that the
       * box shows the chart from edge to edge however wide or tall it has
       * grown or shrunk (see along), and a scroll under way is never moved.
       */
      /*
       * Looked at again until at rest, while there is something to put right
       * then: a stitch or a point held to let go of, or the sheet. A finger
       * still down looks again itself when it lifts.
       */
      const owed = shifted || width !== wanted.width || height !== wanted.height || this.target !== undefined || this.point;
      if (!this.touching && owed) this.schedule();
      return false;
    }
    this.target = undefined;
    this.stillFor = undefined;
    this.aimed = undefined;
    this.point = undefined;
    const touched = this.touched;
    this.touched = false;
    if (!shifted && width === wanted.width && height === wanted.height) return false;
    /*
     * Read before the sheet shrinks, which may cut the box's scroll back to
     * fit. Scrolled from its right-hand edge, the box keeps its place as the
     * sheet shrinks away from it, the layer moving back by as much (see
     * sheetWidth): it is only scrolled across by however far the layer had
     * moved beyond that - nothing, when the columns that closed were all to
     * the left of the line held, as they most often are. A scroll set here
     * can be lost on a phone scrolling the box itself; one not set cannot -
     * and one lost is found out, and made up for (see checkPutRight).
     * It is what is held taken into the scroll, as a glide takes it each
     * frame (see absorb), where the lines the scroll is measured along are
     * made those showing: then the scroll puts the box just as far along as
     * it is, and what was held, the layer's shift, is the scroll's to make.
     */
    const { left, top } = this.scrolledTo();
    // Whether the pivot is measured along the lines as they are now from here on: see keepsRef.
    const view = this.showing();
    const keepColumns = keepsRef(this.columns.ref, this.columns.places, view.width, content.cell);
    const keepRows = keepsRef(this.rows.ref, this.rows.places, view.height, content.cell);
    this.sheetWidth(wanted.width, width > 0);
    style.height = `${wanted.height}px`;
    const x = this.columns.rebase(keepColumns);
    const y = this.rows.rebase(keepRows);
    this.shiftLayer(0, 0);
    if (Math.abs(x) >= 0.5) this.scroller.scrollLeft = left - x;
    if (y) this.scroller.scrollTop = top - y;
    // Checked at once, and as the browser tells of the scroll for a moment after.
    this.putRight = touched ? { time: performance.now(), left, top, x: Math.abs(x) >= 0.5 ? x : 0, y } : undefined;
    this.checkPutRight();
    return shifted;
  }

  /**
   * The scroll put right at rest (see fitSheet), checked against what the
   * browser has made of it: at once, and each time it tells of the scroll
   * for a moment after. An iPhone still scrolling the box itself keeps its
   * own scroll over one set meanwhile (WebKit's bug 187449), and the layer,
   * put back at the sheet's edge for a scroll that never came, would leave
   * everything in the box that far off: the whole chart jumping, a moment
   * after it seemed to have come to rest. So where the scroll is nearer
   * where it was than where it was put, the layer is put back off the
   * sheet's edge by as much as the scroll is short, nothing on screen
   * moving for it, and the box is put right again once it has been still
   * a while more: not straight away, the browser keeping its own a moment
   * longer, as an iPhone does after a long pinch. Only a pixel or more: a
   * part of one is the browser's own rounding.
   */
  private checkPutRight() {
    const put = this.putRight;
    if (!put) return;
    if (performance.now() - put.time > putRightFor) {
      this.putRight = undefined;
      return;
    }
    const box = this.scroller;
    const now = this.scrolledTo();
    const ways = [
      { axis: this.columns, from: put.left, by: put.x, at: now.left, range: scrollAcross(box), across: true },
      { axis: this.rows, from: put.top, by: put.y, at: now.top, range: [0, box.scrollHeight - box.clientHeight], across: false },
    ];
    for (const { axis, from, by, at, range, across } of ways) {
      // Where it was put, as far as the box can be scrolled, where it can be: past an end, the browser holds it at the end.
      const [low, high] = range;
      const to = high > low ? Math.min(high, Math.max(low, from - by)) : from - by;
      if (Math.abs(from - to) < 1 || Math.abs(at - from) >= Math.abs(at - to)) continue;
      axis.anchor(axis.shift + at - to);
      if (across) put.x = 0;
      else put.y = 0;
      // The box is still the browser's own: the scroll put right again at the next rest is checked as this one was.
      this.touched = true;
      this.movedAt = performance.now();
      this.schedule();
    }
    if (Math.abs(put.x) < 1 && Math.abs(put.y) < 1) this.putRight = undefined;
  }

  /**
   * Bring everything up to date with what is in view. `drawing` while the
   * chart itself is being drawn: then anything placed over the tiles is told
   * lines moved on the next frame, not in the middle of the drawing, which
   * would only draw it again.
   */
  update(drawing = false) {
    const content = this.content;
    if (!content) return;
    const time = performance.now();
    this.fingerHold();
    let moved = false;
    // Whether the lines changed where they are going, or the sheet its size: where the box is being sent may have moved (see reAim).
    let settled = false;
    const sheetWas = `${this.sheet.style.width}|${this.sheet.style.height}|${this.sheet.offsetLeft}`;
    if (content.collapse && this.liveColumns && this.liveRows) {
      const live = { columns: this.liveColumns, rows: this.liveRows };
      const rowsWere = [live.columns.first, live.columns.last];
      const columnsWere = [live.rows.low, live.rows.high];
      const changed = this.settle(false);
      settled = changed.columns || changed.rows;
      if (changed.columns || changed.rows) {
        // Nothing in view before still in view, either way: easing would only sweep the lines across the box.
        const jumped =
          live.columns.last < rowsWere[0] ||
          live.columns.first > rowsWere[1] ||
          live.rows.high < columnsWere[0] ||
          live.rows.low > columnsWere[1];
        const now = jumped || this.cost > budget || reducedMotion();
        const was = { columns: this.columns.places, rows: this.rows.places };
        if (changed.columns) this.columns.go(time, now);
        if (changed.rows) this.rows.go(time, now);
        this.movedOn(was.columns, this.columns.places, true);
        this.movedOn(was.rows, this.rows.places, false);
        moved = true;
      }
    }
    for (const [axis, across] of [[this.columns, true], [this.rows, false]] as const) {
      if (!axis.moving) continue;
      const was = axis.places;
      // Finished at once when the frames of easing have turned out too slow.
      axis.step(time, this.cost > budget);
      this.movedOn(was, axis.places, across);
      moved = true;
    }
    const shown = `${this.columnMap?.count ?? 0}|${this.rowMap?.count ?? 0}`;
    if (shown !== this.shown) {
      this.shown = shown;
      this.container.dataset.columnsShowing = String(this.columnMap?.count ?? 0);
      this.container.dataset.rowsShowing = String(this.rowMap?.count ?? 0);
    }
    // The layer goes where the box's scroll puts it, every frame.
    this.columns.follow();
    this.rows.follow();
    const rebased = this.fitSheet(time);
    // And again for the sheet as it is now, given a size or brought to rest.
    this.columns.follow();
    this.rows.follow();
    this.keepHeldInChart();
    this.reAim(settled || rebased || sheetWas !== `${this.sheet.style.width}|${this.sheet.style.height}|${this.sheet.offsetLeft}`);
    const [x, y] = this.onPixels(this.columns.shift, this.rows.shift);
    this.shiftLayer(x, y);
    this.paintTiles(content, time, moved);
    if (this.container.classList.contains("chart-tiles-keep")) {
      const resting = !this.touching && !this.columns.moving && !this.rows.moving && time - this.movedAt >= settling;
      if (resting) this.container.classList.remove("chart-tiles-keep");
      else this.schedule();
    }
    this.hud?.frame(time, this.paints, this.paintTime, this.heading, this.past, this.paintedAhead());
    this.placeNext(content);
    this.placeRuler(content);
    this.stillRuler(time);
    this.lookForFollow(time);
    if (this.columns.moving || this.rows.moving) this.schedule();
    if (moved || rebased || this.toTell) {
      if (drawing) {
        this.toTell = true;
        this.schedule();
      } else {
        this.toTell = false;
        this.onMove?.(true);
      }
    }
  }

  /**
   * The layer moved by `x` and `y`, but put on whole pixels of the screen's
   * own: the tiles are painted at the screen's pixels, and only drawn on
   * them are they sharp. Put a part of a pixel off, every line is smeared
   * across two; moved by parts of a pixel as lines ease or the layer slides,
   * they shimmer, sharp one frame and smeared the next. So the layer goes to
   * the nearest whole pixel, from wherever the page has put the tiles' box,
   * which may be no whole pixel itself - a third of a pixel at most, on a
   * phone, and nothing anyone could see move.
   */
  private onPixels(x: number, y: number): [number, number] {
    const ratio = window.devicePixelRatio || 1;
    const origin = this.container.getBoundingClientRect();
    const snap = (at: number, by: number) => clean(Math.round((at + by) * ratio) / ratio - at);
    return [snap(origin.left, x), snap(origin.top, y)];
  }

  private paintTiles(content: TileContent, time: number, moved: boolean) {
    const view = this.showing();
    // Which way the box is going, and how fast: see below, and `lead`.
    const { heading } = this;
    // At least a frame, the box having gone as far in no time at all only as a frame's worth.
    const since = Math.max(16, time - heading.time);
    for (const axis of ["x", "y"] as const) {
      const by = view[axis] - this.lastView[axis];
      if (Math.abs(by) > 0.5) {
        heading[axis] = Math.sign(by);
        heading.at[axis] = time;
        heading.speed[axis] = heading.speed[axis] / 2 + Math.abs(by) / since / 2;
      } else if (time - heading.at[axis] > headingFor) {
        heading[axis] = 0;
        heading.speed[axis] = 0;
      }
    }
    heading.time = time;
    this.lastView = { x: view.x, y: view.y };
    // How far past the box to paint on each side: further on the side it is going, the faster it goes.
    const onward = (axis: "x" | "y") => Math.min(furthest, Math.max(ahead, heading.speed[axis] * lead));
    const past = {
      x0: heading.x < 0 ? onward("x") : ahead,
      x1: heading.x > 0 ? onward("x") : ahead,
      y0: heading.y < 0 ? onward("y") : ahead,
      y1: heading.y > 0 ? onward("y") : ahead,
    };
    this.past = past;
    const { margin } = content;
    const size = this.size();
    const chartWidth = size.width + margin;
    const chartHeight = size.height;
    // Tiles are counted from the room left of the chart, so that is painted too.
    const span = (from: number, to: number, extent: number) => [
      Math.max(0, Math.floor(from / tileSize)),
      Math.min(Math.ceil(extent / tileSize) - 1, Math.floor((to - 1) / tileSize)),
    ];
    const near = (x0: number, x1: number, y0: number, y1: number) => [
      ...span(x0 + margin, x1 + margin, chartWidth),
      ...span(y0, y1, chartHeight),
    ];
    const [vx0, vx1, vy0, vy1] = near(view.x, view.x + view.width, view.y, view.y + view.height);
    const [tx0, tx1, ty0, ty1] = near(view.x - past.x0, view.x + view.width + past.x1, view.y - past.y0, view.y + view.height + past.y1);
    const state = this.stateFor(content);
    this.clock++;
    const wanted = new Set<string>();
    const stale: Tile[] = [];
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const key = `${tx}|${ty}`;
        wanted.add(key);
        let tile = this.tiles.get(key);
        if (!tile) {
          const canvas = this.canvas();
          tile = { key, tx, x: 0, y: ty * tileSize, canvas, painted: -1, used: 0, placed: false };
          this.tiles.set(key, tile);
        }
        // From the chart's own left edge, which moves against the tiles as the room left of it does with the cell size.
        tile.x = tx * tileSize - margin;
        tile.used = this.clock;
        if (tile.painted !== this.version) stale.push(tile);
      }
    }
    // What is in view first, then what is about to be, while there is time.
    const inView = (tile: Tile) => tile.tx >= vx0 && tile.tx <= vx1 && tile.y / tileSize >= vy0 && tile.y / tileSize <= vy1;
    /*
     * While lines ease, every tile is drawn afresh each frame, so of each
     * tile only the part in view and a little round it is painted: the rest
     * of a tile would be painted only to be painted again the next frame. It
     * is painted once the lines come to rest. Painting what could not be
     * shown, it was most of the work of a frame of easing, and on a phone the
     * frames came late for it. A little round it, but `ahead` on the side
     * the box is going: a phone scrolls on ahead of what it has told of, and
     * bounces past an end, so more shows that way than the scroll says - a
     * box painted only as far as the scroll put it showed blank paper there.
     * The way it is going is kept a little while: a busy phone tells of its
     * scroll every other frame, and the box seemingly still for a frame went
     * on the next by a frame's worth and more.
     */
    const easing = this.columns.moving || this.rows.moving;
    /*
     * Lines easing open or shut slide the box across them one way while the
     * scroll may take it the other, and which way it went last frame says
     * little of the next: a fling begun as columns ease went the width of
     * the margin and more the other way in a frame, and showed old chart
     * along its leading edge. So across lines that are easing, it is `ahead`
     * either side.
     */
    const [easeX, easeY] = [this.columns.moving, this.rows.moving];
    const shown: Rect = {
      x0: view.x - (easeX || heading.x < 0 ? past.x0 : easingMargin),
      y0: view.y - (easeY || heading.y < 0 ? past.y0 : easingMargin),
      x1: view.x + view.width + (easeX || heading.x > 0 ? past.x1 : easingMargin),
      y1: view.y + view.height + (easeY || heading.y > 0 ? past.y1 : easingMargin),
    };
    const partOf = (tile: Tile): Rect => ({
      x0: Math.max(tile.x, shown.x0),
      y0: Math.max(tile.y, shown.y0),
      x1: Math.min(tile.x + tileSize, shown.x1),
      y1: Math.min(tile.y + tileSize, shown.y1),
    });
    // A tile painted in part wants painting again for any more of it to show, or once the lines are at rest.
    for (const tile of this.tiles.values()) {
      if (tile.painted !== this.version || !tile.part || !wanted.has(tile.key)) continue;
      const needed = partOf(tile);
      if (!easing || !covers(tile.part, needed)) stale.push(tile);
    }
    let left = false;
    const fresh = stale.filter(inView);
    const again = fresh.every((tile) => tile.again);
    for (const tile of fresh) this.paint(tile, content, state, easing ? partOf(tile) : undefined);
    const spent = performance.now() - time;
    /*
     * A phone too slow to ease the lines has them moved at once instead,
     * until it is quick enough again. Counted in the frames that paint again
     * what lines moved, as every frame of easing does - and not in one that
     * paints tiles for the first time as the chart is, opened or zoomed or
     * scrolled to, which is slower, the first of all much slower, and says
     * little of a frame of easing: counted, a chart slow to open had the
     * first columns to open after it jump open, however long after, on a
     * machine that eases them well enough.
     */
    if (moved && fresh.length > 0 && again) this.cost = this.cost * 0.6 + spent * 0.4;
    if (easing) {
      // And the tiles round the box, as far as is painted round it: see above.
      for (const tile of stale) if (!inView(tile)) this.paint(tile, content, state, partOf(tile));
      return this.keep(wanted);
    }
    /*
     * Then round the box, nearest first, while there is time; but what is
     * just past the box is painted whatever the time, if only in part: it
     * is what a fling or a bounce shows next, before the page has said so.
     */
    const meets = (part: Rect) => part.x1 > part.x0 && part.y1 > part.y0;
    const round = stale.filter((tile) => !inView(tile));
    const distance = (tile: Tile) =>
      Math.max(0, view.x - tile.x - tileSize, tile.x - view.x - view.width) +
      Math.max(0, view.y - tile.y - tileSize, tile.y - view.y - view.height);
    round.sort((a, b) => distance(a) - distance(b));
    for (const tile of round) {
      if (performance.now() - time <= spent + spare) this.paint(tile, content, state);
      else {
        left = true;
        const part = partOf(tile);
        const had = tile.painted === this.version ? tile.part : undefined;
        if (meets(part) && !(had && covers(had, part))) this.paint(tile, content, state, part);
      }
    }
    if (left) this.schedule();
    this.keep(wanted);
  }

  /**
   * The tiles the box will show with the stitch `id` brought `inBox`, painted
   * ahead while there is nothing else to do: the next round's beginning,
   * while the knitting is along this one. Going on to it, the box goes from
   * the chart's far side to its right-hand edge (see Glide's setOff), and
   * every tile it showed there was painted in the frame it got there, most
   * of that frame's work - the tiles of a round's beginning long since given
   * up for those along it, or stale. Painted with the lines as they are now,
   * which one row up from the rows in view they mostly still are; kept as
   * used now, and looked at again after every stitch, so that they are kept
   * as the knitting goes on along the round, and painted again only where
   * something on them has changed.
   */
  warm(id: number, inBox: { x: number; y: number }) {
    clearTimeout(this.warming);
    const content = this.content;
    if (!content || this.touching || this.target !== undefined || this.columns.moving || this.rows.moving) return;
    const at = this.placeOnLayer(id);
    if (!at) return;
    const { margin } = content;
    const view = this.showing();
    const size = this.size();
    // As far along and down the chart as the box can go: see reachable, in Chart.
    const x = Math.min(Math.max(at.x - inBox.x, -margin), Math.max(size.width - view.width, -margin));
    const y = Math.min(Math.max(at.y - inBox.y, 0), Math.max(size.height - view.height, 0));
    /*
     * The stretch the box will show on its way: from where the glide sets off,
     * a box short of there, put at once (see Glide's setOff). Nearer than
     * that, it glides from where it is, over what is painted round the box
     * already, and there is nothing to paint ahead.
     */
    const far = (to: number, from: number, extent: number) => Math.abs(to - from) > extent * glideFarOff;
    if (!far(x, view.x, view.width) && !far(y, view.y, view.height)) return;
    const setOff = (to: number, from: number, extent: number) => (far(to, from, extent) ? to - Math.sign(to - from) * extent : to);
    const [x0, y0] = [setOff(x, view.x, view.width), setOff(y, view.y, view.height)];
    const span = (from: number, to: number, extent: number) => [
      Math.max(0, Math.floor(from / tileSize)),
      Math.min(Math.ceil(extent / tileSize) - 1, Math.floor((to - 1) / tileSize)),
    ];
    const [tx0, tx1] = span(Math.min(x, x0) + margin, Math.max(x, x0) + view.width + margin, size.width + margin);
    const [ty0, ty1] = span(Math.min(y, y0), Math.max(y, y0) + view.height, size.height);
    const state = this.stateFor(content);
    // A couple of tiles at a time, from the foot of the box up, where the stitch goes, so as never to keep a tap waiting long.
    let painted = 0;
    for (let ty = ty1; ty >= ty0; ty--) {
      for (let tx = tx0; tx <= tx1; tx++) {
        const key = `${tx}|${ty}`;
        let tile = this.tiles.get(key);
        if (!tile) {
          tile = { key, tx, x: 0, y: ty * tileSize, canvas: this.canvas(), painted: -1, used: 0, placed: false };
          this.tiles.set(key, tile);
        }
        tile.x = tx * tileSize - margin;
        tile.used = this.clock;
        if (tile.painted === this.version && !tile.part) continue;
        if (painted === 2) {
          this.warming = window.setTimeout(() => this.warm(id, inBox), 40);
          return;
        }
        this.paint(tile, content, state);
        painted++;
      }
    }
  }

  /** Keep only as many canvases as a phone can spare, beyond those `wanted`: the longest unused go first. */
  private keep(wanted: Set<string>) {
    // The tiles wanted on the layer Safari keeps the pictures of, and the rest off it.
    for (const tile of this.tiles.values()) {
      if (!tile.placed) continue;
      const parent = wanted.has(tile.key) ? this.hot : this.layer;
      if (tile.canvas.parentNode !== parent) parent.appendChild(tile.canvas);
    }
    if (this.tiles.size <= most) return;
    const old = [...this.tiles.values()].filter((tile) => !wanted.has(tile.key)).sort((a, b) => a.used - b.used);
    for (const tile of old.slice(0, this.tiles.size - most)) this.release(tile);
  }

  private stateFor(content: TileContent): PaintState {
    return {
      cell: content.cell,
      left: this.columns.places.start,
      width: this.columns.places.size,
      top: this.rows.places.start,
      height: this.rows.places.size,
      palette: content.palette,
      yarnLabels: content.yarnLabels,
      progress: content.progress,
      hatch: content.hatch,
      onHold: content.onHold,
      holding: content.holding,
      overlay: content.overlay,
      colours: content.colours,
      ratio: this.ratio,
      // Put in the ruler instead: see placeRuler.
      numbers: !this.rulered(content),
    };
  }

  /**
   * The layer, and what floats over it, put `x` and `y` along from the
   * sheet's corner: by the browser itself as the box scrolls, where it can
   * (see slideWithScroll), and here otherwise.
   */
  private shiftLayer(x: number, y: number) {
    this.drawn = { x, y };
    const strip = this.ruler?.parentElement;
    if (this.slider) {
      // Where it is now, under the keyframes: what shows when the box can't be scrolled that way, and its timeline is idle.
      for (const element of [this.layer, this.afloat]) {
        if (!element) continue;
        element.style.translate = x ? `${x}px 0px` : "";
        element.style.transform = y ? `translateY(${y}px)` : "";
      }
      // And the ruler's strip, at the box's edge across and down with the layer: see rulerAt.
      if (strip && this.content) {
        strip.style.translate = `${this.rulerAt(this.scrolledTo().left)}px 0px`;
        strip.style.transform = y ? `translateY(${y}px)` : "";
      }
      this.slideWithScroll();
      return;
    }
    // Pinned to the box's edge by the browser (see .chart-ruler), the ruler goes down with the layer.
    if (this.ruler) this.ruler.style.transform = y ? `translateY(${y}px)` : "";
    const transform = x || y ? `translate(${x}px, ${y}px)` : "";
    this.layer.style.transform = transform;
    if (this.afloat) this.afloat.style.transform = transform;
  }

  /**
   * The layer slid with the box's scroll by the browser, as it draws each
   * frame, rather than here once it has told of the scroll.
   *
   * Until the chart comes to rest, where the layer goes depends on the
   * scroll (see along). Put there from here, it is put a frame after the
   * scroll it was worked out for: a phone scrolls the box itself, frame by
   * frame, and tells the page of it after. Wherever the layer slides, the
   * chart then went on unevenly, a step ahead of where it should be on one
   * frame and behind it on the next, and now and then back a few pixels -
   * the stutter an iPhone showed across the bottom of the chart.
   *
   * So the layer is given keyframes over the box's scroll timelines: where
   * it goes at scrolls up to a box either side of the box, a 16th of a box
   * apart - the slide bends sharply where a block of lines opens - and at
   * either end. The browser puts it between them as it scrolls, in the same
   * frame. They are made again when the lines move, what is held changes,
   * a finger takes the chart or lets it go (see fingerHold), the sheet changes size
   * or the box comes within half a box of the end of the stretch sampled;
   * never only for a scroll. While lines ease they move
   * every frame, and the keyframes are made every frame, for half a box
   * either side: few enough that the browser drops no more frames for it
   * than for the layer held still.
   *
   * Never held still meanwhile, though, put where it goes from here: on an
   * iPhone, scrolling diagonally up a yoke whose columns eased on and off,
   * the layer went back and forth between where the browser put it and where
   * it had been a frame before - by as far as the box scrolls in a frame,
   * through the slide: 51 points one way, 29 back the next.
   */
  private slideWithScroll() {
    const slider = this.slider!;
    for (const element of [this.layer, this.afloat]) {
      if (!element || slider.moved.has(element)) continue;
      const still = [{ translate: "0px 0px" }, { translate: "0px 0px" }];
      const across = element.animate(still, { timeline: slider.across, fill: "both" } as KeyframeAnimationOptions);
      const down = element.animate([{ transform: "none" }, { transform: "none" }], { timeline: slider.down, fill: "both" } as KeyframeAnimationOptions);
      slider.moved.set(element, [across, down]);
      slider.made = {};
    }
    const strip = this.ruler?.parentElement;
    if (strip && slider.ruler?.strip !== strip) {
      const still = [{ translate: "0px 0px" }, { translate: "0px 0px" }];
      const across = strip.animate(still, { timeline: slider.across, fill: "both" } as KeyframeAnimationOptions);
      const down = strip.animate([{ transform: "none" }, { transform: "none" }], { timeline: slider.down, fill: "both" } as KeyframeAnimationOptions);
      slider.ruler = { strip, across, down };
      // Slid by the browser rather than pinned: see .chart-ruler-slid.
      strip.parentElement?.classList.add("chart-ruler-slid");
      slider.made = {};
    }
    const box = this.scroller;
    const ratio = window.devicePixelRatio || 1;
    const snap = (at: number, by: number) => clean(Math.round((at + by) * ratio) / ratio - at);
    const scroll = this.scrolledTo();
    /*
     * Where the tiles' box would be on screen with the box scrolled to
     * nought: at a scroll, that less the scroll (see onPixels). By the
     * scroll as drawn, which is where the tiles' box is: the scroll harness
     * tells of scrolls past an end, as an iPhone bounces, without the box
     * going past it (see e2e/scroll/recorder.js).
     */
    const drawnAt = (name: "scrollLeft" | "scrollTop") => Object.getOwnPropertyDescriptor(Element.prototype, name)!.get!.call(box) as number;
    const rect = this.container.getBoundingClientRect();
    const origin = { left: rect.left + drawnAt("scrollLeft"), top: rect.top + drawnAt("scrollTop") };
    const ids = (places: Places) => {
      let id = placesIds.get(places);
      if (id === undefined) placesIds.set(places, (id = ++placesCount));
      return id;
    };
    /*
     * With a finger on the chart the layer stays where it is on the sheet,
     * whatever the scroll, but as the box nears the end of the scroll the
     * chart has to be caught up with there: see fingerHold and catchUpOf.
     */
    const grabbed = this.grab !== undefined;
    const caught = (axis: Axis, across: boolean, slide: (at: number) => number) => {
      if (!grabbed || !axis.grabbing) return { slide, bends: [] };
      return { slide: (at: number) => axis.grabShift(axis.places, at) - axis.held, bends: this.catchUpBends(across, axis.places, axis.shiftBy(axis.places)) };
    };
    const axes = [
      {
        name: "across" as const,
        axis: this.columns,
        at: scroll.left,
        range: scrollAcross(box),
        size: box.clientWidth,
        // Scrolled from the right, the timeline begins at the right-hand edge.
        progress: (at: number, [lowest, highest]: [number, number]) => (scrollsFromRight(box) ? highest - at : at - lowest) / (highest - lowest),
        ...caught(this.columns, true, (at: number) => this.slideAcross(this.columns.places, at)),
        side: "left" as const,
        frame: (by: number) => ({ translate: `${by}px 0px` }),
        index: 0,
        sheet: `${this.sheet.style.width}|${this.sheet.offsetLeft}|${Math.round(origin.left * ratio)}`,
      },
      {
        name: "down" as const,
        axis: this.rows,
        at: scroll.top,
        range: [0, Math.max(0, box.scrollHeight - box.clientHeight)] as [number, number],
        size: box.clientHeight,
        progress: (at: number, [lowest, highest]: [number, number]) => (at - lowest) / (highest - lowest),
        ...caught(this.rows, false, (at: number) => this.slideDown(this.rows.places, at)),
        side: "top" as const,
        frame: (by: number) => ({ transform: `translateY(${by}px)` }),
        index: 1,
        sheet: `${this.sheet.style.height}|${this.sheet.offsetTop}|${Math.round(origin.top * ratio)}`,
      },
    ];
    for (const { name, axis, at, range, size, progress, slide, bends, side, frame, index, sheet } of axes) {
      const [lowest, highest] = range;
      // What is held under a finger changes with every scroll, to keep the layer where the finger has it: there it is the line held that the keyframes are made for.
      const key = `${ids(axis.places)}|${ids(axis.rest)}|${ids(axis.ref)}|${grabbed ? axis.grabKey : axis.held}|${lowest}|${highest}|${size}|${sheet}`;
      const made = slider.made[name];
      const easing = axis.moving;
      // Half as far while lines ease, made again every frame.
      const reach = easing ? size / 2 : size;
      // Still good: the same lines, held the same, and the box well inside the stretch sampled, or that stretch reaching the end.
      if (made && !made.easing && made.key === key && (at - made.from >= reach / 2 || made.from <= lowest) && (made.to - at >= reach / 2 || made.to >= highest)) continue;
      const from = Math.max(lowest, at - reach);
      const to = Math.min(highest, at + reach);
      let frames: Keyframe[];
      if (highest - lowest <= 1) {
        const by = snap(origin[side] - at, slide(at) + axis.held);
        frames = [{ offset: 0, ...frame(by) }, { offset: 1, ...frame(by) }];
      } else {
        // At the same scrolls each time they are made, whatever the box's own: made afresh as lines ease, the layer then goes between the same points.
        // On whole pixels of the screen, as the scroll is, so that the steps between keyframes are too: see below.
        const step = Math.max(2, Math.round((size / 16) * ratio) / ratio);
        const scrolls = new Set([lowest, highest]);
        for (let s = lowest + Math.ceil((from - lowest) / step) * step; s <= to; s += step) scrolls.add(s);
        // And every half a box for two boxes beyond, should the browser scroll on that far before they are made again.
        const far = step * Math.max(1, Math.round(size / 2 / step));
        for (let k = 1; k <= 4; k++) {
          for (const s of [from - k * far, to + k * far]) if (s > lowest && s < highest) scrolls.add(lowest + Math.round((s - lowest) / step) * step);
        }
        // And where the slide bends, on the scroll's whole pixels too.
        for (const s of bends) if (s > lowest && s < highest) scrolls.add(Math.round(s * ratio) / ratio);
        frames = [...scrolls]
          .map((s) => ({ offset: progress(s, range), by: snap(origin[side] - s, slide(s) + axis.held) }))
          .sort((a, b) => a.offset - b.offset)
          .map(({ offset, by }, k, all) => {
            /*
             * Between keyframes the layer goes a whole pixel of the screen at a
             * time, never a part of one, as onPixels puts it: put a part of a
             * pixel off, the tiles are smeared. Each keyframe is on a whole
             * pixel at its own scroll, and the scrolls sampled are whole pixels
             * apart, so they are a whole number of pixels apart too, and as
             * many steps as that keeps the layer on them.
             */
            const pixels = k + 1 < all.length ? Math.round(Math.abs(all[k + 1].by - by) * ratio) : 0;
            return { offset: Math.min(1, Math.max(0, offset)), ...frame(by), ...(pixels > 0 ? { easing: `steps(${pixels}, jump-end)` } : {}) };
          });
      }
      for (const animations of slider.moved.values()) (animations[index].effect as KeyframeEffect).setKeyframes(frames);
      if (slider.ruler) {
        /*
         * The ruler's strip goes down with the layer; across, it goes as the
         * box scrolls, a pixel for a pixel, to stay at its right-hand edge:
         * from one end of the scroll to the other, all in a line.
         */
        const keyframes =
          name === "down"
            ? frames
            : [lowest, highest]
                .map((at) => ({ offset: highest - lowest > 1 ? progress(at, range) : 0, translate: `${this.rulerAt(at)}px 0px` }))
                .sort((a, b) => a.offset - b.offset);
        (slider.ruler[name].effect as KeyframeEffect).setKeyframes(keyframes);
      }
      slider.made[name] = { key, from, to, easing };
    }
  }

  /**
   * Where a stitch's cell is on what floats over the tiles: where it is on
   * the sheet less how far the layer is put along, which the float is put
   * along too.
   */
  placeAfloat(id: number): { x: number; y: number } | undefined {
    const at = this.place(id);
    return at && { x: at.x - this.drawn.x, y: at.y - this.drawn.y };
  }

  /** How far what floats over the tiles is put along the sheet now. */
  afloatShift(): { x: number; y: number } {
    return this.drawn;
  }

  /** The outline round the stitch to be worked next, on the layer with the tiles: followed, or only marked. None while a stitch is to be put on hold, which its bracket marks. */
  private placeNext(content: TileContent) {
    const next = content.follow ?? content.mark;
    const at = next === undefined || content.holding !== undefined ? undefined : this.placeOnLayer(next);
    this.next.hidden = !at;
    if (!at) return;
    const style = this.next.style;
    style.left = `${at.x + content.margin - 1}px`;
    style.top = `${at.y - 1}px`;
    style.width = `${at.width + 2}px`;
    style.height = `${at.height + 2}px`;
  }

  /**
   * Where across the sheet the ruler's strip goes, slid with the box's
   * scroll by the browser (see slideWithScroll), with the box scrolled
   * `left` along: its right-hand edge at the box's, inside its padding. At
   * the chart's own right-hand edge, the strip is the gutter.
   */
  private rulerAt(left: number): number {
    const box = this.scroller;
    if (this.rulerPad === undefined) this.rulerPad = parseFloat(getComputedStyle(box).paddingRight) || 0;
    return left - this.sheet.offsetLeft + box.clientWidth - this.rulerPad - gutter(this.content!.cell);
  }

  /** Whether the round numbers are put in the ruler, and not painted: not where the gutter has strips of its own, painted with the numbers as before. */
  private rulered(content: TileContent): boolean {
    return !!this.ruler && !content.overlay?.strips?.length;
  }

  /**
   * The round numbers put in the ruler, each beside its row as the rows are
   * drawn now. Painted beside column 1, they were out of sight but for a
   * round's first stitches: scrolled along a round, or up the chart to see
   * what is coming, which round was which could not be seen. The ruler is
   * as wide as the gutter, and at the chart's right-hand edge it is the
   * gutter, each number where it was painted; anywhere else, it is pinned to
   * the box's edge (see .chart-ruler), each number on a tag of the chart's
   * paper. Put again only when the rows or the cell size change, or the
   * chart: as rows ease, every frame, the layer's own shift down carrying
   * it otherwise (see slideWithScroll).
   */
  private placeRuler(content: TileContent) {
    const ruler = this.ruler;
    if (!ruler) return;
    const on = this.rulered(content);
    const { cell, scene } = content;
    const places = this.rows.places;
    const strip = ruler.parentElement;
    const was = this.rulerFor;
    if (was && was.on === on && was.places === places && was.cell === cell && was.scene === scene) return;
    this.rulerFor = { on, places, cell, scene };
    if (strip) {
      strip.hidden = !on;
      if (was?.cell !== cell) {
        strip.style.setProperty("--ruler-width", `${gutter(cell)}px`);
        strip.style.setProperty("--ruler-inset", `${numberInset(cell)}px`);
        strip.style.setProperty("--ruler-size", `${numberSize(cell)}px`);
      }
    }
    const rows = on ? roundNumbers(scene, cell, places.start, places.size) : [];
    const kept = new Set(rows);
    for (const [row, label] of this.rulerLabels) {
      if (kept.has(row)) continue;
      label.remove();
      this.rulerLabels.delete(row);
    }
    for (const row of rows) {
      let label = this.rulerLabels.get(row);
      if (!label) {
        label = document.createElement("span");
        ruler.appendChild(label);
        this.rulerLabels.set(row, label);
      }
      // What the row is called: over a graft, where the chart turns round, its round's number.
      const number = String(rowNumber(scene.layout, row));
      if (label.textContent !== number) label.textContent = number;
      // Moved, not laid out again: the middle of its row.
      label.style.translate = `0px ${places.start[row] + places.size[row] / 2}px`;
    }
  }

  /**
   * The round numbers shown only while the box is at rest: put away the
   * moment it moves, and shown again once it has come to rest (see
   * .chart-ruler[data-still]). Moving, they never moved as the chart did:
   * held at the box's edge, the stitches slid past under them along a
   * round, and flung up the chart at a slant, they went straight up while
   * the chart went up and across - one more thing moving, out of step with
   * the chart, and enough to feel sick at. Nor while the view is new, and
   * the box yet to be sent to the stitch, so that they come in once, where
   * it goes.
   */
  private stillRuler(time: number) {
    const strip = this.ruler?.parentElement;
    if (!strip) return;
    clearTimeout(this.rulerLook);
    const easing = this.columns.moving || this.rows.moving;
    const since = time - Math.max(this.movedAt, this.madeAt);
    const still = !this.touching && !easing && since >= settling;
    if (strip.dataset.still !== String(still)) strip.dataset.still = String(still);
    // Looked at again once the box has had time to come to rest: lines easing look again next frame, and a finger still down as it lifts.
    if (!still && !easing && !this.touching) this.rulerLook = window.setTimeout(() => this.schedule(), settling - since + 16);
  }

  /**
   * Whether the stitch being followed has been left out of sight - scrolled
   * away from, or zoomed away from, to look along the chart - and which way
   * it is: see onAway. Only while the box is at rest, so that a scroll on
   * its way somewhere, or one passing the stitch by, never says so, and the
   * way back is not one more thing moving over the chart: the box moving,
   * it is not away, and once it has come to rest it is again. Nor while the
   * box is being sent to the stitch, which brings it back. In sight again,
   * or the box sent to it, that is said at once.
   */
  private lookForFollow(time: number) {
    const follow = this.content?.follow;
    clearTimeout(this.awayLook);
    if (!this.onAway) {
      this.away = undefined;
      return;
    }
    const sent = this.target !== undefined;
    if (follow === undefined || sent || this.followShowing()) return this.tellAway(undefined);
    const since = time - Math.max(this.movedAt, this.madeAt);
    const moving = this.columns.moving || this.rows.moving || since < settling;
    if (moving) this.tellAway(undefined);
    if (moving || this.touching) {
      // Looked at again once the box has had time to come to rest; a finger still down looks again itself when it lifts.
      if (!this.touching) this.awayLook = window.setTimeout(() => this.schedule(), Math.max(settling - since, 0) + 16);
      return;
    }
    const { scene } = this.content!;
    const column = scene.columnOf[follow];
    const row = scene.rowOf[follow];
    if (!row) return this.tellAway(undefined);
    // From the middle of the box to the middle of the stitch's cell, or where it would open, closed up.
    const view = this.showing();
    const x = this.columns.places.start[column] + this.columns.places.size[column] / 2 - (view.x + view.width / 2);
    const y = this.rows.places.start[row] + this.rows.places.size[row] / 2 - (view.y + view.height / 2);
    const eighth = Math.round(Math.atan2(y, x) / (Math.PI / 4));
    this.tellAway((((eighth * 45) % 360) + 360) % 360);
  }

  private tellAway(towards: number | undefined) {
    if (towards === this.away) return;
    this.away = towards;
    this.onAway?.(towards);
  }

  /** Where a stitch's cell is drawn, from the chart's own top left: nowhere while its column or row is closed up. */
  private placeOnLayer(id: number) {
    const content = this.content;
    if (!content) return undefined;
    const { scene } = content;
    const row = scene.rowOf[id];
    if (!row) return undefined;
    const column = scene.columnOf[id];
    const width = this.columns.places.size[column];
    const height = this.rows.places.size[row];
    if (width <= 0 || height <= 0) return undefined;
    return { x: this.columns.places.start[column], y: this.rows.places.start[row], width, height };
  }

  /**
   * For the scroll harness: how many of the tiles taken to show the chart as
   * it is now do not - each painted afresh on a spare canvas and the two
   * compared. None should: a tile left as it was is one no line before it
   * moved for.
   *
   * What a stale tile shows is the chart as it was: whole cells in another
   * colour, or another cell where one should be. So a tile is wrong where a
   * square two pixels a side differs throughout - never where only the
   * edges of its letters do, as they may between a canvas drawn on the
   * screen and one drawn aside: on a Mac the round numbers are drawn a
   * shade bolder on the one than the other, the chart the same.
   */
  audit(): { tiles: number; wrong: number; which: string[] } {
    const content = this.content;
    if (!content) return { tiles: 0, wrong: 0, which: [] };
    const state = this.stateFor(content);
    const spare = document.createElement("canvas");
    const side = Math.max(4, Math.round(this.ratio * 2));
    let tiles = 0;
    let wrong = 0;
    const which: string[] = [];
    for (const tile of this.tiles.values()) {
      if (tile.painted !== this.version || tile.part) continue;
      tiles++;
      const { width, height } = tile.canvas;
      spare.width = width;
      spare.height = height;
      const ctx = spare.getContext("2d", { alpha: false });
      const own = tile.canvas.getContext("2d", { alpha: false });
      if (!ctx || !own) continue;
      ctx.setTransform(this.ratio, 0, 0, this.ratio, -tile.x * this.ratio, -tile.y * this.ratio);
      paintRegion(ctx, { x: tile.x, y: tile.y, width: tileSize, height: tileSize }, content.scene, state);
      const a = own.getImageData(0, 0, width, height).data;
      const b = ctx.getImageData(0, 0, width, height).data;
      const differs = (x: number, y: number) => {
        const k = (y * width + x) * 4;
        return Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) + Math.abs(a[k + 2] - b[k + 2]) > 24;
      };
      const throughout = (x: number, y: number) => {
        for (let dy = 0; dy < side; dy++) for (let dx = 0; dx < side; dx++) if (!differs(x + dx, y + dy)) return false;
        return true;
      };
      search: for (let y = 0; y + side <= height; y += side) {
        for (let x = 0; x + side <= width; x += side) {
          if (differs(x, y) && throughout(x, y)) {
            wrong++;
            which.push(tile.key);
            break search;
          }
        }
      }
    }
    spare.width = spare.height = 0;
    return { tiles, wrong, which };
  }

  /** A stitch's cell on the sheet, as drawn now: nowhere while its column or row is closed up. For the scroll harness. */
  cellOnSheet(id: number): { x: number; y: number; width: number; height: number } | undefined {
    const at = this.placeOnLayer(id);
    return at && { ...at, x: at.x + this.columns.shift, y: at.y + this.rows.shift };
  }

  /** Where a stitch's cell is on the sheet, as the chart is drawn now. */
  place(id: number): { x: number; y: number } | undefined {
    const content = this.content;
    if (!content) return undefined;
    const { scene } = content;
    const row = scene.rowOf[id];
    if (!row) return undefined;
    return { x: this.columns.at(scene.columnOf[id]), y: this.rows.at(row) };
  }

  /**
   * Hold this stitch still when lines move, until the box comes to rest: the
   * chart is about to scroll to it. Counted as moving from now, so the hold
   * lasts until the scroll has had time to begin.
   */
  /**
   * The box about to glide to the stitch `id`, to bring it `inBox`: where to
   * send it. Each way, across and down, the stitch is held still as the
   * lines move while it is in the box that way, and the box goes to where
   * it is drawn now; while it is out of the box that way it is not held -
   * the lines open and close about the scroll's own pivot, as for a scroll
   * by hand - and the box goes to where it will be, worked out ahead (see
   * destination). Held still out of sight as well, the stitch kept its place
   * however much opened between it and the box, and everything in the box
   * was pushed by as much instead: going on to the next round from part way
   * along one, 448 pixels in a frame. As the lines change on the way, or the
   * stitch comes into the box, the box is sent on (see onAim).
   */
  aimTo(id: number, inBox: { x: number; y: number }): { left: number; top: number } | undefined {
    this.putRight = undefined;
    this.target = id;
    this.stillFor = undefined;
    this.movedAt = performance.now();
    this.schedule();
    const to = this.whereFor(id, inBox);
    this.aimed = to && { id, inBox, ...to, showing: this.showingKey(id) };
    return to;
  }

  /** Which ways a stitch is in the box: across, down, both or neither. */
  private showingKey(id: number): string {
    return `${this.showingAcross(id) ? "x" : ""}${this.showingDown(id) ? "y" : ""}`;
  }

  /** Where the box goes for the stitch `id` to come to rest `inBox`: see aimTo. */
  private whereFor(id: number, inBox: { x: number; y: number }): { left: number; top: number } | undefined {
    const held = { across: this.showingAcross(id), down: this.showingDown(id) };
    if (!held.across || !held.down) {
      const ahead = this.destination(id, inBox, held);
      if (ahead) return ahead;
    }
    const at = this.place(id);
    // From the same edge as the sheet's offset in the box, whichever it is scrolled from: see scroll-corner.
    return at && { left: this.sheet.offsetLeft + at.x - inBox.x, top: at.y - inBox.y };
  }

  /**
   * The box sent on, if where it is going has changed: the lines the box
   * needs there settled differently than worked out, the stitch come on
   * screen and held still from now on, or the sheet grown under it.
   */
  private reAim(changed: boolean) {
    const aimed = this.aimed;
    if (!aimed || this.target !== aimed.id || !this.onAim) return;
    const showing = this.showingKey(aimed.id);
    if (!changed && showing === aimed.showing) return;
    const to = this.whereFor(aimed.id, aimed.inBox);
    if (!to) return;
    this.aimed = { ...aimed, ...to, showing };
    if (Math.abs(to.left - aimed.left) >= 0.5 || Math.abs(to.top - aimed.top) >= 0.5) this.onAim(to);
  }

  hold(id: number | undefined) {
    // Let go of, the stitch being worked as the knitting closed stays held until rest: see show.
    if (id === undefined && this.stillFor !== undefined && this.target === this.stillFor) return;
    this.putRight = undefined;
    this.target = id;
    this.stillFor = undefined;
    this.aimed = undefined;
    this.movedAt = performance.now();
    this.schedule();
  }

  /**
   * The box scrolled by the page itself, this frame (see glide): the layer
   * is put to match at once, rather than a frame later when the browser
   * tells of the scroll, and the box counts as moving.
   */
  scrolled(): { left: number; top: number } {
    this.putRight = undefined;
    this.movedAt = performance.now();
    if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
    this.update();
    return this.absorb();
  }

  /**
   * What is held, each way, taken into the box's scroll, the page having set
   * it this frame anyway (see scrolled): the box put along the sheet where,
   * holding nothing, it shows just what it shows now (see absorb in
   * scroll-model), so that nothing on screen moves for it. Then where the box
   * shows the chart depends again on its scroll and the lines alone, whatever
   * held a stitch still or grew the sheet on the way. Not while the lines are
   * easing that way, which carry what is held with them. Says how far the
   * scroll was moved, for whatever sets it to go on from there.
   */
  private absorb(): { left: number; top: number } {
    const moved = { left: 0, top: 0 };
    const ways = [
      { axis: this.columns, course: () => this.courseAcross(this.columns.places), side: "left" as const, edge: () => this.sheet.offsetLeft, at: () => this.scrolledTo().left },
      { axis: this.rows, course: () => this.courseDown(this.rows.places), side: "top" as const, edge: () => this.sheet.offsetTop, at: () => this.scrolledTo().top },
    ];
    for (const { axis, course: courseOf, side, edge, at } of ways) {
      if (axis.moving || Math.abs(axis.held) < 0.5 || Math.abs(axis.targetHeld - axis.held) > 0.01) continue;
      const course = courseOf();
      if (!course) continue;
      const box = Math.min(course.room - course.near, Math.max(-course.near, at() - edge()));
      const shown = boxAt(course, box) - axis.held;
      const to = absorb(course, box, axis.held);
      if (Math.abs(to.box - box) < 0.5) continue;
      if (side === "left") this.scroller.scrollLeft += to.box - box;
      else this.scroller.scrollTop += to.box - box;
      // Whole pixels, as the browser has the scroll: what is left over stays held.
      const now = Math.min(course.room - course.near, Math.max(-course.near, at() - edge()));
      axis.absorbed(boxAt(course, now) - shown);
      moved[side] = now - box;
    }
    if (moved.left || moved.top) {
      this.absorbedTotal = { x: this.absorbedTotal.x + moved.left, y: this.absorbedTotal.y + moved.top };
      if (this.aimed) this.aimed = { ...this.aimed, left: this.aimed.left + moved.left, top: this.aimed.top + moved.top };
      const [x, y] = this.onPixels(this.columns.shift, this.rows.shift);
      this.shiftLayer(x, y);
    }
    return moved;
  }

  /**
   * Where the stitch the box is going to will come to rest worked out again,
   * and the box sent on there if that has changed (see onAim): what was held
   * taken into the scroll (see absorb), the box went on by as much, nothing
   * on screen moving - to where the stitch would have come to rest had what
   * was held stayed so. Held at the chart's edge, that was past it, and
   * going on to the next round zoomed out, from far along the one before,
   * the box stopped up to 530 pixels short of the edge, the stitch out of
   * sight past it.
   */
  aimAgain() {
    this.reAim(true);
  }

  /** The stitch at a point on screen, if any. */
  stitchAt(clientX: number, clientY: number): number | undefined {
    const content = this.content;
    if (!content) return undefined;
    const { scene } = content;
    const box = this.layer.getBoundingClientRect();
    const x = clientX - box.left - content.margin;
    const y = clientY - box.top;
    const row = this.rowAt(y);
    if (row === undefined) return undefined;
    const { start, column, id } = scene.index;
    const { start: left, size: width } = this.columns.places;
    // Along a row the columns run leftwards: find the first stitch whose right edge is left of the point.
    let low = start[row];
    let high = start[row + 1];
    while (low < high) {
      const k = (low + high) >> 1;
      if (left[column[k]] + width[column[k]] <= x) high = k;
      else low = k + 1;
    }
    const k = low - 1;
    if (k < start[row] || width[column[k]] <= 0 || x < left[column[k]]) return undefined;
    return id[k];
  }

  /** The row drawn across a point `y` down the chart, if any. */
  private rowAt(y: number): number | undefined {
    const rows = this.content!.scene.layout.rows;
    const { start, size } = this.rows.places;
    // Rows rise as their number does, so their tops fall: the lowest row whose top is above the point.
    let low = 1;
    let high = rows + 1;
    while (low < high) {
      const row = (low + high) >> 1;
      if (start[row] <= y) high = row;
      else low = row + 1;
    }
    return low <= rows && size[low] > 0 && y < start[low] + size[low] ? low : undefined;
  }

  /**
   * The box sent straight to a stitch, to put it `inBox` - from the box's
   * top left - in one frame: the knitting begun on a chart, or gone on to
   * one laid out afresh, a sleeve put on hold. As for a zoom (see
   * zoomedTo), the lines the box needs there are laid out at once, nothing
   * held still, and the sheet takes the chart's size, before the box is
   * scrolled to where the stitch now is, which this says. Sent there with
   * the lines it needed where it was, the lines it needs once there opened
   * about the stitch held still as the sheet grew round it, and could carry
   * the box a chart's width past the chart's edge, blank, until rest.
   */
  jumpTo(id: number, inBox: { x: number; y: number }): { x: number; y: number } | undefined {
    this.putRight = undefined;
    const content = this.content;
    if (!content) return undefined;
    const { cell, scene } = content;
    const row = scene.rowOf[id];
    if (!content.collapse || !row || !this.columnMap || !this.rowMap) return this.place(id);
    const column = scene.columnOf[id];
    this.target = id;
    this.stillFor = undefined;
    this.aimed = undefined;
    this.point = undefined;
    this.movedAt = performance.now();
    const place = () => ({ x: this.columns.places.start[column], y: this.rows.places.start[row] });
    this.columns.reset(columnPlaces(this.columnMap, cell, scene.breaks));
    this.rows.reset(rowPlaces(this.rowMap, cell));
    /*
     * Only as far as the box can be scrolled, as for slideAcross: with the
     * stitch near an end of the chart, the box stops short of putting it
     * `inBox`, and the lines are those it shows there.
     */
    const style = getComputedStyle(this.scroller);
    const left = (parseFloat(style.paddingLeft) || 0) + content.margin;
    const right = (parseFloat(style.paddingRight) || 0) - this.scroller.clientWidth;
    const below = (parseFloat(style.paddingBottom) || 0) - this.scroller.clientHeight;
    const clamp = (at: number, low: number, high: number) => Math.max(low, Math.min(at, high));
    this.settle(true, () => {
      const at = place();
      const { width, height } = this.size();
      return { x: clamp(at.x - inBox.x, -left, width + right), y: clamp(at.y - inBox.y, 0, height + below) };
    });
    const size = this.size();
    this.sheet.style.width = `${size.width}px`;
    this.sheet.style.height = `${size.height}px`;
    for (const axis of [this.columns, this.rows]) axis.shift = axis.targetShift = 0;
    this.shiftLayer(0, 0);
    this.version++;
    this.onMove?.();
    this.schedule();
    return place();
  }

  /**
   * After a zoom, where on the sheet the point zoomed about has got to: a
   * point `x` across and `y` down the sheet before it, which is to be put back
   * at `screenX`, `screenY` on screen. Its place is worked out from the column
   * and row it was in, not scaled, with the lines showing that the box needs
   * once scrolled there, laid out at once; that column and row are then held
   * still while any others the box turns out to need come and go.
   */
  zoomedTo(x: number, y: number, screenX: number, screenY: number): { x: number; y: number } | undefined {
    const content = this.content;
    const before = this.before;
    if (!content || !before || !content.collapse) return undefined;
    const { cell, scene } = content;
    const ratio = cell / before.cell;
    const column = lineAt(before.columns, scene.layout.columns, x - before.x, cell, ratio);
    const row = lineAt(before.rows, scene.layout.rows, y - before.y, cell, ratio);
    this.point = { column: column.line, row: row.line };
    this.movedAt = performance.now();
    const place = () => ({
      x: this.columns.places.start[column.line] + column.offset,
      y: this.rows.places.start[row.line] + row.offset,
    });
    // Where in the box the point will be, and so what of the chart the box will show.
    const box = this.scroller.getBoundingClientRect();
    const inBox = { x: screenX - box.left - this.scroller.clientLeft, y: screenY - box.top - this.scroller.clientTop };
    this.columns.reset(columnPlaces(this.columnMap!, cell, scene.breaks));
    this.rows.reset(rowPlaces(this.rowMap!, cell));
    this.settle(true, () => {
      const at = place();
      return { x: at.x - inBox.x, y: at.y - inBox.y };
    });
    // The sheet takes the chart's new size now, before the box is scrolled to the point: the layer then at its edge.
    const size = this.size();
    this.sheet.style.width = `${size.width}px`;
    this.sheet.style.height = `${size.height}px`;
    // Where the scroll puts it once there, the lines being those the sheet has the size of.
    for (const axis of [this.columns, this.rows]) axis.shift = axis.targetShift = 0;
    this.shiftLayer(0, 0);
    this.version++;
    this.onMove?.();
    // Painted once the box has its new scroll.
    this.schedule();
    return place();
  }

  private canvas(): HTMLCanvasElement {
    const reused = this.spare.pop();
    if (reused) return reused;
    const canvas = document.createElement("canvas");
    canvas.style.width = `${tileSize}px`;
    canvas.style.height = `${tileSize}px`;
    // Put on the layer once painted: see paint.
    return canvas;
  }

  /**
   * Paint a tile, or only `part` of it. A tile is put in its place only once
   * first painted, and then whole: until then its canvas shows whatever it
   * last showed - another tile's square, the chart a while ago, or black -
   * and Safari keeps the pictures of the tiles near the box ready (see
   * `.chart-tiles-keep`), which a fling carries into view before the page
   * paints them. Flung up the yoke in the iOS Simulator, a strip of rows from
   * the foot of the box flashed at its top, there and past the chart's edge.
   */
  private paint(tile: Tile, content: TileContent, state: PaintState, part?: Rect) {
    const began = performance.now();
    if (!tile.placed) part = undefined;
    const side = Math.round(tileSize * this.ratio);
    if (tile.canvas.width !== side) {
      tile.canvas.width = side;
      tile.canvas.height = side;
    }
    const ctx = tile.canvas.getContext("2d", { alpha: false });
    if (!ctx) return;
    ctx.setTransform(this.ratio, 0, 0, this.ratio, -tile.x * this.ratio, -tile.y * this.ratio);
    const region = part
      ? { x: part.x0, y: part.y0, width: part.x1 - part.x0, height: part.y1 - part.y0 }
      : { x: tile.x, y: tile.y, width: tileSize, height: tileSize };
    if (region.width <= 0 || region.height <= 0) return;
    paintRegion(ctx, region, content.scene, state);
    tile.painted = this.version;
    tile.again = false;
    tile.part = part;
    if (!tile.placed) {
      tile.canvas.style.left = `${tile.tx * tileSize}px`;
      tile.canvas.style.top = `${tile.y}px`;
      this.hot.appendChild(tile.canvas);
      tile.placed = true;
    }
    this.paints++;
    this.paintTime += performance.now() - began;
  }

  private release(tile: Tile) {
    this.tiles.delete(tile.key);
    // Off the page, where it is no layer at all, until it is wanted again.
    tile.canvas.remove();
    this.spare.push(tile.canvas);
  }

  /**
   * How much of the strip a tile wide just past the box, on the side it is
   * going, is painted: what the next moment's scrolling shows. Across, if it
   * is going across, else down; nothing, at rest.
   */
  private paintedAhead(): number | undefined {
    const { heading } = this;
    const axis = heading.x ? "x" : heading.y ? "y" : undefined;
    if (!axis) return undefined;
    const view = this.showing();
    const strip: Rect =
      axis === "x"
        ? heading.x < 0
          ? { x0: view.x - tileSize, y0: view.y, x1: view.x, y1: view.y + view.height }
          : { x0: view.x + view.width, y0: view.y, x1: view.x + view.width + tileSize, y1: view.y + view.height }
        : heading.y < 0
          ? { x0: view.x, y0: view.y - tileSize, x1: view.x + view.width, y1: view.y }
          : { x0: view.x, y0: view.y + view.height, x1: view.x + view.width, y1: view.y + view.height + tileSize };
    const area = (r: Rect) => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0);
    let got = 0;
    for (const tile of this.tiles.values()) {
      if (tile.painted !== this.version) continue;
      const whole = { x0: tile.x, y0: tile.y, x1: tile.x + tileSize, y1: tile.y + tileSize };
      const done = tile.part ?? whole;
      got += area({ x0: Math.max(strip.x0, whole.x0, done.x0), y0: Math.max(strip.y0, whole.y0, done.y0), x1: Math.min(strip.x1, whole.x1, done.x1), y1: Math.min(strip.y1, whole.y1, done.y1) });
    }
    return area(strip) > 0 ? got / area(strip) : undefined;
  }

  /** Let go of every canvas: a canvas's memory is only given back once it has no size. */
  destroy() {
    this.hud?.remove();
    const views = registry();
    if (views?.includes(this)) views.splice(views.indexOf(this), 1);
    cancelAnimationFrame(this.frame);
    clearTimeout(this.awayLook);
    clearTimeout(this.rulerLook);
    clearTimeout(this.warming);
    // Whatever shows the way back is told there is none, rather than left showing it for a view that is gone.
    this.tellAway(undefined);
    this.scroller.removeEventListener("scroll", this.onScrolled);
    this.scroller.removeEventListener("scrollend", this.onScrollEnd);
    this.scroller.removeEventListener("wheel", this.onWheel);
    this.scroller.removeEventListener("touchstart", this.onTouch);
    this.scroller.removeEventListener("touchmove", this.onFinger);
    this.scroller.removeEventListener("touchend", this.onTouch);
    this.scroller.removeEventListener("touchcancel", this.onTouch);
    for (const event of ["touchstart", "wheel", "pointerdown", "keydown"]) this.scroller.removeEventListener(event, this.onOwnInput);
    this.watch?.disconnect();
    for (const canvas of [...this.spare, ...[...this.tiles.values()].map((tile) => tile.canvas)]) {
      canvas.width = 0;
      canvas.height = 0;
      canvas.remove();
    }
    this.layer.remove();
    // The ruler is the page's, and may be given to the next view: its numbers are this one's.
    for (const label of this.rulerLabels.values()) label.remove();
    this.rulerLabels.clear();
    if (this.slider?.ruler) {
      this.slider.ruler.across.cancel();
      this.slider.ruler.down.cancel();
      this.slider.ruler.strip.parentElement?.classList.remove("chart-ruler-slid");
    }
    this.tiles.clear();
    this.spare = [];
  }
}

/**
 * A few lines over the chart, from `hud` in the address, for a phone's screen
 * recording to show what the page itself does as it scrolls - which the
 * recording otherwise doesn't: the frames the page gets a second and the
 * longest gap between them, the tiles it paints and how long they take, how
 * fast it takes the box to be going and how far past it it paints, and how
 * much of the next tile's width past the box is painted already.
 */
class Hud {
  private readonly element = document.createElement("div");
  private frames: { time: number; paints: number; paintTime: number }[] = [];
  private shown = 0;

  constructor() {
    const style = this.element.style;
    style.cssText =
      "position:fixed;left:4px;top:calc(env(safe-area-inset-top,0px) + 4px);z-index:2147483647;pointer-events:none;" +
      "font:11px/1.3 ui-monospace,Menlo,monospace;color:#fff;background:rgba(0,0,0,.72);padding:3px 5px;border-radius:4px;white-space:pre";
    document.body.appendChild(this.element);
  }

  frame(time: number, paints: number, paintTime: number, heading: { x: number; y: number; speed: { x: number; y: number } }, past: Rect, ahead: number | undefined) {
    this.frames.push({ time, paints, paintTime });
    while (this.frames.length > 1 && time - this.frames[0].time > 1000) this.frames.shift();
    // A few times a second: what it shows is read off a recording, frame by frame.
    if (time - this.shown < 50) return;
    this.shown = time;
    const first = this.frames[0];
    const span = Math.max(1, time - first.time);
    let gap = 0;
    for (let k = 1; k < this.frames.length; k++) gap = Math.max(gap, this.frames[k].time - this.frames[k - 1].time);
    const round = (n: number) => Math.round(n);
    this.element.textContent = [
      `page ${round(((this.frames.length - 1) * 1000) / span)} fps  gap ${round(gap)} ms`,
      `paint ${paints - first.paints} tiles ${round(paintTime - first.paintTime)} ms /s`,
      `speed ${heading.speed.x.toFixed(1)},${heading.speed.y.toFixed(1)} px/ms  past ${round(past.x0)}|${round(past.x1)} ${round(past.y0)}|${round(past.y1)}`,
      `ahead painted ${ahead === undefined ? "-" : `${round(ahead * 100)}%`}`,
    ].join("\n");
  }

  remove() {
    this.element.remove();
  }
}
