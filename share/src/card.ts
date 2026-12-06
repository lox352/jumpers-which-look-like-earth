/*
 * A design's card, drawn from its link: the site's own card (src/ui/card),
 * the jumper from the front and the back, but coloured rather than drawn.
 *
 * Each of the 96 shapes - construction, size, neck and direction, at the
 * site's tension - was knitted and drawn by the site's own code ahead of
 * time (bake/), and packed (bake/pack.py), for each of its maps, into one
 * file: each stitch's direction on the Earth, and each pixel of its card
 * that the jumper covers: which stitch it shows, and how that stitch is lit
 * there, as one of a few dozen shades. So a card is the design's yarn for
 * each stitch - the Earth turned as the design turns it, read off the
 * globe's map as the site reads it, a rib one yarn all round, and two yarns
 * a round if the design has two - and each pixel its stitch's yarn in its
 * shade, coded straight to a JPEG. The kernel does both, in WebAssembly: the
 * site's own (kernel/ at the top), with the site's rules for each stitch's
 * yarn, built for the link maker with its JPEG (kernel/build.sh). This lays
 * out its memory and calls it.
 */
import type { Design } from "./design";

/** The kernel's exports: see kernel/src, built with its `card` feature. Every pointer is an offset into its memory. */
export interface Kernel {
  memory: WebAssembly.Memory;
  alloc(size: number): number;
  free(at: number, size: number): void;
  dye(dir: number, n: number, m: number, cells: number, out: number): void;
  oneYarnARibRuns(yarns: number, n: number, runs: number, nruns: number, out: number, holeYarns: number, holeGroups: number, h: number, alone: number, aloneN: number): void;
  twoARoundRuns(yarns: number, n: number, first: number, rounds: number, runs: number, nruns: number, steps: number, nsteps: number, out: number): void;
  ycc(rgb: number, n: number, pal: number): void;
  encodeCard(mcus: number, nmcus: number, total: number, sizes: number, tables: number, pix: number, yarns: number, base: number, pal: number, ground: number, groundAt: number, out: number): number;
}

/** What every card shares, as bake/encode.mjs wrote it to data/common.json. */
export interface Common {
  width: number;
  height: number;
  mcuWide: number;
  mcuHigh: number;
  /** The palette: the ground's B colours first, then the stripe's four yarns from `stripe`, then from `level` each yarn's L shades and E edges. */
  B: number;
  L: number;
  E: number;
  stripe: number;
  level: number;
  ground: number[];
  /** Each shade's light on a yarn, in linear RGB, and the little a black yarn still reflects. */
  shades: number[];
  K: number[];
  /** The light at the jumper's edge, the ground under it there, and how much of each edge pixel the jumper covers. */
  edgeLight: number[];
  edgeGround: number[];
  edgeAlpha: number[];
  /** A hash of everything packed: the shapes for these are kept under it. */
  version: string;
  shapes: string[];
  /** The largest shape's file for one map, in bytes. */
  largest: number;
}

const align = (at: number) => (at + 15) & ~15;

/**
 * The kernel's memory, as its own allocator hands it out: what every card
 * uses, copied in once as the Worker starts; the shapes of the last few
 * cards, each with its map, kept in slots of the largest's size; and, while
 * a card is drawn, room for it. The memory grows as it is taken, which
 * leaves any view of it before then empty: `bytes` is a fresh one.
 */
export class Space {
  constructor(readonly k: Kernel) {}
  /** Room for `bytes`: its offset. */
  take(bytes: number): number {
    return this.k.alloc(bytes);
  }
  /** Room taken, given back. */
  give(at: number, bytes: number) {
    this.k.free(at, bytes);
  }
  /** Bytes copied in for good: their offset. */
  keep(bytes: Uint8Array): number {
    const at = this.take(bytes.byteLength);
    this.bytes.set(bytes, at);
    return at;
  }
  get bytes() {
    return new Uint8Array(this.k.memory.buffer);
  }
}

/** The last few shapes kept in the kernel's memory, each in a slot of the largest's size; the least lately used goes first. */
export class Slots {
  private slots: { key: string; at: number; used: number }[] = [];
  private clock = 0;
  constructor(
    private space: Space,
    private size: number,
    private most: number,
  ) {}
  has(key: string): boolean {
    return this.slots.some((s) => s.key === key);
  }
  /** Where `key` is, copying `bytes` in for it if it is not there yet. */
  place(key: string, bytes: ArrayBuffer | undefined): number {
    const found = this.slots.find((s) => s.key === key);
    if (found) {
      found.used = ++this.clock;
      return found.at;
    }
    if (!bytes) throw new Error(`${key} is not kept`);
    if (bytes.byteLength > this.size) throw new Error(`${key} is larger than its slot`);
    let slot = this.slots.length < this.most ? undefined : this.slots.reduce((a, b) => (a.used <= b.used ? a : b));
    if (!slot) {
      slot = { key, at: this.space.take(this.size), used: 0 };
      this.slots.push(slot);
    }
    slot.key = key;
    slot.used = ++this.clock;
    this.space.bytes.set(new Uint8Array(bytes), slot.at);
    return slot.at;
  }
  get count() {
    return this.slots.length;
  }
}

/**
 * A shape for one of its maps, as pack.py packs it (<map>.card): where each
 * part starts. Each stitch's direction on the Earth, x, y and z, and the
 * ribs' holes'; where each round starts, the ribs as runs of stitches, and
 * the stitch each is worked into as runs of one step; each hole's rib, and
 * whether each rib's hole alone says its yarn; then the MCUs the jumper or
 * the stripe is in, the size of each one's table of stitches, the tables,
 * and each MCU's 256 pixels.
 */
export interface ShapeAt {
  n: number;
  h: number;
  rounds: number;
  runs: number;
  m: number;
  t: number;
  g: number;
  steps: number;
  dir: number;
  hdir: number;
  first: number;
  run: number;
  step: number;
  hgroup: number;
  alone: number;
  mcus: number;
  sizes: number;
  tables: number;
  pix: number;
  /** The whole file's length. */
  length: number;
}

/** The files' magic number: "CRD2", their layout. */
export const CARD = 0x32445243;
const HEAD = 48;

/** Where each part is, from the start of the file, for a shape of these sizes. */
export const shapeLayout = (c: Pick<ShapeAt, "n" | "h" | "rounds" | "runs" | "m" | "t" | "g" | "steps">, at = 0): ShapeAt => {
  const dir = at + HEAD;
  const hdir = dir + align(12 * c.n);
  const first = hdir + align(12 * c.h);
  const run = first + align(4 * (c.rounds + 1));
  const step = run + align(12 * c.runs);
  const hgroup = step + align(8 * c.steps);
  const alone = hgroup + align(c.h);
  const mcus = alone + align(c.g);
  const sizes = mcus + align(2 * c.m);
  const tables = sizes + align(2 * c.m);
  const pix = tables + align(4 * c.t);
  return { ...c, dir, hdir, first, run, step, hgroup, alone, mcus, sizes, tables, pix, length: pix + 512 * c.m - at };
};

/** The shape whose file is at `at` in the kernel's memory. */
export const readShape = (space: Space, at: number): ShapeAt => {
  const [magic, n, h, rounds, runs, m, t, g, steps] = new Uint32Array(space.k.memory.buffer, at, 9);
  if (magic !== CARD) throw new Error("not a shape, or one laid out another way");
  return shapeLayout({ n, h, rounds, runs, m, t, g, steps }, at);
};

const linear = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const encoded = (l: number) => Math.round(255 * (l <= 0 ? 0 : l >= 1 ? 1 : l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055));
const rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Yarn y's first colour in the palette: its shades, then its edges over the ground. */
const firstOf = (c: Common, y: number) => c.level + y * (c.L + c.E);

/** The design's palette, as RGB: the ground's, each yarn's own for the stripe, then each yarn in every shade, and at the jumper's edge over the ground. */
export const paletteOf = (c: Common, yarns: readonly string[]): Uint8Array => {
  const p = new Uint8Array(256 * 3);
  p.set(c.ground);
  yarns.forEach((hex, y) => {
    const rgb = rgbOf(hex);
    const a = rgb.map(linear);
    p.set(rgb, (c.stripe + y) * 3);
    const first = firstOf(c, y);
    for (let l = 0; l < c.L; l++) for (let ch = 0; ch < 3; ch++) p[(first + l) * 3 + ch] = encoded(a[ch] * c.shades[l * 3 + ch] + c.K[ch]);
    for (let e = 0; e < c.E; e++)
      for (let ch = 0; ch < 3; ch++) {
        const t = c.edgeAlpha[e];
        p[(first + c.L + e) * 3 + ch] = Math.round(t * encoded(a[ch] * c.edgeLight[ch] + c.K[ch]) + (1 - t) * c.edgeGround[ch]);
      }
  });
  return p;
};

/** What a card is drawn on: the globe's map the design asks for, and the ground coded ahead (see bake/encode.mjs), all in the kernel's memory. */
export interface Ground {
  cells: number;
  header: Uint8Array;
  ground: number;
  groundAt: number;
}

/** Each stitch's yarn, and from them the card as a JPEG. The room it needs is taken as it starts and given back as it ends. */
const paint = (space: Space, c: Common, d: Pick<Design, "earth" | "yarns" | "twoARound">, s: ShapeAt, g: Ground): Uint8Array => {
  const k = space.k;
  const sizes = { m: 72, yarns: s.n + 1, holeYarns: s.h, base: 8, rgb: 256 * 3, pal: 256 * 3 * 4, out: OUT };
  const p = Object.fromEntries(Object.entries(sizes).map(([part, bytes]) => [part, space.take(bytes)])) as Record<keyof typeof sizes, number>;
  try {
    new Float64Array(k.memory.buffer, p.m, 9).set(d.earth);
    k.dye(s.dir, s.n, p.m, g.cells, p.yarns);
    k.dye(s.hdir, s.h, p.m, g.cells, p.holeYarns);
    k.oneYarnARibRuns(p.yarns, s.n, s.run, s.runs, p.yarns, p.holeYarns, s.hgroup, s.h, s.alone, s.g);
    if (d.twoARound) k.twoARoundRuns(p.yarns, s.n, s.first, s.rounds, s.run, s.runs, s.step, s.steps, p.yarns);
    const mem = space.bytes;
    // The ground's pixels are a stitch past the last, of a yarn whose first colour is the palette's own first.
    mem[p.yarns + s.n] = 4;
    for (let y = 0; y < 4; y++) mem[p.base + y] = firstOf(c, y);
    mem[p.base + 4] = 0;
    mem.set(paletteOf(c, d.yarns), p.rgb);
    k.ycc(p.rgb, 256, p.pal);
    const length = k.encodeCard(s.mcus, s.m, c.mcuWide * c.mcuHigh, s.sizes, s.tables, s.pix, p.yarns, p.base, p.pal, g.ground, g.groundAt, p.out);
    if (length > OUT) throw new Error("the card overran its room");
    const jpeg = new Uint8Array(g.header.length + length + 2);
    jpeg.set(g.header);
    jpeg.set(space.bytes.subarray(p.out, p.out + length), g.header.length);
    jpeg[jpeg.length - 2] = 0xff;
    jpeg[jpeg.length - 1] = 0xd9;
    return jpeg;
  } finally {
    for (const [part, bytes] of Object.entries(sizes)) space.give(p[part as keyof typeof sizes], bytes);
  }
};
// The scan is never near this: the cards' are under 200 kB.
const OUT = 2 << 20;

/**
 * A card drawn on a made-up jumper, for nothing but the kernel's code.
 * V8 first compiles WebAssembly quickly and runs it slowly, and compiles a
 * function well, in the background, only once it has run a while; done as
 * the Worker starts, the well-compiled code is ready by the time the first
 * card's shape has come from R2, and the first card is drawn as fast as
 * those after it. About a card's work, on half as many stitches, in two
 * yarns a round, so that every part of the kernel a card uses has run.
 */
export const warmUp = (space: Space, c: Common, g: Ground) => {
  const n = 1 << 15;
  const R = 256;
  const s = shapeLayout({ n, h: 1024, rounds: R, runs: 8, m: 640, t: 64 * 640, g: 64, steps: 2 });
  // Laid out as a shape's file is: points spread over the sphere, each a stitch of one of a few ribs or none, in rounds,
  // each worked into the one a round before; pixels showing them in every shade.
  const at = space.take(s.length);
  try {
    const w = shapeLayout(s, at);
    const buffer = space.k.memory.buffer;
    const dir = new Float32Array(buffer, w.dir, 3 * n);
    for (let i = 0; i < n; i++) {
      const z = 1 - (2 * i + 1) / n;
      const r = Math.sqrt(1 - z * z);
      const a = i * 2.399963;
      dir[3 * i] = r * Math.cos(a);
      dir[3 * i + 1] = r * Math.sin(a);
      dir[3 * i + 2] = z;
    }
    new Float32Array(buffer, w.hdir, 3 * s.h).set(dir.subarray(0, 3 * s.h));
    new Uint32Array(buffer, w.first, R + 1).set(Array.from({ length: R + 1 }, (_, r) => (r * n) / R));
    new Uint32Array(buffer, w.run, 3 * s.runs).set(Array.from({ length: s.runs }, (_, k) => [k * 512, 512, k]).flat());
    new Int32Array(buffer, w.step, 2 * s.steps).set([0, 0, n / R, n / R]);
    const bytes = new Uint8Array(buffer);
    for (let i = 0; i < s.h; i++) bytes[w.hgroup + i] = i & 7;
    bytes.fill(0, w.alone, w.alone + s.g);
    new Uint16Array(buffer, w.mcus, s.m).set(Array.from({ length: s.m }, (_, j) => j * 4));
    new Uint16Array(buffer, w.sizes, s.m).fill(64);
    const tables = new Uint32Array(buffer, w.tables, s.t);
    for (let i = 0; i < s.t; i++) tables[i] = (i * 7) % n;
    const pix = new Uint16Array(buffer, w.pix, 256 * s.m);
    for (let i = 0; i < 256 * s.m; i++) pix[i] = ((i >> 2) & 63) | (i % (c.L + c.E)) << 8;
    paint(space, c, { earth: [0.8, -0.6, 0, 0.6, 0.8, 0, 0, 0, 1], yarns: ["#526b9b", "#515e36", "#f1f1e7", "#bba080"], twoARound: true }, w, g);
  } finally {
    space.give(at, s.length);
  }
};

/** The design's card, as a JPEG, drawn on its shape. Synchronous: nothing else can use the kernel's memory meanwhile. */
export const drawCard = (space: Space, c: Common, d: Design, shape: ShapeAt, g: Ground): Uint8Array => paint(space, c, d, shape, g);
