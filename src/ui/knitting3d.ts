import * as THREE from "three";
import type { Knitted } from "./knitted";
import { kernel } from "../kernel/site";
import { shapeAt } from "./address";

/*
 * The jumper drawn as knitting, as the space site draws its jumpers: every
 * stitch a little V of two legs in its yarn, over a backing of the same
 * colour a shade darker that fills the gaps between them - so that where the
 * stitches pull apart, there is knitting between them, not a slit.
 */

/**
 * One stitch's V, a unit wide and a unit tall (the space site's, its legs
 * reaching into the rounds either side, as a knitted V's do): two legs, each
 * a little cushion leaning out from the middle, meeting at the foot - the
 * end towards the stitch it was knitted into, +y in the stitch's frame (see
 * buildKnitting's upright). That is where a stitch's legs are drawn together,
 * through the loop of the stitch below them as it was knitted. So a jumper
 * knitted from the hem up has V's, the right way up, and one knitted from the
 * neck down has them upside down, as its stitches are: see docs/bottom-up.md.
 */
const stitchGeometry = (): THREE.BufferGeometry => {
  const positions: number[] = [];
  const normals: number[] = [];
  const index: number[] = [];
  const segments = 10;
  for (const side of [-1, 1]) {
    // Leaning in towards the foot, which is +y; and drawn a little away from it, as the legs spread from it.
    const lean = side * 0.42;
    const cx = side * 0.24;
    const cy = -0.12;
    const [a, b, rise] = [0.78, 0.29, 0.22];
    const centre = positions.length / 3;
    positions.push(cx, cy, rise);
    normals.push(0, 0, 1);
    for (let s = 0; s < segments; s++) {
      const t = (s / segments) * Math.PI * 2;
      const ex = Math.cos(t) * b;
      const ey = Math.sin(t) * a;
      positions.push(cx + ex * Math.cos(lean) - ey * Math.sin(lean), cy + ex * Math.sin(lean) + ey * Math.cos(lean), 0);
      const nx = Math.cos(t) * Math.cos(lean) - Math.sin(t) * Math.sin(lean) * (b / a);
      const ny = Math.cos(t) * Math.sin(lean) + Math.sin(t) * Math.cos(lean) * (b / a);
      const l = Math.hypot(nx, ny, 0.9);
      normals.push(nx / l, ny / l, 0.9 / l);
      index.push(centre, centre + 1 + s, centre + 1 + ((s + 1) % segments));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(index);
  return geometry;
};

/** Where a face is seen from behind - the inside of the jumper, through the neck - its colour in shadow. */
const INSIDE = "#include <color_fragment>\n if (!gl_FrontFacing) diffuseColor.rgb *= 0.42;";

/** The inside of the jumper, seen through the neck, in shadow. */
const shadowInside = (material: THREE.Material) => {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", INSIDE);
  };
};

/** How much darker the backing is than the stitch in front of it: the gaps between the stitches, in their shade. */
const BACKING = 0.62;

/**
 * The backing: a quad a stitch, each an instance of two triangles whose corners say only which of its quad's four
 * corners they are (x) and which triangle they are of (y). The quads are the instances' own: mesh.rs's eighteen
 * numbers a stitch, its four corners and its two triangles' normals, or all nothing for a stitch with none, which draws
 * nothing. Each is drawn in its stitch's colour, read from the stitches' own on the GPU, the same buffer.
 */
const backingGeometry = (quads: Float32Array, colours: THREE.InstancedBufferAttribute, n: number) => {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 2, 0, 0, 0, 1, 0, 2, 1, 0, 3, 1, 0], 3));
  const each = new THREE.InstancedInterleavedBuffer(quads, 18, 1);
  ["c0", "c1", "c2", "c3", "n0", "n1"].forEach((name, k) => geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(each, 3, 3 * k)));
  geometry.setAttribute("stitchColour", colours);
  geometry.instanceCount = n;
  return geometry;
};

/**
 * The backing's material: each corner where its instance puts it, and the colour its stitch's, `shade` of it; lit, the
 * inside in shadow, or not, as `material` is.
 */
const backingMaterial = <M extends THREE.MeshStandardMaterial | THREE.MeshBasicMaterial>(material: M, shade: number): M => {
  const lit = material instanceof THREE.MeshStandardMaterial;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.backingShade = { value: shade };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", ["#include <common>", ...["c0", "c1", "c2", "c3", "n0", "n1", "stitchColour"].map((name) => `attribute vec3 ${name};`), "uniform float backingShade;"].join("\n"))
      .replace("#include <beginnormal_vertex>", "vec3 objectNormal = position.y < 0.5 ? n0 : n1;")
      .replace("#include <begin_vertex>", "vec3 transformed = position.x < 0.5 ? c0 : position.x < 1.5 ? c1 : position.x < 2.5 ? c2 : c3;")
      .replace("#include <color_vertex>", "vColor = stitchColour * backingShade;");
    if (lit) shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", INSIDE);
  };
  // Its own program, not another material's that three would take for the same.
  material.customProgramCacheKey = () => `knitting's backing, ${lit ? "lit" : "unlit"}`;
  return material;
};

export interface KnittingMesh {
  group: THREE.Group;
  /**
   * Recolours every stitch: a colour each, three numbers a stitch, linear; a purl, in the ribs, shaded and the backing
   * darker, as the yarns are. With `asGiven`, each stitch and the backing behind it exactly as given, and unlit: for
   * reading stitches back from a picture.
   */
  colour: (rgb: Float32Array, options?: { asGiven?: boolean }) => void;
  /** The same from each stitch's yarn: four yarns' red, green and blue, linear. */
  yarns: (yarnOf: Uint8Array, palette: ArrayLike<number>) => void;
  dispose: () => void;
}

export const buildKnitting = (k: Knitted): KnittingMesh => {
  const group = new THREE.Group();
  const n = k.stitchCount;

  // Each stitch's frame and the matrix that sets its V there, and the backing: a quad from each stitch to the next
  // along its round, up to the stitches they were worked into, just behind the stitches, so they stand proud of it.
  // Worked out in the kernel (kernel/src/mesh.rs), by the same sums three.js would do them, normals and all.
  const built = kernel.mesh(n, { at: k.at, across: k.across, up: k.up, next: k.next, below: k.below, purl: k.purl, roundHeight: k.roundHeight, cmPerUnit: k.cmPerUnit });
  const colours = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(0.8), 3);
  const back = backingGeometry(built.back, colours, n);
  const backMaterial = backingMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide }), BACKING);
  const backMesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(back, backMaterial);
  backMesh.frustumCulled = false;
  group.add(backMesh);

  // The stitches: a V each, as wide as the stitch is from its neighbours and as tall as it is from what it is worked into.
  const vGeometry = stitchGeometry();
  const vMaterial = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  shadowInside(vMaterial);
  const stitches = new THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>(vGeometry, vMaterial, n);
  (stitches.instanceMatrix.array as Float32Array).set(built.matrices);
  stitches.instanceColor = colours;
  stitches.instanceMatrix.needsUpdate = true;
  stitches.frustumCulled = false;
  group.add(stitches);

  // Lit, or unlit for reading stitches back from a picture: those made when first asked for, the backing's first, so
  // that it is drawn first, as it is lit.
  const lit: THREE.Material[] = [backMaterial, vMaterial];
  let unlit: THREE.Material[] | undefined;
  const light = (on: boolean) => {
    [backMesh.material, stitches.material] = on ? lit : (unlit ??= [backingMaterial(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), 1), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })]);
  };

  // The colours: each stitch's, in the kernel (kernel/src/paint.rs), a purl's shaded; the backing's, its stitch's,
  // darker, on the GPU. So a frame works out and sends three numbers a stitch.
  const painter = kernel.colourPainter(k.purl);
  const paint = (from: Parameters<typeof painter.colour>[0]) => {
    painter.colour(from, colours.array as Float32Array);
    colours.needsUpdate = true;
    light(true);
  };
  const colour = (rgb: Float32Array, options?: { asGiven?: boolean }) => {
    if (!options?.asGiven) return paint({ rgb });
    (colours.array as Float32Array).set(rgb.subarray(0, 3 * n));
    colours.needsUpdate = true;
    light(false);
  };
  const yarns = (yarnOf: Uint8Array, palette: ArrayLike<number>) => paint({ yarns: yarnOf, palette });

  const dispose = () => {
    painter.free();
    back.dispose();
    vGeometry.dispose();
    for (const material of [...lit, ...(unlit ?? [])]) material.dispose();
    stitches.dispose();
  };
  return { group, colour, yarns, dispose };
};

/** A body the jumpers were settled on, as public/bodies has it (see experiments/settle/bodies.run.ts): in centimetres. */
export interface BodyMesh {
  positions: Float32Array;
  triangles: Uint16Array;
}

const bodies = new Map<string, Promise<BodyMesh | undefined>>();
export const loadBody = (size: string): Promise<BodyMesh | undefined> => {
  let one = bodies.get(size);
  if (!one) {
    one = fetch(shapeAt(`bodies/${size}.bin`))
      .then((r) => (r.ok ? r.arrayBuffer() : undefined))
      .then((buffer) => {
        if (!buffer) return undefined;
        const [nv, nt] = new Uint32Array(buffer, 0, 2);
        const positionBytes = Math.ceil((nv * 6) / 4) * 4;
        return { positions: Float32Array.from(new Int16Array(buffer, 8, nv * 3), (q) => q / 10), triangles: new Uint16Array(buffer, 8 + positionBytes, nt * 3) };
      })
      .catch(() => undefined);
    bodies.set(size, one);
  }
  return one;
};

/** How far inside its skin the body is drawn, in cm: the settle kept the stitches' middles off the skin, but the stitches are drawn with thickness, and where the jumper is tight the skin showed through in pale patches. */
const UNDER = 0.5;

/** The body, in the knitting's units. */
export const bodyMesh = (body: BodyMesh, cmPerUnit: number): THREE.Mesh => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(body.positions), 3));
  geometry.setIndex(new THREE.BufferAttribute(body.triangles, 1));
  geometry.computeVertexNormals();
  const p = geometry.attributes.position.array as Float32Array;
  const nrm = geometry.attributes.normal.array as Float32Array;
  // Not the head, whose lips and eyelids it pinched: from all of it at the notch of the neck to none 6cm above.
  for (let v = 0; v < p.length; v += 3) {
    const under = UNDER * Math.max(0, Math.min(1, (6 - p[v + 1]) / 6));
    for (let a = 0; a < 3; a++) p[v + a] = (p[v + a] - nrm[v + a] * under) / cmPerUnit;
  }
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: "#d8d1c6", roughness: 0.78, metalness: 0 }));
};
