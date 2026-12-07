import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { facing } from "../src/earth/rotation";
import common from "./data/common.json";
import * as card from "./src/card";

/*
 * The link maker's kernel (kernel/src, built with its `card` feature, as
 * kernel.wasm): its shortcut for each stitch's yarn - the globe on a cube's
 * faces, bake/pack.py's cube_of - against the site's own way of working it
 * out, dye, on the points where it could go wrong: where cells of two yarns
 * meet, on the edges of the cube's texels and faces, at its corners and the
 * poles, and anywhere, each with the Earth turned many ways. And a shape's
 * files laid out as card.ts reads them.
 */
const file = (name: string) => {
  const b = readFileSync(new URL(name, import.meta.url));
  return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
};
const k = new WebAssembly.Instance(new WebAssembly.Module(file("./kernel.wasm")), {}).exports as unknown as card.Kernel;
const space = new card.Space(k);
const W = 1080;
const H = 540;
const N = 256;
const MAPS = ["plain", "i", "x", "ix"].map((v) => ({ v, cells: file(`./data/cells-${v}.bin`), cube: file(`./data/cube-${v}.bin`) }));

let seed = 7;
const rand = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
const unit = (p: number[]) => {
  const l = Math.hypot(...p);
  return p.map((x) => x / l);
};
const anywhere = () => unit([rand() - 0.5, rand() - 0.5, rand() - 0.5]);

/** Turns of the Earth by rows, as a design's: none, quarter turns, two the site would give, and some at random. */
const turns = (): number[][] => {
  const random = Array.from({ length: 6 }, () => {
    const [w, x, y, z] = unit([rand() - 0.5, rand() - 0.5, rand() - 0.5, rand() - 0.5]);
    return [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
  });
  return [[1, 0, 0, 0, 1, 0, 0, 0, 1], [0, -1, 0, 1, 0, 0, 0, 0, 1], [0, 0, 1, 0, 1, 0, -1, 0, 0], facing(0, 15, 0), facing(-33.87, 151.21, 12.5), ...random];
};

/** The corners of cells that meet cells of another yarn: where the yarn under a point changes. */
const coasts = (cells: Uint8Array): number[][] => {
  const out: number[][] = [];
  for (let r = 0; r <= H; r++)
    for (let c = 0; c < W; c++) {
      let lo = 4;
      let hi = -1;
      for (const rr of [r - 1, r])
        for (const cc of [c - 1, c])
          if (rr >= 0 && rr < H) {
            const y = cells[rr * W + ((cc + W) % W)];
            lo = Math.min(lo, y);
            hi = Math.max(hi, y);
          }
      if (lo !== hi) {
        const th = (r * Math.PI) / H;
        const ph = -Math.PI + (c * Math.PI) / H;
        out.push([Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)]);
      }
    }
  return out;
};

/** Points on the edges of the cube map's texels - each face's own edges among them - on every face. */
const edges = (count: number): number[][] =>
  Array.from({ length: count }, (_, i) => {
    const face = Math.floor(rand() * 6);
    const axis = face >> 1;
    const edge = () => (2 * Math.floor(rand() * (N + 1))) / N - 1;
    const across = () => 2 * rand() - 1;
    // On an edge in u, in v, or both: a texel's corner.
    const [u, v] = i % 3 === 0 ? [edge(), across()] : i % 3 === 1 ? [across(), edge()] : [edge(), edge()];
    const p = [0, 0, 0];
    const [a, b] = [0, 1, 2].filter((j) => j !== axis);
    p[axis] = face & 1 ? -1 : 1;
    p[a] = u;
    p[b] = v;
    return unit(p);
  });

/** The axes, the poles among them, the cube's corners and the middles of its edges, and halfway between. */
const corners = (): number[][] => {
  const out: number[][] = [];
  const steps = [-1, -0.5, 0, 0.5, 1];
  for (const x of steps) for (const y of steps) for (const z of steps) if (x || y || z) out.push(unit([x, y, z]));
  return out;
};

/** Each point moved a little, by a millionth, a ten-thousandth and a third of a cell. */
const near = (points: number[][]): number[][] =>
  points.flatMap((p) => [1e-6, 1e-4, 2e-3].map((e) => unit(p.map((x) => x + e * (rand() - 0.5)))));

/**
 * The points' directions as a stitch's, x, y and z each in f32, such that m turns them to the points: the points
 * themselves are where the yarn could change, and their directions, rounded to f32, land each a hair to one side.
 */
const directions = (points: number[][], m: number[]): Float32Array => {
  const dir = new Float32Array(3 * points.length);
  points.forEach((p, i) => {
    for (let j = 0; j < 3; j++) dir[3 * i + j] = m[j] * p[0] + m[3 + j] * p[1] + m[6 + j] * p[2];
  });
  return dir;
};

/** How many of the points the shortcut cannot take from the cube map, as their texels have more than one yarn. */
const mixed = (points: number[][], cube: Uint8Array) =>
  points.filter((p) => {
    const a = p.map(Math.abs);
    const axis = a[0] >= a[1] && a[0] >= a[2] ? 0 : a[1] >= a[2] ? 1 : 2;
    const [u, v] = [0, 1, 2].filter((j) => j !== axis).map((j) => Math.max(0, Math.min(N - 1, Math.floor((p[j] / a[axis] + 1) * (N / 2)))));
    return cube[((2 * axis + (p[axis] < 0 ? 1 : 0)) * N + u) * N + v] === 0xff;
  }).length;

/** Room in the kernel for each part, by size; a view of each; and the room given back. */
const withRoom = <T>(sizes: Record<string, number>, run: (at: Record<string, number>) => T): T => {
  const at = Object.fromEntries(Object.entries(sizes).map(([part, bytes]) => [part, space.take(bytes)]));
  try {
    return run(at);
  } finally {
    for (const [part, bytes] of Object.entries(sizes)) space.give(at[part], bytes);
  }
};

/** The yarns dye gives the directions, and those the shortcut gives: each stitch's, and by runs of them with gaps between. */
const yarns = (dir: Float32Array, m: number[], cells: Uint8Array, cube: Uint8Array) => {
  const n = dir.length / 3;
  // Runs of 1 to 40 stitches, 0 to 3 apart, as many stitches in all.
  const runs: number[] = [];
  let first = 0;
  for (let left = n; left > 0; ) {
    const count = Math.min(left, 1 + Math.floor(rand() * 40));
    first += Math.floor(rand() * 4);
    runs.push(first, count);
    first += count;
    left -= count;
  }
  const spread = first;
  return withRoom({ dir: 12 * n, m: 72, cells: W * H, cube: 6 * N * N, runs: 4 * runs.length, dyed: n, cubed: n, ran: spread, ranCube: spread }, (at) => {
    const mem = space.bytes;
    mem.set(new Uint8Array(dir.buffer), at.dir);
    new Float64Array(k.memory.buffer, at.m, 9).set(m);
    mem.set(cells, at.cells);
    mem.set(cube, at.cube);
    new Uint32Array(k.memory.buffer, at.runs, runs.length).set(runs);
    mem.fill(0xee, at.ran, at.ran + spread);
    mem.fill(0xee, at.ranCube, at.ranCube + spread);
    k.dye(at.dir, n, at.m, at.cells, at.dyed);
    k.dyeCube(at.dir, n, at.m, at.cells, at.cube, at.cubed);
    k.dyeRuns(at.dir, at.runs, runs.length / 2, at.m, at.cells, at.ran);
    k.dyeRunsCube(at.dir, at.runs, runs.length / 2, at.m, at.cells, at.cube, at.ranCube);
    const view = (part: string, length: number) => space.bytes.slice(at[part], at[part] + length);
    // Each run's yarns, one after another: the stitches' own, read in turn.
    const inTurn = (out: Uint8Array) => {
      const got = new Uint8Array(n);
      for (let j = 0, i = 0; j < runs.length; j += 2, i += runs[j - 1]) got.set(out.subarray(runs[j], runs[j] + runs[j + 1]), i);
      return got;
    };
    const ran = view("ran", spread);
    const ranCube = view("ranCube", spread);
    return { dyed: view("dyed", n), cubed: view("cubed", n), ran, ranCube, ranInTurn: inTurn(ran), gapsLeft: ran.filter((y) => y === 0xee).length };
  });
};

const differences = (a: Uint8Array, b: Uint8Array) => a.reduce((d, y, i) => d + (y === b[i] ? 0 : 1), 0);

describe("the link maker's shortcut for each stitch's yarn", () => {
  it("gives dye's yarn wherever the yarn could change, and anywhere, for each of the globe's maps and every turn", () => {
    for (const { v, cells, cube } of MAPS) {
      // Every other corner where yarns meet, near them, the cube's edges and corners, and anywhere.
      const coast = coasts(cells).filter((_, i) => i % 2 === 0);
      const points = [...coast, ...near(coast), ...edges(8000), ...corners(), ...near(corners()), ...Array.from({ length: 8000 }, anywhere)];
      // Some by the shortcut and some worked out, so that both are held to dye.
      const hard = mixed(points, cube);
      expect(hard, v).toBeGreaterThan(points.length / 10);
      expect(hard, v).toBeLessThan(points.length * 0.9);
      for (const m of turns()) {
        // An odd count, so that the last few are past the last four.
        const dir = directions(points.slice(0, points.length | 1), m);
        const got = yarns(dir, m, cells, cube);
        expect(got.dyed.every((y) => y < 4)).toBe(true);
        expect(differences(got.cubed, got.dyed), v).toBe(0);
        expect(differences(got.ranCube, got.ran), v).toBe(0);
        expect(differences(got.ranInTurn, got.dyed), v).toBe(0);
        expect(got.gapsLeft).toBeGreaterThan(0);
      }
    }
  }, 60000);
});

describe("a shape's files", () => {
  const counts = { n: 1000, h: 7, rounds: 9, runs: 3, m: 5, t: 33, g: 2, steps: 4, w: 6, wn: 500, o: 5, on: 500 };
  const head = (magic: number, words: number[]) => new Uint32Array([magic, ...words, ...new Array(15 - words.length).fill(0)]);
  const shapeHead = head(card.CARD, [counts.n, counts.h, counts.rounds, counts.runs, counts.m, counts.t, counts.g, counts.steps, counts.w, counts.wn, counts.o, counts.on]);
  const restHead = head(card.REST, [counts.n, counts.rounds, counts.steps, counts.o, counts.on]);

  it("lay out each part after the last, on sixteen bytes, as card.ts reads them", () => {
    const s = card.shapeLayout(counts);
    const parts = [s.want, s.dir, s.hdir, s.run, s.hgroup, s.alone, s.mcus, s.sizes, s.tables, s.pix];
    expect(parts[0]).toBe(64);
    parts.forEach((at, i) => {
      expect(at % 16).toBe(0);
      if (i) expect(at).toBeGreaterThan(parts[i - 1]);
    });
    expect(s.dir - s.want).toBeGreaterThanOrEqual(8 * counts.w);
    expect(s.hdir - s.dir).toBeGreaterThanOrEqual(12 * counts.wn);
    expect(s.length).toBe(s.pix + 512 * counts.m);
    const r = card.restLayout(counts);
    expect([r.first, r.step, r.other, r.dir]).toEqual([64, 64 + 48, 64 + 48 + 32, 64 + 48 + 32 + 48]);
    expect(r.length).toBe(r.dir + 12 * counts.on);
    withRoom({ shape: s.length, rest: r.length }, (at) => {
      new Uint32Array(k.memory.buffer, at.shape, 16).set(shapeHead);
      new Uint32Array(k.memory.buffer, at.rest, 16).set(restHead);
      expect(card.readShape(space, at.shape)).toEqual(card.shapeLayout(counts, at.shape));
      const { n, rounds, steps, o, on } = counts;
      expect(card.readRest(space, at.rest, card.readShape(space, at.shape))).toEqual(card.restLayout({ n, rounds, steps, o, on }, at.rest));
    });
  });

  it("are refused when they are not a shape's, or not this shape's", () => {
    withRoom({ shape: 64, rest: 64, other: 64 }, (at) => {
      new Uint32Array(k.memory.buffer, at.shape, 16).set(shapeHead);
      new Uint32Array(k.memory.buffer, at.rest, 16).set(restHead);
      new Uint32Array(k.memory.buffer, at.other, 16).set(head(card.REST, [counts.n, counts.rounds + 1, counts.steps, counts.o, counts.on]));
      const shape = card.readShape(space, at.shape);
      expect(() => card.readShape(space, at.rest)).toThrow();
      expect(() => card.readRest(space, at.shape, shape)).toThrow();
      expect(() => card.readRest(space, at.other, shape)).toThrow();
    });
  });

  it("are drawn from: a made-up card, every part of the kernel it uses run", () => {
    const g = {
      cells: space.keep(MAPS[0].cells),
      cube: space.keep(MAPS[0].cube),
      header: file("./data/header.bin"),
      ground: space.keep(file("./data/ground.bin")),
      groundAt: space.keep(file("./data/ground.at")),
    };
    expect(() => card.warmUp(space, common as card.Common, g)).not.toThrow();
  });
});
