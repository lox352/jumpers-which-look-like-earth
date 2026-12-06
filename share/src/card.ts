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
 * shade, coded straight to a JPEG. The kernel (kernel/card.c, kernel/jpeg.c)
 * does both, in WebAssembly; this lays out its memory and calls it.
 */
import type { Design } from "./design";

/** The kernel's exports: see kernel/card.c and kernel/jpeg.c. Every pointer is an offset into its memory. */
export interface Kernel {
  memory: WebAssembly.Memory;
  init(): void;
  jpegInit(): void;
  heapBase(): number;
  dye(dir: number, n: number, m: number, cells: number, out: number): void;
  ribs(yarns: number, runs: number, nruns: number, holeYarns: number, holeGroups: number, h: number, alone: number, counts: number, hole: number): void;
  twoARound(yarns: number, first: number, R: number, counts: number, ground: number, figure: number): void;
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
 * The kernel's memory: what every card uses, copied in once as the Worker
 * starts; the shapes of the last few cards, each with its map, kept in
 * slots of the largest's size; and, above them all, room for the card being
 * drawn.
 */
export class Space {
  top: number;
  constructor(readonly k: Kernel) {
    this.top = align(k.heapBase());
  }
  /** Room for `bytes` above what is kept: its offset. */
  take(bytes: number): number {
    const at = align(this.top);
    this.top = at + bytes;
    this.fit(this.top);
    return at;
  }
  /** The memory grown to reach `end`. */
  fit(end: number) {
    const need = end - this.k.memory.buffer.byteLength;
    if (need > 0) this.k.memory.grow(Math.ceil(need / 65536));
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
 * part starts. Each stitch's direction on the Earth, x, y and z each in
 * turn, and the ribs' holes'; where each round starts, and the ribs as runs
 * of stitches; then the MCUs the jumper or the stripe is in, the size of
 * each one's table of stitches, the tables, and each MCU's 256 pixels.
 */
export interface ShapeAt {
  n: number;
  h: number;
  rounds: number;
  runs: number;
  m: number;
  dir: number;
  hdir: number;
  first: number;
  run: number;
  hgroup: number;
  alone: number;
  mcus: number;
  sizes: number;
  tables: number;
  pix: number;
}

const CARD = 0x31445243;

export const readShape = (mem: Uint8Array, at: number): ShapeAt => {
  const [magic, n, h, rounds, runs, m, t, g] = new Uint32Array(mem.buffer, at, 8);
  if (magic !== CARD) throw new Error("not a shape");
  const dir = at + 32;
  const hdir = dir + align(12 * n);
  const first = hdir + align(12 * h);
  const run = first + align(4 * (rounds + 1));
  const hgroup = run + align(12 * runs);
  const alone = hgroup + align(h);
  const mcus = alone + align(g);
  const sizes = mcus + align(2 * m);
  const tables = sizes + align(2 * m);
  return { n, h, rounds, runs, m, dir, hdir, first, run, hgroup, alone, mcus, sizes, tables, pix: tables + align(4 * t) };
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

/** Room above everything kept, for what one card needs while it is drawn: each part's offset. */
const roomFor = (space: Space, n: number, h: number, R: number) => {
  let at = align(space.top);
  const room = (bytes: number) => {
    const here = at;
    at = align(at + bytes);
    return here;
  };
  const parts = {
    m: room(72),
    yarns: room(n + 1),
    holeYarns: room(h),
    counts: room(64 * 4 * 8),
    hole: room(64 * 4 * 8),
    roundCounts: room(R * 16),
    ground: room(R),
    figure: room(R),
    base: room(8),
    rgb: room(256 * 3),
    pal: room(256 * 3 * 4),
    // The scan is never near this: the cards' are under 200 kB.
    out: room(OUT),
  };
  space.fit(at);
  return parts;
};
const OUT = 2 << 20;

/** Each stitch's yarn, and from them the card's scan: its length. */
const paint = (space: Space, c: Common, d: Pick<Design, "earth" | "yarns" | "twoARound">, s: ShapeAt, g: Ground): { scan: number; length: number } => {
  const k = space.k;
  const p = roomFor(space, s.n, s.h, s.rounds);
  let mem = space.bytes;
  new Float64Array(mem.buffer, p.m, 9).set(d.earth);
  k.dye(s.dir, s.n, p.m, g.cells, p.yarns);
  if (s.h) k.dye(s.hdir, s.h, p.m, g.cells, p.holeYarns);
  k.ribs(p.yarns, s.run, s.runs, p.holeYarns, s.hgroup, s.h, s.alone, p.counts, p.hole);
  if (d.twoARound) k.twoARound(p.yarns, s.first, s.rounds, p.roundCounts, p.ground, p.figure);
  mem = space.bytes;
  // The ground's pixels are a stitch past the last, of a yarn whose first colour is the palette's own first.
  mem[p.yarns + s.n] = 4;
  for (let y = 0; y < 4; y++) mem[p.base + y] = firstOf(c, y);
  mem[p.base + 4] = 0;
  mem.set(paletteOf(c, d.yarns), p.rgb);
  k.ycc(p.rgb, 256, p.pal);
  const length = k.encodeCard(s.mcus, s.m, c.mcuWide * c.mcuHigh, s.sizes, s.tables, s.pix, p.yarns, p.base, p.pal, g.ground, g.groundAt, p.out);
  if (length > OUT) throw new Error("the card overran its room");
  return { scan: p.out, length };
};

/**
 * A card drawn on a made-up jumper, for nothing but the kernel's code.
 * V8 first compiles WebAssembly quickly and runs it slowly, and compiles a
 * function well, in the background, only once it has run a while; done as
 * the Worker starts, the well-compiled code is ready by the time the first
 * card's shape has come from R2, and the first card is drawn as fast as
 * those after it. About a card's work, on half as many stitches.
 */
export const warmUp = (space: Space, c: Common, g: Ground) => {
  const n = 1 << 15;
  const h = 1024;
  const R = 256;
  const runs = 8;
  const m = 640;
  // Laid out as a shape's file is, where the card's own room will be: points spread over the sphere, each a stitch of
  // one of a few ribs or none, in rounds; pixels showing them in every shade.
  const at = align(space.top);
  const s: ShapeAt = { n, h, rounds: R, runs, m, dir: at, hdir: 0, first: 0, run: 0, hgroup: 0, alone: 0, mcus: 0, sizes: 0, tables: 0, pix: 0 };
  s.hdir = align(s.dir + 12 * n);
  s.first = align(s.hdir + 12 * h);
  s.run = align(s.first + 4 * (R + 1));
  s.hgroup = align(s.run + 12 * runs);
  s.alone = align(s.hgroup + h);
  s.mcus = align(s.alone + 64);
  s.sizes = align(s.mcus + 2 * m);
  s.tables = align(s.sizes + 2 * m);
  s.pix = align(s.tables + 4 * 64 * m);
  space.fit(s.pix + 512 * m);
  const buffer = space.k.memory.buffer;
  const dir = new Float32Array(buffer, s.dir, 3 * n);
  for (let i = 0; i < n; i++) {
    const z = 1 - (2 * i + 1) / n;
    const r = Math.sqrt(1 - z * z);
    const a = i * 2.399963;
    dir[i] = r * Math.cos(a);
    dir[n + i] = r * Math.sin(a);
    dir[2 * n + i] = z;
  }
  for (let axis = 0; axis < 3; axis++) new Float32Array(buffer, s.hdir + 4 * h * axis, h).set(dir.subarray(n * axis, n * axis + h));
  const first = new Uint32Array(buffer, s.first, R + 1);
  for (let r = 0; r <= R; r++) first[r] = (r * n) / R;
  new Uint32Array(buffer, s.run, 3 * runs).set(Array.from({ length: runs }, (_, k) => [k * 512, 512, k]).flat());
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < h; i++) bytes[s.hgroup + i] = i & 7;
  bytes.fill(0, s.alone, s.alone + 64);
  const mcus = new Uint16Array(buffer, s.mcus, m);
  for (let j = 0; j < m; j++) mcus[j] = j * 4;
  new Uint16Array(buffer, s.sizes, m).fill(64);
  const tables = new Uint32Array(buffer, s.tables, 64 * m);
  for (let i = 0; i < 64 * m; i++) tables[i] = (i * 7) % n;
  const pix = new Uint16Array(buffer, s.pix, 256 * m);
  for (let i = 0; i < 256 * m; i++) pix[i] = ((i >> 2) & 63) | (i % (c.L + c.E)) << 8;
  // Drawn above it all, as a card is above what is kept.
  const top = space.top;
  space.top = s.pix + 512 * m;
  try {
    paint(space, c, { earth: [0.8, -0.6, 0, 0.6, 0.8, 0, 0, 0, 1], yarns: ["#526b9b", "#515e36", "#f1f1e7", "#bba080"], twoARound: true }, s, g);
  } finally {
    space.top = top;
  }
};

/** The design's card, as a JPEG, drawn on its shape. Synchronous: nothing else can use the kernel's memory meanwhile. */
export const drawCard = (space: Space, c: Common, d: Design, shape: ShapeAt, g: Ground): Uint8Array => {
  const { scan, length } = paint(space, c, d, shape, g);
  const out = new Uint8Array(g.header.length + length + 2);
  out.set(g.header);
  out.set(space.bytes.subarray(scan, scan + length), g.header.length);
  out[out.length - 2] = 0xff;
  out[out.length - 1] = 0xd9;
  return out;
};
