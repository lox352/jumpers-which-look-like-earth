import { useEffect, useRef } from "react";
import * as THREE from "three";
import { specOf } from "../design/grade";
import type { Knitted } from "./knitted";
import { type BodyMesh, type KnittingMesh, bodyMesh, buildKnitting } from "./knitting3d";
import { type Mat3, type Vec3, aboutPoles, axisAngle, fromWorld, multiply } from "../earth/rotation";

/** Which way the jumper is seen from, in its own frame: see earth/rotation. */
export interface View {
  right: Vec3;
  up: Vec3;
  toward: Vec3;
}

export type DragMode = "earth" | "jumper";

/**
 * What the camera is fitted round on a body, in the knitting's units: the
 * body as wide and as deep as it is from its neck to where the size's hem
 * comes, and from a little above the neck down to the hem - the same for
 * every construction of a size, as the body is. The body's own centimetres
 * have the notch of the neck at 0 (see knitting3d's bodyMesh).
 */
const bodyFrame = (body: BodyMesh, size: string, cmPerUnit: number): THREE.Box3 => {
  const { yokeDepthCm, bodyLengthCm } = specOf(size).finished;
  const [top, hem] = [4, -(yokeDepthCm + bodyLengthCm)];
  const box = new THREE.Box3();
  const p = body.positions;
  const at = new THREE.Vector3();
  for (let i = 0; i < p.length; i += 3) if (p[i + 1] <= 0 && p[i + 1] >= hem) box.expandByPoint(at.set(p[i], p[i + 1], p[i + 2]));
  if (box.isEmpty()) return box;
  box.min.y = hem;
  box.max.y = top;
  return new THREE.Box3(box.min.divideScalar(cmPerUnit), box.max.divideScalar(cmPerUnit));
};

/**
 * The jumper drawn for a card, the picture a link to its design shows where
 * it is posted: from in front, or from behind at `yaw` a half turn, framed
 * to the knitting with room round it, `width` by `height` pixels on nothing -
 * the card lays its own ground under it. Without the body, as a jumper is
 * shown for sale, so nothing but the knitting is in it. Drawn `scale` times
 * over and shrunk, so its stitches are smooth. The view on screen is left as
 * it was. Undefined until the jumper is there.
 */
export type Snapshot = (width: number, height: number, yaw: number, scale?: number) => HTMLCanvasElement | undefined;

interface Props {
  knitted?: Knitted;
  /** Each stitch's yarn, as an index into the palette. */
  yarnOf?: Uint8Array;
  /** In place of the yarns, a colour for each stitch, three numbers from 0 to 1: the test sphere. */
  colours?: Float32Array;
  palette: string[];
  mode: DragMode;
  /** The Earth's turn inside the jumper, for turning it about its own poles. */
  earth: Mat3;
  /** Turn the Earth by this, in the jumper's frame. */
  onTurn: (turn: Mat3) => void;
  onView: (view: View) => void;
  /** Bumped to send the camera back to the front. */
  facing: { yaw: number; pitch: number; at: number };
  /** The body the jumper was settled on, and whether to show it. */
  body?: BodyMesh;
  showBody: boolean;
  /** Given the way to draw the jumper for a card, while there is one: see Snapshot. */
  snapshot?: { current: Snapshot | undefined };
}

const v = (a: Float32Array, i: number) => new THREE.Vector3(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]);

const DEG = Math.PI / 180;

export function Stage({ knitted, yarnOf, colours, palette, mode, earth, onTurn, onView, facing, body, showBody, snapshot }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const three = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    knitting?: KnittingMesh;
    body?: THREE.Mesh;
    target: THREE.Vector3;
    /** The middle of the jumper - of the body it is worn on, where it is - which the camera looks at until it is moved off it. */
    centre: THREE.Vector3;
    radius: number;
    /** Whether the camera has been fitted round anything yet. */
    framed: boolean;
    yaw: number;
    pitch: number;
    zoom: number;
    dirty: boolean;
    place: () => void;
  }>();
  const props = useRef({ mode, earth, onTurn, onView, knitted, snapshot });
  props.current = { mode, earth, onTurn, onView, knitted, snapshot };

  // The scene, once.
  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(28, 1, 1, 2000);
    scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b2a6, 2.1));
    const key = new THREE.DirectionalLight(0xffffff, 1.3);
    key.position.set(-0.5, 0.8, 1);
    camera.add(key);
    scene.add(camera);
    const state: NonNullable<typeof three.current> = { renderer, scene, camera, target: new THREE.Vector3(), centre: new THREE.Vector3(), radius: 60, framed: false, yaw: 0, pitch: 6 * DEG, zoom: 1, dirty: true, place: () => {} };
    three.current = state;

    const place = () => {
      const { yaw, pitch, radius, zoom, target } = state;
      const d = (radius / Math.sin((camera.fov * DEG) / 2)) * zoom * (camera.aspect < 1 ? 1 / Math.max(0.55, camera.aspect) : 1);
      camera.position.set(target.x + d * Math.sin(yaw) * Math.cos(pitch), target.y + d * Math.sin(pitch), target.z + d * Math.cos(yaw) * Math.cos(pitch));
      camera.lookAt(target);
      camera.updateMatrixWorld();
      const e = camera.matrixWorld.elements;
      props.current.onView({
        right: fromWorld([e[0], e[1], e[2]]),
        up: fromWorld([e[4], e[5], e[6]]),
        toward: fromWorld([e[8], e[9], e[10]]),
      });
      state.dirty = true;
    };
    state.place = place;

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = el;
      if (!w || !h) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      place();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    resize();

    let frame = 0;
    const loop = () => {
      frame = requestAnimationFrame(loop);
      if (state.dirty) {
        state.dirty = false;
        renderer.render(scene, camera);
      }
    };
    loop();

    const draw: Snapshot = (width, height, yaw, scale = 2) => {
      const knitted = props.current.knitted;
      const drawn = three.current;
      if (!knitted || !drawn?.knitting) return undefined;
      // Framed to where the stitches lie: their middle, and how far they reach each way from it.
      const box = new THREE.Box3();
      for (let i = 0; i < knitted.stitchCount; i++) box.expandByPoint(v(knitted.at, i));
      const centre = box.getCenter(new THREE.Vector3());
      const reach = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
      const card = new THREE.PerspectiveCamera(16, width / height, 1, 4000);
      const tan = Math.tan((card.fov * DEG) / 2);
      // Far enough off that its height, and its width across the sleeves, both fit with room to spare.
      const distance = Math.max(reach.y / tan, reach.x / (tan * card.aspect)) * 1.18 + reach.z;
      card.position.set(centre.x + distance * Math.sin(yaw), centre.y, centre.z + distance * Math.cos(yaw));
      card.lookAt(centre);
      // Lit as the view on screen is, by a light that goes with the camera: this one's, not the screen's.
      card.add(key.clone());
      scene.add(card);
      key.visible = false;
      const { body } = drawn;
      const shown = body?.visible ?? false;
      if (body) body.visible = false;
      const size = renderer.getSize(new THREE.Vector2());
      const ratio = renderer.getPixelRatio();
      renderer.setPixelRatio(1);
      renderer.setSize(width * scale, height * scale, false);
      renderer.render(scene, card);
      const out = document.createElement("canvas");
      out.width = width;
      out.height = height;
      const pen = out.getContext("2d")!;
      pen.imageSmoothingQuality = "high";
      pen.drawImage(renderer.domElement, 0, 0, width, height);
      // All as it was, in the same moment, so the screen never shows the card's frame.
      scene.remove(card);
      key.visible = true;
      if (body) body.visible = shown;
      renderer.setPixelRatio(ratio);
      renderer.setSize(size.x, size.y);
      renderer.render(scene, camera);
      return out;
    };
    if (props.current.snapshot) props.current.snapshot.current = draw;

    /*
     * Dragging: turn the Earth, or walk round the jumper. One finger turns
     * the Earth only about its own poles; two turn it any way - their twist
     * about the line of sight, their moving together about the axis square
     * to it - and never zoom, as a pinch does walking round. With a mouse,
     * alt-drag turns it any way. Walking round, two fingers move the jumper
     * across the view as they go, and pinch to zoom; a mouse moves it with
     * the right button held.
     */
    let last: { x: number; y: number } | undefined;
    const pointers = new Map<number, { x: number; y: number }>();
    let two: { d: number; angle: number; x: number; y: number } | undefined;
    const twoOf = () => {
      const [a, b] = [...pointers.values()];
      return { d: Math.hypot(a.x - b.x, a.y - b.y), angle: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };
    let pending: Mat3 | undefined;
    const flush = () => {
      if (pending) props.current.onTurn(pending);
      pending = undefined;
    };
    const turnEarth = (turn: Mat3) => {
      pending = pending ? multiply(turn, pending) : turn;
      requestAnimationFrame(flush);
    };
    // One finger: about the poles, the drag's turn about the middle of the view counting where a pole faces us.
    const spinEarth = (from: { x: number; y: number }, to: { x: number; y: number }) => {
      const box = el.getBoundingClientRect();
      const [cx, cy] = [box.left + box.width / 2, box.top + box.height / 2];
      let around = Math.atan2(to.y - cy, to.x - cx) - Math.atan2(from.y - cy, from.x - cx);
      if (around > Math.PI) around -= 2 * Math.PI;
      if (around < -Math.PI) around += 2 * Math.PI;
      const e2 = camera.matrixWorld.elements;
      const view = { right: fromWorld([e2[0], e2[1], e2[2]]), up: fromWorld([e2[4], e2[5], e2[6]]), toward: fromWorld([e2[8], e2[9], e2[10]]) };
      turnEarth(aboutPoles(props.current.earth, view, to.x - from.x, to.y - from.y, 0.006, around));
    };
    // Any way: about the axis square to a drag, on screen - the Earth's face follows the pointer.
    const dragEarth = (dx: number, dy: number) => {
      const length = Math.hypot(dx, dy);
      if (!length) return;
      const e2 = camera.matrixWorld.elements;
      const axisWorld: Vec3 = [
        (dy * e2[0] + dx * e2[4]) / length,
        (dy * e2[1] + dx * e2[5]) / length,
        (dy * e2[2] + dx * e2[6]) / length,
      ];
      turnEarth(axisAngle(fromWorld(axisWorld), length * 0.006));
    };
    // About the line of sight, the way the fingers twist: clockwise on screen, clockwise as seen.
    const twistEarth = (angle: number) => {
      if (!angle) return;
      const e2 = camera.matrixWorld.elements;
      turnEarth(axisAngle(fromWorld([e2[8], e2[9], e2[10]]), -angle));
    };
    // The jumper moved across the view, following the pointer: the point under it stays under it.
    const pan = (dx: number, dy: number) => {
      const distance = camera.position.distanceTo(state.target);
      const perPixel = (2 * distance * Math.tan((camera.fov * DEG) / 2)) / (el.clientHeight || 1);
      const e2 = camera.matrixWorld.elements;
      const right = new THREE.Vector3(e2[0], e2[1], e2[2]);
      const upward = new THREE.Vector3(e2[4], e2[5], e2[6]);
      state.target.addScaledVector(right, -dx * perPixel).addScaledVector(upward, dy * perPixel);
      // Not so far that the jumper is lost off the edge.
      const off = state.target.clone().sub(state.centre);
      if (off.length() > state.radius * 1.5) state.target.copy(state.centre).addScaledVector(off.normalize(), state.radius * 1.5);
      place();
    };
    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      last = { x: e.clientX, y: e.clientY };
      two = pointers.size === 2 ? twoOf() : undefined;
    };
    const move = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId) || !last) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const now = twoOf();
        if (two) {
          if (props.current.mode === "jumper") {
            if (two.d && now.d) state.zoom = Math.max(0.35, Math.min(1.6, (state.zoom * two.d) / now.d));
            pan(now.x - two.x, now.y - two.y);
          } else {
            let turned = now.angle - two.angle;
            if (turned > Math.PI) turned -= 2 * Math.PI;
            if (turned < -Math.PI) turned += 2 * Math.PI;
            twistEarth(turned);
            dragEarth(now.x - two.x, now.y - two.y);
          }
        }
        two = now;
        return;
      }
      const from = last;
      const dx = e.clientX - from.x;
      const dy = e.clientY - from.y;
      last = { x: e.clientX, y: e.clientY };
      // The right or the middle button moves the jumper across the view, whichever the drag does.
      if (e.pointerType === "mouse" && e.buttons & 6) {
        pan(dx, dy);
        return;
      }
      const jumper = props.current.mode === "jumper" ? !e.shiftKey : e.shiftKey;
      if (jumper) {
        state.yaw -= dx * 0.008;
        state.pitch = Math.max(-75 * DEG, Math.min(75 * DEG, state.pitch + dy * 0.006));
        place();
        return;
      }
      if (e.altKey) dragEarth(dx, dy);
      else spinEarth(from, last);
    };
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      two = pointers.size === 2 ? twoOf() : undefined;
      if (!pointers.size) last = undefined;
      else last = [...pointers.values()][0];
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      // A trackpad's pinch comes as the wheel with control held: turning the Earth, it does not zoom either.
      if (e.ctrlKey && props.current.mode === "earth") return;
      state.zoom = Math.max(0.35, Math.min(1.6, state.zoom * Math.exp(e.deltaY * 0.0012)));
      place();
    };
    const menu = (e: Event) => e.preventDefault();
    el.addEventListener("contextmenu", menu);
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      el.removeEventListener("contextmenu", menu);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
      // The stitches, and what the kernel keeps for their colours.
      state.knitting?.dispose();
      state.knitting = undefined;
      renderer.dispose();
      el.removeChild(renderer.domElement);
      if (props.current.snapshot?.current === draw) props.current.snapshot.current = undefined;
    };
  }, []);

  // A new jumper: new stitches.
  useEffect(() => {
    const state = three.current;
    if (!state || !knitted) return;
    if (state.knitting) {
      state.scene.remove(state.knitting.group);
      state.knitting.dispose();
    }
    const knitting = buildKnitting(knitted);
    state.scene.add(knitting.group);
    state.knitting = knitting;
    state.dirty = true;
  }, [knitted]);

  // The camera fitted round the jumper - round the body it is worn on, where it is, so that changing the
  // construction, the neck or the way it is knitted leaves the body where it was and changes only the jumper.
  // Fitted again only when the frame changes: a size, a tension, or the body coming.
  useEffect(() => {
    const state = three.current;
    if (!state || !knitted) return;
    // Worn, with its body still to come: as it was, if it has been fitted once, rather than round this jumper and then the body.
    if (knitted.worn && !body && state.framed) return;
    state.framed = true;
    const box = knitted.worn && body ? bodyFrame(body, knitted.choice.size, knitted.cmPerUnit) : new THREE.Box3();
    if (box.isEmpty()) for (let i = 0; i < knitted.stitchCount; i++) box.expandByPoint(v(knitted.at, i));
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const radius = sphere.radius * 0.82;
    if (state.centre.distanceTo(sphere.center) < 1e-3 * radius && Math.abs(state.radius - radius) < 1e-3 * radius) return;
    state.centre.copy(sphere.center);
    state.target.copy(sphere.center);
    state.radius = radius;
    state.place();
  }, [knitted, body]);

  // The colours, every time the Earth turns: the yarns', or the stitches' own; a purl, in the ribs, is the back of a stitch, its bump in shadow, so the rib reads as ribs (see kernel/src/paint.rs).
  useEffect(() => {
    const state = three.current;
    const knitting = state?.knitting;
    if (!state || !knitting || !yarnOf || !knitted || yarnOf.length !== knitted.stitchCount) return;
    if (colours && colours.length === knitted.stitchCount * 3) {
      const out = new Float32Array(knitted.stitchCount * 3);
      const c = new THREE.Color();
      for (let i = 0; i < knitted.stitchCount; i++) {
        c.setRGB(colours[i * 3], colours[i * 3 + 1], colours[i * 3 + 2], THREE.SRGBColorSpace);
        out[i * 3] = c.r;
        out[i * 3 + 1] = c.g;
        out[i * 3 + 2] = c.b;
      }
      knitting.colour(out);
    } else knitting.yarns(yarnOf, palette.flatMap((hex) => new THREE.Color(hex).toArray()));
    state.dirty = true;
  }, [yarnOf, colours, palette, knitted]);

  // The body, for a jumper laid as it hangs on one; in the knitting's units, which change with the tension.
  useEffect(() => {
    const state = three.current;
    if (!state) return;
    if (state.body) {
      state.scene.remove(state.body);
      state.body.geometry.dispose();
      (state.body.material as THREE.Material).dispose();
      state.body = undefined;
    }
    if (body && knitted?.worn) {
      state.body = bodyMesh(body, knitted.cmPerUnit);
      state.scene.add(state.body);
    }
    state.dirty = true;
  }, [body, knitted]);
  useEffect(() => {
    const state = three.current;
    if (state?.body) state.body.visible = showBody;
    if (state) state.dirty = true;
  }, [showBody, body, knitted]);

  // Front, back or side, when asked.
  useEffect(() => {
    const state = three.current;
    if (!state || !facing.at) return;
    // Back to the middle of the jumper, too, if it was moved off it.
    const from = { yaw: state.yaw, pitch: state.pitch, target: state.target.clone() };
    const to = facing;
    // The short way round.
    let dYaw = to.yaw - from.yaw;
    dYaw -= Math.round(dYaw / (2 * Math.PI)) * 2 * Math.PI;
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 450);
      const ease = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      state.yaw = from.yaw + dYaw * ease;
      state.pitch = from.pitch + (to.pitch - from.pitch) * ease;
      state.target.lerpVectors(from.target, state.centre, ease);
      state.place();
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [facing]);

  return <div className="stage-canvas" ref={host} data-mode={mode} />;
}
