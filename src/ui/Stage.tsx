import { useEffect, useRef } from "react";
import * as THREE from "three";
import type { Knitted } from "./knitted";
import { type Mat3, type Vec3, axisAngle, fromWorld, multiply } from "../earth/rotation";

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
  palette: string[];
  mode: DragMode;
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

export function Stage({ knitted, yarnOf, palette, mode, onTurn, onView, facing }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const three = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    material: THREE.MeshStandardMaterial;
    mesh?: THREE.InstancedMesh;
    target: THREE.Vector3;
    radius: number;
    yaw: number;
    pitch: number;
    zoom: number;
    dirty: boolean;
    place: () => void;
  }>();
  const props = useRef({ mode, onTurn, onView });
  props.current = { mode, onTurn, onView };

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
    const state = { renderer, scene, camera, material, target: new THREE.Vector3(), radius: 60, yaw: 0, pitch: 6 * DEG, zoom: 1, dirty: true, place: () => {} };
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

    // Dragging: turn the Earth, or walk round the jumper.
    let last: { x: number; y: number } | undefined;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    let pending: Mat3 | undefined;
    const flush = () => {
      if (pending) props.current.onTurn(pending);
      pending = undefined;
    };
    const down = (e: PointerEvent) => {
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      last = { x: e.clientX, y: e.clientY };
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
    };
    const move = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId) || !last) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) state.zoom = Math.max(0.35, Math.min(1.6, (state.zoom * pinch) / d));
        pinch = d;
        place();
        return;
      }
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
      const jumper = props.current.mode === "jumper" ? !e.shiftKey : e.shiftKey;
      if (jumper) {
        state.yaw -= dx * 0.008;
        state.pitch = Math.max(-75 * DEG, Math.min(75 * DEG, state.pitch + dy * 0.006));
        place();
        return;
      }
      const length = Math.hypot(dx, dy);
      if (!length) return;
      // About the axis square to the drag, on screen: the Earth's face follows the pointer.
      const e2 = camera.matrixWorld.elements;
      const axisWorld: Vec3 = [
        (dy * e2[0] + dx * e2[4]) / length,
        (dy * e2[1] + dx * e2[5]) / length,
        (dy * e2[2] + dx * e2[6]) / length,
      ];
      const turn = axisAngle(fromWorld(axisWorld), length * 0.006);
      pending = pending ? multiply(turn, pending) : turn;
      requestAnimationFrame(flush);
    };
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinch = 0;
      if (!pointers.size) last = undefined;
      else last = [...pointers.values()][0];
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      state.zoom = Math.max(0.35, Math.min(1.6, state.zoom * Math.exp(e.deltaY * 0.0012)));
      place();
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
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
  }, [yarnOf, palette, knitted]);

  // Front, back or side, when asked.
  useEffect(() => {
    const state = three.current;
    if (!state || !facing.at) return;
    const from = { yaw: state.yaw, pitch: state.pitch };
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
      state.place();
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [facing]);

  return <div className="stage-canvas" ref={host} data-mode={mode} />;
}
