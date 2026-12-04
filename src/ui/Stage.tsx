import { useEffect, useRef } from "react";
import * as THREE from "three";
import type { Knitted } from "./knitted";
import { type Mat3, type Vec3, aboutPoles, axisAngle, fromWorld, multiply } from "../earth/rotation";

/** Which way the jumper is seen from, in its own frame: see earth/rotation. */
export interface View {
  right: Vec3;
  up: Vec3;
  toward: Vec3;
}

export type DragMode = "earth" | "jumper";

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
}

/** A knit stitch's V, to lay over each stitch's colour. */
const knitTexture = (): THREE.Texture => {
  const s = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = s;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#6f6f6f";
  g.fillRect(0, 0, s, s);
  for (const side of [-1, 1]) {
    g.save();
    g.translate(s / 2 + side * 13, s / 2 - 1);
    g.rotate(side * 0.42);
    const grad = g.createRadialGradient(-side * 3, -6, 2, 0, 0, 30);
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(0.55, "#e8e8e8");
    grad.addColorStop(1, "#a9a9a9");
    g.fillStyle = grad;
    g.beginPath();
    g.ellipse(0, 0, 12.5, 33, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  // A little fuzz, as Shetland wool has.
  const img = g.getImageData(0, 0, s, s);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 18;
    for (let k = 0; k < 3; k++) img.data[i + k] = Math.max(0, Math.min(255, img.data[i + k] + n));
  }
  g.putImageData(img, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
};

const v = (a: Float32Array, i: number) => new THREE.Vector3(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]);

/** One quad a stitch, along its round and up to what it was worked into. */
const stitchesOf = (k: Knitted, material: THREE.Material): THREE.InstancedMesh => {
  const n = k.stitchCount;
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material, n);
  const m = new THREE.Matrix4();
  let lastUp = new THREE.Vector3(0, k.roundHeight, 0);
  for (let i = 0; i < n; i++) {
    const at = v(k.at, i);
    const across = v(k.across, i).multiplyScalar(0.5);
    let up = v(k.up, i);
    if (up.lengthSq() < 1e-8) up = lastUp.clone();
    else lastUp = up.clone();
    if (across.lengthSq() < 1e-8) across.set(k.roundHeight, 0, 0);
    const normal = new THREE.Vector3().crossVectors(across, up).normalize();
    // Up straightened square to the round, so the V stands true.
    const h = Math.min(up.length(), k.roundHeight * 1.8);
    const upright = new THREE.Vector3().crossVectors(normal, across).normalize().multiplyScalar(h * 1.12);
    across.multiplyScalar(1.06);
    m.set(across.x, upright.x, normal.x, at.x, across.y, upright.y, normal.y, at.y, across.z, upright.z, normal.z, at.z, 0, 0, 0, 1);
    mesh.setMatrixAt(i, m);
  }
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(0.8), 3);
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.frustumCulled = false;
  return mesh;
};

const DEG = Math.PI / 180;
const PURL = 0.5;

export function Stage({ knitted, yarnOf, colours, palette, mode, earth, onTurn, onView, facing }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const three = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    material: THREE.MeshStandardMaterial;
    mesh?: THREE.InstancedMesh;
    target: THREE.Vector3;
    /** The middle of the jumper, which the camera looks at until it is moved off it. */
    centre: THREE.Vector3;
    radius: number;
    yaw: number;
    pitch: number;
    zoom: number;
    dirty: boolean;
    place: () => void;
  }>();
  const props = useRef({ mode, earth, onTurn, onView });
  props.current = { mode, earth, onTurn, onView };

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
    const material = new THREE.MeshStandardMaterial({ map: knitTexture(), roughness: 1, metalness: 0, side: THREE.DoubleSide });
    // The inside of the jumper, seen through the neck, in shadow.
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <color_fragment>",
        "#include <color_fragment>\n if (!gl_FrontFacing) diffuseColor.rgb *= 0.42;",
      );
    };
    const state = { renderer, scene, camera, material, target: new THREE.Vector3(), centre: new THREE.Vector3(), radius: 60, yaw: 0, pitch: 6 * DEG, zoom: 1, dirty: true, place: () => {} };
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
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, []);

  // A new jumper: new stitches, and the camera fitted round them.
  useEffect(() => {
    const state = three.current;
    if (!state || !knitted) return;
    if (state.mesh) {
      state.scene.remove(state.mesh);
      state.mesh.geometry.dispose();
      state.mesh.dispose();
    }
    const mesh = stitchesOf(knitted, state.material);
    state.scene.add(mesh);
    state.mesh = mesh;
    const box = new THREE.Box3();
    for (let i = 0; i < knitted.stitchCount; i++) box.expandByPoint(v(knitted.at, i));
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    state.centre.copy(sphere.center);
    state.target.copy(sphere.center);
    state.radius = sphere.radius * 0.82;
    state.place();
  }, [knitted]);

  // The colours, every time the Earth turns.
  useEffect(() => {
    const state = three.current;
    const mesh = state?.mesh;
    if (!state || !mesh || !yarnOf || !knitted || yarnOf.length !== knitted.stitchCount) return;
    const rgb = palette.map((hex) => new THREE.Color(hex));
    const out = mesh.instanceColor!.array as Float32Array;
    if (colours && colours.length === knitted.stitchCount * 3) {
      const c = new THREE.Color();
      for (let i = 0; i < knitted.stitchCount; i++) {
        c.setRGB(colours[i * 3], colours[i * 3 + 1], colours[i * 3 + 2], THREE.SRGBColorSpace);
        const shade = knitted.purl[i] ? PURL : 1;
        out[i * 3] = c.r * shade;
        out[i * 3 + 1] = c.g * shade;
        out[i * 3 + 2] = c.b * shade;
      }
      mesh.instanceColor!.needsUpdate = true;
      state.dirty = true;
      return;
    }
    // A purl, in the ribs, is the back of a stitch: its bump in shadow, so the rib reads as ribs.
    for (let i = 0; i < yarnOf.length; i++) {
      const c = rgb[yarnOf[i]];
      const shade = knitted.purl[i] ? PURL : 1;
      out[i * 3] = c.r * shade;
      out[i * 3 + 1] = c.g * shade;
      out[i * 3 + 2] = c.b * shade;
    }
    mesh.instanceColor!.needsUpdate = true;
    state.dirty = true;
  }, [yarnOf, colours, palette, knitted]);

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
