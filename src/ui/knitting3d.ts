import * as THREE from "three";
import type { Knitted } from "./knitted";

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

/** The inside of the jumper, seen through the neck, in shadow. */
const shadowInside = (material: THREE.Material) => {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n if (!gl_FrontFacing) diffuseColor.rgb *= 0.42;");
  };
};

export interface KnittingMesh {
  group: THREE.Group;
  /** Recolours every stitch: a colour each, three numbers a stitch, linear. */
  colour: (rgb: Float32Array) => void;
  dispose: () => void;
}

/** How much darker the backing is than its stitches. */
const BACKING = 0.62;

export const buildKnitting = (k: Knitted): KnittingMesh => {
  const group = new THREE.Group();
  const n = k.stitchCount;
  const P = k.at;

  // Each stitch's frame: along its round, up to what it is worked into squared to the round, and out of the fabric.
  const along = new Float32Array(n * 3);
  const upright = new Float32Array(n * 3);
  const out = new Float32Array(n * 3);
  const width = new Float32Array(n);
  const height = new Float32Array(n);
  const a = new THREE.Vector3();
  const u = new THREE.Vector3();
  const o = new THREE.Vector3();
  let lastUp = new THREE.Vector3(0, k.roundHeight, 0);
  for (let i = 0; i < n; i++) {
    a.set(k.across[i * 3], k.across[i * 3 + 1], k.across[i * 3 + 2]).multiplyScalar(0.5);
    u.set(k.up[i * 3], k.up[i * 3 + 1], k.up[i * 3 + 2]);
    if (u.lengthSq() < 1e-8) u.copy(lastUp);
    else lastUp = u.clone();
    if (a.lengthSq() < 1e-8) a.set(k.roundHeight, 0, 0);
    width[i] = a.length();
    height[i] = Math.min(u.length(), k.roundHeight * 1.8);
    o.crossVectors(a, u).normalize();
    a.normalize();
    u.crossVectors(o, a).normalize();
    along.set([a.x, a.y, a.z], i * 3);
    upright.set([u.x, u.y, u.z], i * 3);
    out.set([o.x, o.y, o.z], i * 3);
  }

  // The backing: a quad from each stitch to the next along its round, up to the stitches they were worked into.
  const quads: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = k.next[i];
    if (j < 0) continue;
    const [bi, bj] = [k.below[i], k.below[j]];
    if (bi < 0 || bj < 0) continue;
    const span = Math.hypot(P[bi * 3] - P[bj * 3], P[bi * 3 + 1] - P[bj * 3 + 1], P[bi * 3 + 2] - P[bj * 3 + 2]);
    if (span > 4 * Math.max(width[i], width[j])) continue;
    quads.push(i, j, bj, bi);
  }
  const vertices = (quads.length / 4) * 6;
  const backPositions = new Float32Array(vertices * 3);
  const backColours = new Float32Array(vertices * 3);
  const backOwner = new Int32Array(vertices);
  // Just behind the stitches, so they stand proud of it.
  const inset = 0.06 / k.cmPerUnit;
  let v = 0;
  for (let q = 0; q < quads.length; q += 4) {
    const [qa, qb, qc, qd] = [quads[q], quads[q + 1], quads[q + 2], quads[q + 3]];
    for (const s of [qa, qb, qc, qa, qc, qd]) {
      for (let c = 0; c < 3; c++) backPositions[v * 3 + c] = P[s * 3 + c] - out[s * 3 + c] * inset;
      backOwner[v++] = qa;
    }
  }
  const back = new THREE.BufferGeometry();
  back.setAttribute("position", new THREE.BufferAttribute(backPositions, 3));
  back.setAttribute("color", new THREE.BufferAttribute(backColours, 3));
  back.computeVertexNormals();
  const backMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide });
  shadowInside(backMaterial);
  const backMesh = new THREE.Mesh(back, backMaterial);
  backMesh.frustumCulled = false;
  group.add(backMesh);

  // The stitches: a V each, as wide as the stitch is from its neighbours and as tall as it is from what it is worked into.
  const vGeometry = stitchGeometry();
  const vMaterial = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  shadowInside(vMaterial);
  const stitches = new THREE.InstancedMesh(vGeometry, vMaterial, n);
  const m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    // A purl, in the ribs, a little narrower: the rib's knit stitches stand out from it, the backing showing between.
    const w = width[i] * (k.purl[i] ? 0.8 : 1);
    const h = height[i];
    const t = Math.min(width[i], height[i]);
    const [x, y, z] = [i * 3, i * 3 + 1, i * 3 + 2];
    m.set(
      along[x] * w, upright[x] * h, out[x] * t, P[x],
      along[y] * w, upright[y] * h, out[y] * t, P[y],
      along[z] * w, upright[z] * h, out[z] * t, P[z],
      0, 0, 0, 1,
    );
    stitches.setMatrixAt(i, m);
  }
  stitches.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(0.8), 3);
  stitches.instanceMatrix.needsUpdate = true;
  stitches.frustumCulled = false;
  group.add(stitches);

  const colour = (rgb: Float32Array) => {
    (stitches.instanceColor!.array as Float32Array).set(rgb.subarray(0, n * 3));
    stitches.instanceColor!.needsUpdate = true;
    for (let q = 0; q < vertices; q++) for (let c = 0; c < 3; c++) backColours[q * 3 + c] = rgb[backOwner[q] * 3 + c] * BACKING;
    back.attributes.color.needsUpdate = true;
  };

  const dispose = () => {
    back.dispose();
    backMaterial.dispose();
    vGeometry.dispose();
    vMaterial.dispose();
    stitches.dispose();
  };
  return { group, colour, dispose };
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
    one = fetch(new URL(`bodies/${size}.bin`, document.baseURI))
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
