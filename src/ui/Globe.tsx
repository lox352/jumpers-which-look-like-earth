import { useEffect, useRef } from "react";
import { HEIGHT, WIDTH } from "../earth/globe";
import { testColour } from "../earth/testSphere";
import { type Mat3, type Vec3, aboutPoles, apply, axisAngle, multiply, toVector } from "../earth/rotation";
import type { View } from "./Stage";

interface Props {
  cells?: Uint8Array;
  earth: Mat3;
  view: View;
  palette: string[];
  /** The neck's latitude in the jumper's frame, to draw its ring. */
  neckLat: number;
  /** The underarms' latitude, likewise: the equator, on the conformal map. */
  divideLat?: number;
  /** The test sphere in the Earth's place. */
  test?: boolean;
  onTurn: (turn: Mat3) => void;
  size?: number;
}

const rgbOf = (hex: string): [number, number, number] => {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/**
 * The Earth as it sits inside the jumper, seen from where the jumper is
 * seen from: what is in the middle of this disc is what is in the middle of
 * the jumper as it faces you. Drawn with the jumper's lines on it - the
 * underarms' round, which is the equator of the map, the neck, and the middle
 * of the front - and turned by dragging, like the jumper itself.
 */
export function Globe({ cells, earth, view, palette, neckLat, divideLat = 0, test = false, onTurn, size = 168 }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const props = useRef({ onTurn, view, earth });
  props.current = { onTurn, view, earth };

  useEffect(() => {
    const el = canvas.current;
    if (!el || !cells) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.round(size * dpr);
    if (el.width !== px) el.width = el.height = px;
    const g = el.getContext("2d")!;
    const img = g.createImageData(px, px);
    const rgb = palette.map(rgbOf);
    const { right, up, toward } = view;
    // The jumper's frame to the Earth's, with the view folded in: one matrix a pixel.
    const toEarth = multiply(earth, [right[0], up[0], toward[0], right[1], up[1], toward[1], right[2], up[2], toward[2]]);
    const r = px / 2 - 1.5 * dpr;
    const light: Vec3 = [-0.45, 0.55, 0.7];
    const ll = Math.hypot(...light);
    for (let y = 0; y < px; y++) {
      const sy = -(y + 0.5 - px / 2) / r;
      for (let x = 0; x < px; x++) {
        const sx = (x + 0.5 - px / 2) / r;
        const q = sx * sx + sy * sy;
        if (q > 1) continue;
        const sz = Math.sqrt(1 - q);
        const e = apply(toEarth, [sx, sy, sz]);
        let row = Math.floor((Math.PI / 2 - Math.asin(Math.max(-1, Math.min(1, e[2])))) * (HEIGHT / Math.PI));
        if (row >= HEIGHT) row = HEIGHT - 1;
        let col = Math.floor((Math.atan2(e[1], e[0]) + Math.PI) * (WIDTH / (2 * Math.PI)));
        if (col >= WIDTH) col -= WIDTH;
        const c = test ? testColour(e[0], e[1], e[2]).map((v) => v * 255) : rgb[cells[row * WIDTH + col]];
        const shade = 0.62 + 0.38 * Math.max(0, (sx * light[0] + sy * light[1] + sz * light[2]) / ll);
        // Soft at the rim.
        const edge = Math.min(1, (1 - Math.sqrt(q)) * r * 0.9);
        const o = (y * px + x) * 4;
        img.data[o] = c[0] * shade;
        img.data[o + 1] = c[1] * shade;
        img.data[o + 2] = c[2] * shade;
        img.data[o + 3] = 255 * edge;
      }
    }
    g.putImageData(img, 0, 0);

    // The jumper's lines, where they face this way.
    const project = (p: Vec3) => ({
      x: px / 2 + r * (p[0] * right[0] + p[1] * right[1] + p[2] * right[2]),
      y: px / 2 - r * (p[0] * up[0] + p[1] * up[1] + p[2] * up[2]),
      front: p[0] * toward[0] + p[1] * toward[1] + p[2] * toward[2],
    });
    const ring = (lat: number, dash: number[], width: number, colour: string) => {
      g.save();
      g.setLineDash(dash.map((d) => d * dpr));
      g.lineWidth = width * dpr;
      g.strokeStyle = colour;
      g.beginPath();
      let drawing = false;
      for (let lon = 0; lon <= 360; lon += 3) {
        const p = project(toVector(lat, lon));
        if (p.front < 0) {
          drawing = false;
          continue;
        }
        if (drawing) g.lineTo(p.x, p.y);
        else g.moveTo(p.x, p.y);
        drawing = true;
      }
      g.stroke();
      g.restore();
    };
    ring(divideLat, [4, 3], 1.4, "rgba(20,20,20,0.85)");
    ring(neckLat, [], 1.4, "rgba(20,20,20,0.85)");
    const front = project([1, 0, 0]);
    if (front.front > 0) {
      g.fillStyle = "#ff5a36";
      g.strokeStyle = "#141414";
      g.lineWidth = 1.2 * dpr;
      g.beginPath();
      g.arc(front.x, front.y, 3.6 * dpr, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
  }, [cells, earth, view, palette, neckLat, divideLat, test, size]);

  // Dragging the globe turns the Earth, as dragging the jumper does: about its poles, or with alt held any way.
  useEffect(() => {
    const el = canvas.current!;
    let last: { x: number; y: number } | undefined;
    let pending: Mat3 | undefined;
    const flush = () => {
      if (pending) props.current.onTurn(pending);
      pending = undefined;
    };
    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      last = { x: e.clientX, y: e.clientY };
    };
    const move = (e: PointerEvent) => {
      if (!last) return;
      const from = last;
      const dx = e.clientX - from.x;
      const dy = e.clientY - from.y;
      last = { x: e.clientX, y: e.clientY };
      const length = Math.hypot(dx, dy);
      if (!length) return;
      const { right, up } = props.current.view;
      let turn: Mat3;
      if (e.altKey) {
        const axis: Vec3 = [0, 1, 2].map((k) => (dy * right[k] + dx * up[k]) / length) as Vec3;
        turn = axisAngle(axis, (length / (size / 2)) * 1.0);
      } else {
        const box = el.getBoundingClientRect();
        const [cx, cy] = [box.left + box.width / 2, box.top + box.height / 2];
        let around = Math.atan2(last.y - cy, last.x - cx) - Math.atan2(from.y - cy, from.x - cx);
        if (around > Math.PI) around -= 2 * Math.PI;
        if (around < -Math.PI) around += 2 * Math.PI;
        turn = aboutPoles(props.current.earth, props.current.view, dx, dy, 2 / size, around);
      }
      pending = pending ? multiply(turn, pending) : turn;
      requestAnimationFrame(flush);
    };
    const up = () => (last = undefined);
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
  }, [size]);

  return <canvas className="globe" ref={canvas} style={{ width: size, height: size }} aria-label="The Earth as it sits in the jumper. Drag to turn it." role="img" />;
}
