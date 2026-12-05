import React, { useEffect, useLayoutEffect, useReducer, useRef } from "react";
import { Stitch } from "../../knitting/pattern/Stitch";
import { ChartLayout } from "../../knitting/reading/layout";
import { progressBefore } from "../../knitting/reading/jump";
import Button from "../components/ui/Button";
import { KeyEntry } from "../../knitting/reading/stitch-key";
import { HatchSwatch, HoldSwatch, OnHoldSwatch, Swatch, hatchSaying } from "./ChartHelp";

/** How wide the bubble is, so it can be kept on the chart. */
const bubbleWidth = 236;
/** Wider when it also explains the stitch. */
const explainingWidth = 272;
/** Room enough over a stitch for the bubble, in the part of the chart on screen: plain, explaining its stitch, and saying what its hatching or hold is. Its first guess: see below. */
const roomAbove = { plain: 230, explaining: 300, saying: 390 };
/** Between the bubble and its stitch, and the least of it to show where there is no room for it all. */
const gap = 8;
const least = 120;

/**
 * The bubble over a stitch tapped on the chart, offering to carry on from it.
 *
 * Tapping picks the stitch you want to work next: one ahead of you marks
 * everything before it knitted, and one behind you takes you back to it. It
 * asks rather than jumping at once, because a chart is also something you
 * scroll with your thumb, and it can be undone either way.
 */
const StitchPicker: React.FC<{
  id: number;
  stitches: Stitch[];
  rounds: number[][];
  layout: ChartLayout;
  cell: number;
  progress: number;
  /** Absent when you are not knitting: then it only says what the stitch is. */
  onJump?: (progress: number) => void;
  onClose: () => void;
  /** What the stitch is and how to work it, and the yarn it is worked in. */
  entry?: KeyEntry;
  yarn?: { name: string; hex: string };
  /** What each round is, beside its name: "dividing round", "Border, row 3". */
  labels?: string[];
  /** What each round is called in the knitting: "Body, round 23". */
  names?: string[];
  /** Whether the stitch is hatched: worked with the other side towards you. */
  otherFace?: boolean;
  /**
   * Where the stitch is on hold, the piece it is set aside for - "Left
   * sleeve" - and whether it is one of the stitches waiting on waste yarn,
   * rather than one still to be knitted.
   */
  onHold?: { piece: string; waiting: boolean };
  /** Anything more to say about the stitch, below what it is. */
  note?: React.ReactNode;
  /**
   * Where a stitch is over the chart, as the tiles have the columns and rows
   * now: on what floats over the tiles, which moves with them as they slide.
   */
  place: (id: number) => { x: number; y: number } | undefined;
  /** And how wide the chart's sheet is then, and how far along it what floats over the tiles is put. */
  chartWidth: number;
  along: number;
  /** The part of the chart on screen, as the stitch is picked, in what the stitch is placed on: as far down as can be seen of it. */
  box?: () => { left: number; right: number; top: number; bottom: number } | undefined;
}> = ({ id, stitches, rounds, layout, cell, progress, onJump, onClose, entry, yarn, labels, names, otherFace, onHold, note, place, chartWidth, along, box }) => {
  /*
   * A stitch picked near the edge of the screen has its bubble moved in, to
   * be whole on screen: by so much, found once as it is picked and kept, so
   * that it stays beside its stitch as the chart slides under a finger.
   */
  const moved = useRef<{ id: number; across: number; below: boolean; measured?: boolean; tallest?: number }>();
  /*
   * Which side it goes, first guessed from what it says (see roomAbove), is
   * then found from how tall it turns out, before it is seen: one saying
   * what a hatched stitch is runs to ten lines on a phone, and above a
   * stitch with room for its guess, its head - where the stitch is, the
   * round and stitch to be knitted up to - was cut off by the top of the
   * chart. It goes where there is room for it all; where there is none
   * either side, where there is most, scrolling within itself from its head.
   */
  const bubbleRef = useRef<HTMLDivElement>(null);
  const [, measured] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useLayoutEffect(() => {
    const kept = moved.current;
    const bubble = bubbleRef.current;
    const seen = box?.();
    const spot = place(id);
    if (!kept || kept.id !== id || kept.measured || !bubble || !seen || !spot) return;
    kept.measured = true;
    /*
     * The way to carry on from the stitch has the focus, for a key or a
     * screen reader, but without scrolling to it: a focus scrolls the chart
     * to show what has it, and the bubble's button, where it first went past
     * the foot of the box, took the chart up 174 pixels and the bubble's
     * head off the top. The bubble scrolls to it itself, where it must.
     */
    bubble.querySelector<HTMLButtonElement>(".btn-primary")?.focus({ preventScroll: true });
    const height = bubble.offsetHeight;
    const above = spot.y - gap - seen.top;
    const beneath = seen.bottom - (spot.y + cell + gap);
    const below = height <= above ? false : height <= beneath ? true : beneath > above;
    const tallest = height <= Math.max(above, beneath) ? undefined : Math.max(below ? beneath : above, least);
    if (below !== kept.below || tallest !== kept.tallest) {
      kept.below = below;
      kept.tallest = tallest;
      measured();
    }
  });

  const at = layout.cells.get(id);
  if (!at) return null;
  const target = progressBefore(stitches, rounds, at.round, at.index);
  const placed = place(id);
  if (!placed) return null;
  const { x, y } = placed;
  const where = `${names?.[at.round - 1] ?? `Round ${at.round}`}, stitch ${at.index}`;
  const width = chartWidth;
  const explains = entry !== undefined && entry.id !== "k1";
  const needles = stitches[id]?.needles;
  const joinsAfter = stitches[id + 1]?.type === "join";
  const bubble = explains || otherFace || onHold ? explainingWidth : bubbleWidth;
  const middle = x + cell / 2 - bubble / 2;
  if (moved.current?.id !== id) {
    const seen = box?.();
    const inBox = seen ? Math.min(Math.max(middle, seen.left + 4), Math.max(seen.right - bubble - 4, seen.left + 4)) : middle;
    const room = otherFace || onHold ? roomAbove.saying : explains ? roomAbove.explaining : roomAbove.plain;
    moved.current = { id, across: inBox - middle, below: !!seen && y - seen.top < room };
  }
  // Kept on the sheet, which is `along` before what the stitch is placed on.
  const left = Math.min(
    Math.max(middle + moved.current.across, 4 - along),
    Math.max(width - bubble - 4, 4) - along,
  );
  // Above the stitch, unless that would run off the top of the chart, or of what is on screen of it.
  const below = moved.current.measured ? moved.current.below : y < 96 || moved.current.below;
  const tallest = moved.current.tallest;
  const here = target === progress;

  return (
    <>
      <div
        className="chart-picked"
        style={{ left: x - 2, top: y - 2, width: cell + 4, height: cell + 4 }}
        aria-hidden="true"
      />
      <div
        ref={bubbleRef}
        className={`stitch-picker${below ? " stitch-picker-below" : ""}${tallest !== undefined ? " stitch-picker-scrolls" : ""}`}
        role="dialog"
        aria-label={where}
        style={{
          left,
          width: bubble,
          // Above, it hangs from the stitch's top: the chart's height changes as its rows close up.
          top: below ? y + cell + gap : y - gap,
          transform: below ? undefined : "translateY(-100%)",
          ...(tallest !== undefined ? { maxHeight: tallest, overflowY: "auto" as const } : {}),
        }}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="stitch-picker-head">
          <span>
            {where}
            {labels?.[at.round - 1] && (
              <span className="stitch-picker-where">{labels[at.round - 1]}</span>
            )}
          </span>
          <button
            type="button"
            className="stitch-picker-close"
            aria-label="Close"
            onClick={onClose}
          >
            ×
          </button>
        </div>
        {entry && (
          <div className="stitch-picker-what">
            {explains && <Swatch entry={entry} />}
            <div>
              <strong>
                {entry.label}
                {entry.abbreviation && <span className="stitch-abbr"> {entry.abbreviation}</span>}
              </strong>
              {yarn && (
                <span className="stitch-picker-yarn">
                  <span className="swatch" style={{ background: yarn.hex }} /> {yarn.name}
                </span>
              )}
              {needles !== undefined && (
                <span className="stitch-picker-needles">On {needles}mm needles</span>
              )}
              {joinsAfter && (
                <span className="stitch-picker-needles">Then join in the round</span>
              )}
              {explains && <p>{entry.how}</p>}
              {explains && entry.note && <p className="stitch-note">{entry.note}</p>}
            </div>
          </div>
        )}
        {otherFace && (
          <div className="stitch-picker-what stitch-picker-face">
            <HatchSwatch />
            <p>
              <strong>Hatched.</strong> {hatchSaying}
            </p>
          </div>
        )}
        {onHold && (
          <div className="stitch-picker-what stitch-picker-face">
            {onHold.waiting ? <HoldSwatch /> : <OnHoldSwatch />}
            <p>
              <strong>On hold</strong>{" "}
              {onHold.waiting
                ? `for the ${onHold.piece.toLowerCase()}: on waste yarn until the ${onHold.piece.toLowerCase()} is begun.`
                : `with the ${onHold.piece.toLowerCase()}: not knitted until the ${onHold.piece.toLowerCase()} is begun.`}
            </p>
          </div>
        )}
        {note}
        {!onJump ? null : here ? (
          <p className="stitch-picker-note">This is the next stitch to work.</p>
        ) : (
          <Button
            variant="primary"
            onClick={() => {
              onJump(target);
              onClose();
            }}
          >
            {target > progress ? "Knit up to here" : "Go back to here"}
          </Button>
        )}
      </div>
    </>
  );
};

export default StitchPicker;
