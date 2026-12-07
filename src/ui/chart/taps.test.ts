import { describe, expect, it } from "vitest";
import { ownClick, slop, Taps } from "./taps";

/** A chart whose stitches are 20 pixels square, numbered across from 0 at its left, its top row from 0; and a clock run by hand. */
const chart = () => {
  const clock = { time: 1000 };
  // Where the chart is drawn now: moved along by `shift`, as a chart moves under a late click.
  const drawn = { shift: 0 };
  const taps = new Taps(
    (x, y) => (y >= 0 && y < 20 && x - drawn.shift >= 0 ? Math.floor((x - drawn.shift) / 20) : undefined),
    () => clock.time,
  );
  return { taps, clock, drawn };
};
const finger = (x: number, y: number, more: Partial<{ pointerId: number; isPrimary: boolean }> = {}) => ({
  pointerId: 1,
  isPrimary: true,
  pointerType: "touch",
  button: 0,
  clientX: x,
  clientY: y,
  ...more,
});

describe("a tap on the chart", () => {
  it("is a pointer that comes down and lifts again, with no click: a stitch tapped on an iPhone after a scroll", () => {
    const { taps } = chart();
    taps.pointerDown(finger(45, 10));
    expect(taps.pointerUp(finger(46, 11))).toEqual({ id: 2 });
  });

  it("picks the stitch the finger came down on, as the chart was then, though it has moved by the time the finger lifts", () => {
    const { taps, drawn } = chart();
    taps.pointerDown(finger(45, 10));
    drawn.shift = 30;
    expect(taps.pointerUp(finger(45, 10))).toEqual({ id: 2 });
  });

  it("is on the chart's paper, picking nothing, where no stitch is under the finger", () => {
    const { taps } = chart();
    taps.pointerDown(finger(45, 50));
    expect(taps.pointerUp(finger(45, 50))).toEqual({ id: undefined });
  });

  it("is no tap where the pointer went too far, or the browser took it for a scroll", () => {
    const { taps } = chart();
    taps.pointerDown(finger(45, 10));
    taps.pointerMove(finger(45 + slop + 1, 10));
    expect(taps.pointerUp(finger(45, 10))).toBeUndefined();
    taps.pointerDown(finger(45, 10));
    taps.pointerCancel(finger(45, 10));
    expect(taps.pointerUp(finger(45, 10))).toBeUndefined();
    // Gone a little way, and back: a tap still.
    taps.pointerDown(finger(45, 10));
    taps.pointerMove(finger(45 + slop - 1, 10));
    expect(taps.pointerUp(finger(45, 10))).toEqual({ id: 2 });
  });

  it("is no tap where a second finger came down, pinching, or a mouse's other button was pressed, or a pen's", () => {
    const { taps } = chart();
    taps.pointerDown(finger(45, 10));
    taps.pointerDown(finger(85, 10, { pointerId: 2, isPrimary: false }));
    expect(taps.pointerUp(finger(45, 10))).toBeUndefined();
    taps.pointerDown({ ...finger(45, 10), pointerType: "mouse", button: 2 });
    expect(taps.pointerUp({ ...finger(45, 10), pointerType: "mouse", button: 2 })).toBeUndefined();
    taps.pointerDown({ ...finger(45, 10), pointerType: "pen", button: 2 });
    expect(taps.pointerUp({ ...finger(45, 10), pointerType: "pen", button: -1 })).toBeUndefined();
    // A pen's own tip, as a finger.
    taps.pointerDown({ ...finger(45, 10), pointerType: "pen" });
    expect(taps.pointerUp({ ...finger(45, 10), pointerType: "pen" })).toEqual({ id: 2 });
  });

  it("is no tap held down until the browser opened its menu for it", () => {
    const { taps } = chart();
    taps.pointerDown(finger(45, 10));
    taps.contextMenu();
    expect(taps.pointerUp(finger(45, 10))).toBeUndefined();
  });

  it("is no tap made by a mouse let go off the chart, never heard to lift, and brought back", () => {
    const { taps, clock } = chart();
    const mouse = { ...finger(45, 10), pointerType: "mouse" };
    taps.pointerDown(mouse);
    taps.pointerLeave(mouse);
    expect(taps.pointerUp({ ...mouse, clientX: 47 })).toBeUndefined();
    // Gone off the chart, it has not clicked: a click no pointer made, a while after, is a tap still.
    clock.time += ownClick;
    taps.pointerLeave(mouse);
    expect(taps.click({ clientX: 65, clientY: 10 })).toEqual({ id: 3 });
  });

  it("has no click after it where a finger made it, and said so once, only for a tap", () => {
    const { taps } = chart();
    taps.pointerDown(finger(45, 10));
    taps.pointerUp(finger(45, 10));
    expect(taps.touchEnd()).toBe(true);
    expect(taps.touchEnd()).toBe(false);
    // A scroll, a touch on the bubble, a mouse's click: the browser's click, if any, is let come.
    taps.pointerDown(finger(45, 10));
    taps.pointerCancel(finger(45, 10));
    expect(taps.touchEnd()).toBe(false);
    taps.pointerDown(finger(45, 10), true);
    taps.pointerUp(finger(45, 10));
    expect(taps.touchEnd()).toBe(false);
    taps.pointerDown({ ...finger(45, 10), pointerType: "mouse" });
    taps.pointerUp({ ...finger(45, 10), pointerType: "mouse" });
    expect(taps.touchEnd()).toBe(false);
    // Nor what a tap said before a finger came down again.
    taps.pointerDown(finger(45, 10));
    taps.pointerUp(finger(45, 10));
    taps.pointerDown(finger(45, 10));
    expect(taps.touchEnd()).toBe(false);
  });

  it("is not made by a pointer on the bubble floating over the chart", () => {
    const { taps } = chart();
    taps.pointerDown(finger(45, 10), true);
    expect(taps.pointerUp(finger(45, 10))).toBeUndefined();
  });

  it("is a mouse's click as well, read as the button came down and lifted, its click after it let go", () => {
    const { taps, clock } = chart();
    const mouse = { ...finger(45, 10), pointerType: "mouse" };
    taps.pointerDown(mouse);
    expect(taps.pointerUp(mouse)).toEqual({ id: 2 });
    expect(taps.click(mouse)).toBeUndefined();
    // Safari's click, if it comes at all, a few hundred milliseconds after the finger lifts: let go too.
    clock.time += 400;
    expect(taps.click(mouse)).toBeUndefined();
  });

  it("is a click no pointer made, a screen reader's, where it is", () => {
    const { taps, clock } = chart();
    expect(taps.click({ clientX: 65, clientY: 10 })).toEqual({ id: 3 });
    taps.pointerDown(finger(45, 10));
    taps.pointerUp(finger(45, 10));
    clock.time += ownClick;
    expect(taps.click({ clientX: 65, clientY: 10 })).toEqual({ id: 3 });
  });
});
