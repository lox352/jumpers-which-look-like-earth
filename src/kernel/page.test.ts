import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { knit, defaultTension, constructions } from "../design/grade";
import { fabricOf } from "../earth/fabric";
import { hangFor } from "../earth/meridians";
import { isFabric, worksInto } from "../knitting/pattern/Stitch";
import { dye, oneYarnARib, paintYarns, twoARound, yarnStats } from "../earth/dye";
import { ribHoles, ribsOf } from "../earth/ribs";
import { globe, globeWith } from "../earth/globe";
import { facing } from "../earth/rotation";
import { kernel } from "./site";

/*
 * The page's parts of the kernel (kernel/src/paint.rs and mesh.rs)
 * against the TypeScript and three.js they replaced, kept here as it was: the
 * same bytes, every one.
 */

let seed = 7;
const rand = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;

/** The counts, as the page's TypeScript worked them out. */
const statsAsItWas = (round: Int32Array, R: number, raw: Uint8Array, kept: Uint8Array) => {
  const seen = new Uint8Array(R);
  const rounds = new Uint8Array(R);
  for (let i = 0; i < raw.length; i++) {
    seen[round[i]] |= 1 << raw[i];
    rounds[round[i]] = 1;
  }
  let many = 0;
  let total = 0;
  for (let r = 0; r < R; r++) {
    if (!rounds[r]) continue;
    total++;
    let bits = seen[r];
    let k = 0;
    while (bits) {
      k += bits & 1;
      bits >>= 1;
    }
    if (k > 2) many++;
  }
  let changed = 0;
  for (let i = 0; i < raw.length; i++) if (kept[i] !== raw[i]) changed++;
  const counts = [0, 0, 0, 0];
  for (const y of kept) counts[y]++;
  return { rounds: total, manyYarnRounds: many, changed, counts };
};

describe("a frame's yarns", () => {
  it.each(constructions.map((c) => c.id))("are dye, each rib in one and two a round, with their counts, for the %s jumper", (construction) => {
    const { knitted } = knit({ construction, size: "m", tension: defaultTension });
    const { knitting } = knitted;
    const fabric = fabricOf(knitting, 10 / 28 / 2, hangFor(construction, "m"));
    const n = fabric.ids.length;
    const { rib } = ribsOf(knitting, fabric.index, n);
    const below = new Int32Array(n).fill(-1);
    knitting.stitches.forEach((s) => {
      const i = fabric.index[s.id];
      if (i === undefined || i < 0 || !isFabric(s)) return;
      const p = worksInto(s).find((q) => fabric.index[q] >= 0);
      if (p !== undefined) below[i] = fabric.index[p];
    });
    const holes = ribHoles(fabric, rib);
    const fixed = () => ({ dir: fabric.dir, rib, round: fabric.round, rounds: fabric.rounds, below, holes });
    const cells = globeWith(globe(), { iceCaps: true, newZealand: true });
    for (const earth of [facing(0, 15), facing(-30, 120, 40), facing(60, -60, -10)])
      for (const two of [false, true]) {
        const raw = oneYarnARib(dye(fabric, earth, cells), rib, undefined, { yarns: dye(holes, earth, cells), groups: holes.group, alone: holes.alone });
        const kept = two ? twoARound(fabric, raw, { below, rib }) : raw;
        const want = statsAsItWas(fabric.round, fabric.rounds, raw, kept);
        const got = paintYarns(fabric, fixed, earth, cells, two);
        expect(got.raw).toEqual(raw);
        expect(got.yarnOf).toEqual(kept);
        expect(got.stats).toEqual(want);
        expect(got.counts).toEqual(want.counts);
        expect(yarnStats(fabric, raw, kept)).toEqual(want);
      }
  });
});

describe("the counts", () => {
  it("leave out of the rounds a stitch in none they know of, as the TypeScript did", () => {
    const round = Int32Array.from([0, 0, 1, -1, 1, 7, 2, 2]);
    const raw = Uint8Array.from([0, 1, 2, 3, 0, 3, 1, 1]);
    const kept = Uint8Array.from([0, 1, 2, 3, 1, 3, 1, 0]);
    expect(yarnStats({ round, rounds: 3 }, raw, kept)).toEqual(statsAsItWas(round, 3, raw, kept));
  });
});

describe("a frame's colours", () => {
  it("are each yarn's, a purl's shaded, and the backing's from its stitch, darker", () => {
    const n = 2000;
    const corners = 6000;
    const purl = Uint8Array.from({ length: n }, () => (rand() < 0.3 ? 1 : 0));
    const owner = Int32Array.from({ length: corners }, () => Math.floor(rand() * n));
    const yarns = Uint8Array.from({ length: n }, () => Math.floor(rand() * 4));
    const painter = kernel.colourPainter(purl, owner);
    const palette = ["#526b9b", "#515e36", "#f1f1e7", "#bba080"].map((hex) => new THREE.Color(hex));
    // As the Stage and the mesh worked them out.
    const want = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const shade = purl[i] ? 0.5 : 1;
      want[i * 3] = palette[yarns[i]].r * shade;
      want[i * 3 + 1] = palette[yarns[i]].g * shade;
      want[i * 3 + 2] = palette[yarns[i]].b * shade;
    }
    const wantBacking = new Float32Array(corners * 3);
    for (let q = 0; q < corners; q++) for (let c = 0; c < 3; c++) wantBacking[q * 3 + c] = want[owner[q] * 3 + c] * 0.62;
    const colours = new Float32Array(n * 3);
    const backing = new Float32Array(corners * 3);
    painter.colour({ yarns, palette: palette.flatMap((c) => c.toArray()) }, colours, backing);
    expect(colours).toEqual(want);
    expect(backing).toEqual(wantBacking);
    // The same from a colour a stitch.
    const rgb = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) palette[yarns[i]].toArray(rgb, i * 3);
    colours.fill(0);
    backing.fill(0);
    painter.colour({ rgb }, colours, backing);
    expect(colours).toEqual(want);
    expect(backing).toEqual(wantBacking);
    // And as given, for reading stitches back from a picture: each stitch and the backing behind it exactly.
    const ids = Float32Array.from({ length: n * 3 }, () => Math.floor(rand() * 256) / 255);
    painter.colour({ rgb: ids, asGiven: true }, colours, backing);
    expect(colours).toEqual(ids);
    for (let q = 0; q < corners; q++) expect(backing.subarray(q * 3, q * 3 + 3)).toEqual(ids.subarray(owner[q] * 3, owner[q] * 3 + 3));
    painter.free();
  });
});

/** The knitting's mesh, as src/ui/knitting3d.ts built it with three.js. */
const meshAsItWas = (n: number, k: { at: Float32Array; across: Float32Array; up: Float32Array; next: Int32Array; below: Int32Array; purl: Uint8Array; roundHeight: number; cmPerUnit: number }) => {
  const P = k.at;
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
  const backAt = new Float32Array(vertices * 3);
  const backOwner = new Int32Array(vertices);
  const inset = 0.06 / k.cmPerUnit;
  let v = 0;
  for (let q = 0; q < quads.length; q += 4) {
    const [qa, qb, qc, qd] = [quads[q], quads[q + 1], quads[q + 2], quads[q + 3]];
    for (const s of [qa, qb, qc, qa, qc, qd]) {
      for (let c = 0; c < 3; c++) backAt[v * 3 + c] = P[s * 3 + c] - out[s * 3 + c] * inset;
      backOwner[v++] = qa;
    }
  }
  const back = new THREE.BufferGeometry();
  back.setAttribute("position", new THREE.BufferAttribute(backAt, 3));
  back.computeVertexNormals();
  const matrices = new Float32Array(16 * n);
  const m = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    const w = width[i] * (k.purl[i] ? 0.8 : 1);
    const h = height[i];
    const t = Math.min(width[i], height[i]);
    const [x, y, z] = [i * 3, i * 3 + 1, i * 3 + 2];
    m.set(along[x] * w, upright[x] * h, out[x] * t, P[x], along[y] * w, upright[y] * h, out[y] * t, P[y], along[z] * w, upright[z] * h, out[z] * t, P[z], 0, 0, 0, 1);
    m.toArray(matrices, i * 16);
  }
  return { matrices, backAt, backNormal: back.attributes.normal.array as Float32Array, backOwner };
};

describe("the knitting's mesh", () => {
  it("is what three.js made of it, matrices, backing and normals", () => {
    // Rounds of stitches round a wobbly tube, each worked into the one below; with stitches that have no way across or
    // up, quads too wide to draw, short rows, and purls.
    const rounds = 40;
    const across = 60;
    const n = rounds * across;
    const at = new Float32Array(3 * n);
    const acr = new Float32Array(3 * n);
    const up = new Float32Array(3 * n);
    const next = new Int32Array(n).fill(-1);
    const below = new Int32Array(n).fill(-1);
    const purl = new Uint8Array(n);
    for (let r = 0; r < rounds; r++)
      for (let c = 0; c < across; c++) {
        const i = r * across + c;
        const angle = (2 * Math.PI * c) / across;
        const radius = 10 + 2 * Math.sin(r / 5) + rand() * 0.3;
        at.set([radius * Math.cos(angle), r * 0.8 + rand() * 0.1, radius * Math.sin(angle)], 3 * i);
        acr.set([-Math.sin(angle) * 1.1, rand() * 0.05, Math.cos(angle) * 1.1], 3 * i);
        up.set([rand() * 0.1, 0.8, rand() * 0.1], 3 * i);
        if (rand() < 0.03) acr.fill(0, 3 * i, 3 * i + 3);
        if (rand() < 0.03) up.fill(0, 3 * i, 3 * i + 3);
        if (r > 0) below[i] = i - across;
        if (r === 0 || c < across - 1 || r % 7 !== 3) next[i] = r * across + ((c + 1) % across);
        purl[i] = r < 4 && c % 2 ? 1 : 0;
      }
    // A stitch worked into one far off: its quads are not drawn.
    below[20 * across + 5] = 2 * across + 30;
    const k = { at, across: acr, up, next, below, purl, roundHeight: 0.8, cmPerUnit: 0.18 };
    const want = meshAsItWas(n, k);
    const got = kernel.mesh(n, k);
    expect(got.backOwner).toEqual(want.backOwner);
    expect(got.backAt).toEqual(want.backAt);
    expect(got.backNormal).toEqual(want.backNormal);
    expect(got.matrices).toEqual(want.matrices);
  });
});
