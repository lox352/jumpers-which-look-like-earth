/*
 * The bake behind the link maker's cards (see share/README.md): a page run
 * by bake.mjs in a browser, with the site's own code. For a jumper's shape -
 * its construction, size, neck and direction - it knits it with the site's
 * worker, lays every map of the Earth on it, and draws the card's two views
 * as the site's snapshot does: lit with the stitches white, then black, then
 * with each stitch's number for its colour; and which stitches touch which.
 * From those the link maker can colour the card for any Earth and yarns
 * without drawing it.
 *
 * What it draws must stay the site's card: the camera is Stage's snapshot's,
 * the lights the stage's and the layout drawCard's. Change any of them and
 * the shapes are baked again.
 */
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "@fontsource-variable/instrument-sans";
import * as THREE from "three";
import type { Choice } from "../../src/design/grade";
import { knitInWorker, spreadInWorker, type Knitted } from "../../src/ui/knitted";
import { buildKnitting } from "../../src/ui/knitting3d";
import { ribHoles } from "../../src/earth/ribs";
import { globe, globeWith } from "../../src/earth/globe";
import { drawCard, CARD } from "../../src/ui/card";
import { dye, oneYarnARib, twoARound } from "../../src/earth/dye";
import { fromHash, sleevesOf } from "../../src/ui/state";

const DEG = Math.PI / 180;
const v = (a: Float32Array, i: number) => new THREE.Vector3(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]);

const b64 = (bytes: ArrayBufferView) => {
  const u = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};

/** The card camera, as Stage's snapshot frames it. */
const cardCamera = (knitted: Knitted, width: number, height: number, yaw: number) => {
  const box = new THREE.Box3();
  for (let i = 0; i < knitted.stitchCount; i++) box.expandByPoint(v(knitted.at, i));
  const centre = box.getCenter(new THREE.Vector3());
  const reach = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const card = new THREE.PerspectiveCamera(16, width / height, 1, 4000);
  const tan = Math.tan((card.fov * DEG) / 2);
  const distance = Math.max(reach.y / tan, reach.x / (tan * card.aspect)) * 1.18 + reach.z;
  card.position.set(centre.x + distance * Math.sin(yaw), centre.y, centre.z + distance * Math.cos(yaw));
  card.lookAt(centre);
  return card;
};

/** Drawn lit, as the site draws it for a card: `scale` times over with its antialiasing, shrunk onto a canvas. RGBA, not premultiplied. */
const litPass = (knitted: Knitted, grey: number, width: number, height: number, yaw: number, scale = 2) => {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b2a6, 2.1));
  const key = new THREE.DirectionalLight(0xffffff, 1.3);
  key.position.set(-0.5, 0.8, 1);
  const knitting = buildKnitting(knitted);
  scene.add(knitting.group);
  const n = knitted.stitchCount;
  const rgb = new Float32Array(n * 3);
  // As Stage colours them: a purl is the back of a stitch, its bump in shadow.
  for (let i = 0; i < n; i++) rgb[i * 3] = rgb[i * 3 + 1] = rgb[i * 3 + 2] = grey * (knitted.purl[i] ? 0.5 : 1);
  knitting.colour(rgb);
  const card = cardCamera(knitted, width, height, yaw);
  card.add(key.clone());
  scene.add(card);
  renderer.setSize(width * scale, height * scale, false);
  renderer.render(scene, card);
  const out = document.createElement("canvas");
  out.width = width;
  out.height = height;
  const pen = out.getContext("2d", { willReadFrequently: true })!;
  pen.imageSmoothingQuality = "high";
  pen.drawImage(renderer.domElement, 0, 0, width, height);
  const pixels = pen.getImageData(0, 0, width, height).data;
  knitting.dispose();
  renderer.dispose();
  return new Uint8Array(pixels.buffer.slice(0));
};

/** Each stitch's number at each of `scale` x `scale` points of a pixel, unlit and unblended: 0 for none, else the stitch's index + 1. */
const idPass = (knitted: Knitted, width: number, height: number, yaw: number, scale = 2) => {
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true });
  renderer.setPixelRatio(1);
  const scene = new THREE.Scene();
  const knitting = buildKnitting(knitted);
  const n = knitted.stitchCount;
  const rgb = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const id = i + 1;
    rgb[i * 3] = (id & 255) / 255;
    rgb[i * 3 + 1] = ((id >> 8) & 255) / 255;
    rgb[i * 3 + 2] = ((id >> 16) & 255) / 255;
  }
  // colour() gives the backing its stitch's colour times BACKING (0.62): coloured first with the numbers over that, the
  // backing keeps its stitch's number exactly; then the stitches are given theirs.
  const [back, stitches] = knitting.group.children as [THREE.Mesh, THREE.InstancedMesh];
  knitting.colour(rgb.map((x) => x / 0.62));
  const backColours = back.geometry.attributes.color.array as Float32Array;
  const saved = backColours.slice();
  knitting.colour(rgb);
  backColours.set(saved);
  back.geometry.attributes.color.needsUpdate = true;
  back.material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  stitches.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  scene.add(knitting.group);
  const target = new THREE.WebGLRenderTarget(width * scale, height * scale, { type: THREE.UnsignedByteType, colorSpace: THREE.NoColorSpace, samples: 0 });
  const card = cardCamera(knitted, width, height, yaw);
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, card);
  const W = width * scale;
  const H = height * scale;
  const raw = new Uint8Array(W * H * 4);
  renderer.readRenderTargetPixels(target, 0, 0, W, H, raw);
  // Rows come bottom first.
  const ids = new Uint32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const s = ((H - 1 - y) * W + x) * 4;
      ids[y * W + x] = raw[s + 3] ? raw[s] | (raw[s + 1] << 8) | (raw[s + 2] << 16) : 0;
    }
  knitting.dispose();
  target.dispose();
  renderer.dispose();
  return ids;
};

const bake = async (choice: Choice) => {
  const t0 = performance.now();
  const knitted = await knitInWorker(choice);
  const t1 = performance.now();
  const conformal = await spreadInWorker(choice, "conformal", () => {});
  const even = await spreadInWorker(choice, "even", () => {});
  const t2 = performance.now();
  const variants: Record<string, Float32Array> = {
    sides: knitted.fabric.dir,
    radial: knitted.radial,
    "conformal-folded": conformal.folded,
    "conformal-seam": conformal.seam,
    "even-folded": even.folded,
    "even-seam": even.seam,
  };
  const holes: Record<string, { dir: string; group: string; alone: string; count: number }> = {};
  const dirs: Record<string, string> = {};
  for (const [name, dir] of Object.entries(variants)) {
    const lat = Float32Array.from({ length: dir.length / 3 }, (_, i) => (Math.asin(Math.max(-1, Math.min(1, dir[i * 3 + 2]))) * 180) / Math.PI);
    const h = ribHoles({ ...knitted.fabric, dir, lat }, knitted.rib);
    holes[name] = { dir: b64(h.dir), group: b64(h.group), alone: b64(h.alone), count: h.group.length };
    dirs[name] = b64(dir);
  }
  const { width, height } = CARD;
  const half = width / 2;
  const viewH = height - 10 - 40;
  const views: Record<string, { white: string; black: string; ids: string }> = {};
  for (const [name, yaw] of [["front", 0], ["back", Math.PI]] as const) {
    views[name] = {
      white: b64(litPass(knitted, 0.5, half, viewH, yaw)),
      black: b64(litPass(knitted, 0, half, viewH, yaw)),
      ids: b64(idPass(knitted, half, viewH, yaw)),
    };
  }
  const t3 = performance.now();
  return {
    n: knitted.stitchCount,
    rounds: knitted.fabric.rounds,
    round: b64(Int32Array.from(knitted.fabric.round)),
    rib: b64(knitted.rib),
    purl: b64(knitted.purl),
    next: b64(knitted.next),
    below: b64(knitted.below),
    dirs,
    holes,
    views,
    view: { width: half, height: viewH, scale: 2, top: 10 + 20 },
    times: { knit: t1 - t0, maps: t2 - t1, draw: t3 - t2 },
  };
};

/** The globe as each design may ask for it, and the card's ground as drawCard draws it, its stripe in four marker colours, exact (RGBA). */
const shared = async () => {
  const cells: Record<string, string> = {};
  for (const iceCaps of [false, true]) for (const newZealand of [false, true]) cells[`${iceCaps ? "i" : ""}${newZealand ? "" : "x"}`] = b64(globeWith(globe(), { iceCaps, newZealand }));
  // drawCard with nothing where the jumpers go, caught before it is made a JPEG.
  const empty: Parameters<typeof drawCard>[0] = (w, h) => {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  };
  let ground: Uint8Array | undefined;
  const toBlob = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function (this: HTMLCanvasElement, callback: BlobCallback) {
    ground = new Uint8Array(this.getContext("2d")!.getImageData(0, 0, this.width, this.height).data.buffer.slice(0));
    callback(null);
  };
  await drawCard(empty, ["#ff0000", "#00ff00", "#0000ff", "#ff00ff"]);
  HTMLCanvasElement.prototype.toBlob = toBlob;
  return { cells, ground: ground ? b64(ground) : "", fonts: [...document.fonts].filter((f) => f.status === "loaded").map((f) => `${f.family} ${f.style} ${f.weight}`) };
};

/** Each stitch's yarn for a design, as the site works it out (useKnit), for checking the Worker's against. */
const yarnsFor = async (hash: string) => {
  const design = fromHash(hash);
  const choice: Choice = { construction: design.construction, neck: design.neck, direction: design.direction, size: design.size, tension: { stitchesPer10cm: design.stitchesPer10cm, roundsPer10cm: design.roundsPer10cm } };
  const knitted = await knitInWorker(choice);
  const sleeves = sleevesOf(design);
  const first = design.projection === "conformal" && sleeves === "sides";
  const kind = design.projection === "radial" || first ? undefined : design.projection;
  const fitted = kind ? await spreadInWorker(choice, kind, () => {}) : undefined;
  const dir = first ? knitted.fabric.dir : fitted ? (sleeves === "seam" ? fitted.seam : fitted.folded) : knitted.radial;
  const lat = Float32Array.from({ length: dir.length / 3 }, (_, i) => (Math.asin(Math.max(-1, Math.min(1, dir[i * 3 + 2]))) * 180) / Math.PI);
  const mapped = { ...knitted.fabric, dir, lat };
  const cells = globeWith(globe(), { iceCaps: design.iceCaps, newZealand: design.newZealand });
  const holes = ribHoles(mapped, knitted.rib);
  const raw = oneYarnARib(dye(mapped, design.earth, cells), knitted.rib, undefined, { yarns: dye(holes, design.earth, cells), groups: holes.group, alone: holes.alone });
  const yarnOf = design.twoARound ? twoARound(knitted.fabric, raw, knitted) : raw;
  return { yarns: b64(yarnOf), earth: design.earth, colours: design.yarns, variant: first ? "sides" : kind ? `${kind}-${sleeves}` : "radial" };
};

/** Which stitches touch which, for keeping to two yarns a round as the site does (twoARound): a shape baked before these were. */
const links = async (choice: Choice) => {
  const knitted = await knitInWorker(choice);
  return { n: knitted.stitchCount, next: b64(knitted.next), below: b64(knitted.below) };
};

(window as unknown as Record<string, unknown>).yarnsFor = yarnsFor;
(window as unknown as Record<string, unknown>).links = links;
(window as unknown as Record<string, unknown>).bake = bake;
(window as unknown as Record<string, unknown>).shared = shared;
document.title = "bake ready";
