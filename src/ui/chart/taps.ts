/*
 * A tap on the chart, read from the pointer that makes it rather than from
 * the click the browser makes of it afterwards.
 *
 * Safari on an iPhone sends a tap's click only once the finger has lifted
 * and it has watched the page for a moment, and holds it back altogether
 * where it sees something come into view in that time, taking the touch
 * for a hover. A touch on the chart after a scroll sets it changing - the
 * round numbers put away and brought back, the way back to the stitch
 * being worked, the lines held still under the finger let go to ease - so
 * that a tap there could pick nothing; and where a click did come, it was
 * read where the chart had got to by then, which need not be where the
 * finger was. So a tap is a pointer that comes down on the chart and lifts
 * again without going far - one the browser takes for a scroll or a pinch
 * it cancels - and it picks the stitch it came down on, as the chart was
 * when it was touched. The click that follows is let go - a touch's is not
 * sent at all, cancelled as the finger lifts (see touchEnd) - and only a
 * click no pointer made, a screen reader's, is read for a stitch itself.
 */

/** How far a pointer may go between coming down and lifting and still make a tap, in CSS pixels. */
export const slop = 10;
/**
 * How long after a pointer a click is taken to be its own, and let go: in
 * milliseconds. Safari's comes a few hundred after the finger lifts, once
 * it has looked for anything coming into view.
 */
export const ownClick = 1000;

/** What a tap reads of a pointer event. */
export interface PointerLike {
  pointerId: number;
  isPrimary: boolean;
  pointerType: string;
  button: number;
  clientX: number;
  clientY: number;
}

/** A tap on the chart: the stitch it picked, if any - none, on the paper between pieces. */
export interface Tap {
  id: number | undefined;
}

export class Taps {
  /** The pointer down on the chart that may yet be a tap, where it came down and the stitch there. */
  private down?: { pointer: number; x: number; y: number; id: number | undefined };
  /** When a pointer was last down on the chart or lifted from it. */
  private pointedAt = -Infinity;
  /** Whether the touch lifted last made a tap: see touchEnd. */
  private tapped = false;

  /** `stitchAt`, the stitch at a point on screen as the chart is drawn now. */
  constructor(
    private readonly stitchAt: (clientX: number, clientY: number) => number | undefined,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** A pointer down on the chart; `over`, on what floats over it - the bubble a tap opens - which is no tap on the chart. */
  pointerDown(event: PointerLike, over = false) {
    this.pointedAt = this.now();
    this.tapped = false;
    // A second finger makes a pinch of it; a mouse's other buttons, or a pen's, are not for picking.
    if (over || !event.isPrimary || event.button !== 0) {
      this.down = undefined;
      return;
    }
    this.down = { pointer: event.pointerId, x: event.clientX, y: event.clientY, id: this.stitchAt(event.clientX, event.clientY) };
  }

  /** A pointer moved: gone too far, it is no tap. */
  pointerMove(event: PointerLike) {
    const down = this.down;
    if (down && down.pointer === event.pointerId && Math.hypot(event.clientX - down.x, event.clientY - down.y) > slop) this.down = undefined;
  }

  /** A pointer lifted: the tap it made, if it made one. */
  pointerUp(event: PointerLike): Tap | undefined {
    this.pointedAt = this.now();
    const down = this.down;
    this.down = undefined;
    if (!down || down.pointer !== event.pointerId || Math.hypot(event.clientX - down.x, event.clientY - down.y) > slop) return undefined;
    this.tapped = event.pointerType !== "mouse";
    return { id: down.id };
  }

  /** The browser took the pointer, for a scroll or a pinch: no tap. */
  pointerCancel(event: Pick<PointerLike, "pointerId">) {
    this.pointedAt = this.now();
    this.forget(event.pointerId);
  }

  /** A pointer gone off the chart: a mouse, let go off it, is never heard to lift, and makes no tap brought back. */
  pointerLeave(event: Pick<PointerLike, "pointerId">) {
    this.forget(event.pointerId);
  }

  /** The browser's menu, opened by a finger held down - as a click is never sent after one - or a key held with the button: no tap. */
  contextMenu() {
    this.down = undefined;
  }

  /**
   * A touch lifted, after its pointer: whether it made a tap, whose click is
   * then not to come at all. Safari sends it late, to whatever is under the
   * finger by then - which, with the chart eased under it, could be the
   * bubble the tap has opened, and its way to knit on from there.
   */
  touchEnd(): boolean {
    const tapped = this.tapped;
    this.tapped = false;
    return tapped;
  }

  /** A click: a pointer's own, read already as it came down and lifted, is let go; one no pointer made is a tap where it is. */
  click(event: Pick<PointerLike, "clientX" | "clientY">): Tap | undefined {
    if (this.now() - this.pointedAt < ownClick) return undefined;
    return { id: this.stitchAt(event.clientX, event.clientY) };
  }

  private forget(pointer: number) {
    if (this.down?.pointer === pointer) this.down = undefined;
  }
}
