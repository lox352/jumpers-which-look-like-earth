import { useEffect, useMemo, useRef, useState } from "react";
import type { Tension } from "../knitting/pattern/design";
import { PIECES } from "../earth/fabric";
import type { Knitted } from "./knitted";

interface Props {
  knitted?: Knitted;
  yarnOf?: Uint8Array;
  palette: string[];
  names: string[];
  tension: Tension;
}

type Way = "worn" | "knitted";

const TITLES: Record<string, string> = { yoke: "Yoke", body: "Body", "sleeve-right": "Right sleeve", "sleeve-left": "Left sleeve" };
const ROLES = ["ocean", "land", "ice", "desert"];

/** One piece's chart: its stitches by row, in their order round the round. */
interface Piece {
  id: string;
  rows: number;
  /** Fabric stitch indices of each row, in the order they are worked round. */
  byRow: number[][];
  /** The most stitches in a whole round, and the fewest. */
  widest: number;
  narrowest: number;
}

const piecesOf = (k: Knitted): Piece[] =>
  PIECES.map((id, p) => {
    const rows = k.rows[id] ?? 0;
    const byRow: number[][] = Array.from({ length: rows }, () => []);
    for (let i = 0; i < k.stitchCount; i++) if (k.fabric.piece[i] === p) byRow[k.row[i]].push(i);
    for (const row of byRow) row.sort((a, b) => k.place[a] - k.place[b]);
    let widest = 0;
    let narrowest = Infinity;
    k.roundPieces.forEach((piece, r) => {
      if (piece !== id || !k.roundLength[r]) return;
      widest = Math.max(widest, k.roundWidth[r]);
      narrowest = Math.min(narrowest, k.roundWidth[r]);
    });
    return { id, rows, byRow, widest, narrowest };
  }).filter((p) => p.rows > 0);

/**
 * A piece drawn: every round stretched to the same width, so the picture is
 * the jumper's - a yoke round of 200 stitches as wide as one of 400, each of
 * its stitches twice as wide - and each row as tall as a round is, for the
 * tension, next to a stitch. As worn, the neck is at the top and the rounds
 * run left to right; as knitted, turned over, as it comes off the needles:
 * read from the bottom right, right to left, as a chart is.
 */
const draw = (g: CanvasRenderingContext2D, k: Knitted, piece: Piece, yarnOf: Uint8Array, palette: string[], width: number, rowHeight: number, way: Way, grid: boolean) => {
  const height = piece.rows * rowHeight;
  // Where a short row has no stitches, nothing.
  g.clearRect(0, 0, width, height);
  piece.byRow.forEach((row, r) => {
    for (const i of row) {
      const w = width / k.roundWidth[k.fabric.round[i]];
      let x = k.place[i] * width - w / 2;
      let y = r * rowHeight;
      if (way === "knitted") {
        x = width - x - w;
        y = height - y - rowHeight;
      }
      if (grid) {
        g.fillStyle = "rgba(20,20,20,0.3)";
        g.fillRect(x, y, w, rowHeight);
        g.fillStyle = palette[yarnOf[i]];
        g.fillRect(x + 0.5, y + 0.5, w - 1, rowHeight - 1);
      } else {
        g.fillStyle = palette[yarnOf[i]];
        g.fillRect(Math.floor(x), Math.floor(y), Math.ceil(w + 0.5), Math.ceil(rowHeight));
      }
    }
  });
};

/** How tall a round is next to a stitch's width, at this tension. */
const aspectOf = (t: Tension) => t.stitchesPer10cm / t.roundsPer10cm;

function PieceChart({ k, piece, yarnOf, palette, names, width, aspect, way }: { k: Knitted; piece: Piece; yarnOf: Uint8Array; palette: string[]; names: string[]; width: number; aspect: number; way: Way }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [tip, setTip] = useState<{ x: number; y: number; text: string }>();
  // A stitch of the widest round is the unit.
  const cell = width / piece.widest;
  const rowHeight = cell * aspect;
  const height = Math.max(1, piece.rows * rowHeight);
  const grid = cell >= 7;

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const dpr = Math.min(window.devicePixelRatio || 1, Math.max(1, 14000 / Math.max(width, height)));
    el.width = Math.round(width * dpr);
    el.height = Math.round(height * dpr);
    const g = el.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw(g, k, piece, yarnOf, palette, width, rowHeight, way, grid);
  }, [k, piece, yarnOf, palette, width, height, rowHeight, way, grid]);

  // What is under the pointer: the round, the stitch, its yarn and the run it is in.
  const hover = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    let x = e.clientX - box.left;
    let y = e.clientY - box.top;
    if (way === "knitted") {
      x = width - x;
      y = height - y;
    }
    const r = Math.floor(y / rowHeight);
    const row = piece.byRow[r];
    if (!row?.length) return setTip(undefined);
    const at = x / width;
    let best = row[0];
    for (const i of row) if (Math.abs(k.place[i] - at) < Math.abs(k.place[best] - at)) best = i;
    const pos = row.indexOf(best);
    let from = pos;
    let to = pos;
    while (from > 0 && yarnOf[row[from - 1]] === yarnOf[best]) from--;
    while (to < row.length - 1 && yarnOf[row[to + 1]] === yarnOf[best]) to++;
    const round = k.fabric.round[best];
    const short = k.roundLength[round] < k.roundWidth[round];
    const yarn = yarnOf[best];
    setTip({
      x: e.clientX - box.left,
      y: e.clientY - box.top,
      text: `${short ? "Short row" : "Round"} ${r + 1}, stitch ${pos + 1} of ${row.length}: ${names[yarn]} (${ROLES[yarn]}), ${to - from + 1} in a row`,
    });
  };

  const download = () => {
    const unit = Math.max(8, Math.min(14, Math.floor(14000 / piece.widest)));
    const off = document.createElement("canvas");
    off.width = piece.widest * unit;
    off.height = Math.round(piece.rows * unit * aspect);
    draw(off.getContext("2d")!, k, piece, yarnOf, palette, off.width, unit * aspect, way, true);
    off.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${k.choice.construction}-${k.choice.size}-${piece.id}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
  };

  return (
    <figure className="piece">
      <figcaption>
        <h3>{TITLES[piece.id]}</h3>
        <span>
          {piece.rows} rounds, {piece.widest === piece.narrowest ? `${piece.widest} stitches` : `${piece.narrowest} to ${piece.widest} stitches`}
        </span>
        <button type="button" className="quiet" onClick={download}>
          Download
        </button>
      </figcaption>
      <div className="canvas-wrap" style={{ width, height }}>
        <canvas ref={canvas} style={{ width, height }} onPointerMove={hover} onPointerLeave={() => setTip(undefined)} />
        {tip && (
          <div className="tip" style={{ left: tip.x, top: tip.y }}>
            {tip.text}
          </div>
        )}
      </div>
    </figure>
  );
}

export function Chart({ knitted, yarnOf, palette, names, tension }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(800);
  const [zoom, setZoom] = useState(1);
  const [way, setWay] = useState<Way>("worn");
  const pieces = useMemo(() => (knitted ? piecesOf(knitted) : []), [knitted]);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setRoom(el.clientWidth - 48));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  if (!knitted || !yarnOf || yarnOf.length !== knitted.stitchCount) return <div className="charts" ref={host} />;
  const aspect = aspectOf(tension);
  const widest = Math.max(...pieces.map((p) => p.widest));

  return (
    <div className="charts" ref={host}>
      <div className="chart-bar">
        <div className="seg" role="group" aria-label="Which way up">
          <button type="button" aria-pressed={way === "worn"} onClick={() => setWay("worn")}>
            As worn
          </button>
          <button type="button" aria-pressed={way === "knitted"} onClick={() => setWay("knitted")}>
            As knitted
          </button>
        </div>
        <div className="seg" role="group" aria-label="Zoom">
          {[1, 2, 4, 8].map((z) => (
            <button key={z} type="button" aria-pressed={zoom === z} onClick={() => setZoom(z)}>
              {z}×
            </button>
          ))}
        </div>
        <p>
          {way === "worn"
            ? "The neck at the top, as the jumper is worn. Each round runs left to right from its start: at the back for the yoke, under an arm for the body and the sleeves."
            : "Turned over, as it comes off the needles: start at the bottom right and read each round right to left."}{" "}
          Every round is stretched to the same width, so the picture is true; point at a stitch to count it.
        </p>
      </div>
      {pieces.map((piece) => (
        <PieceChart
          key={piece.id}
          k={knitted}
          piece={piece}
          yarnOf={yarnOf}
          palette={palette}
          names={names}
          // Each piece as wide as its stitches are, against the widest piece's.
          width={Math.max(120, (room * zoom * piece.widest) / widest)}
          aspect={aspect}
          way={way}
        />
      ))}
    </div>
  );
}
