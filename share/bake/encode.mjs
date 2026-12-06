// node share/bake/encode.mjs <packed dir>
//
// What the link maker keeps in itself, from what pack.py packed, into
// share/data/ (see share/README.md): the palette's makings, the globe's
// four maps, and the card's ground coded ahead of time by the kernel's own
// encoder, MCU by MCU, with the JPEG's header. The version it gives them -
// a hash of everything packed - names where the shapes are kept, so a card
// is only ever drawn from the shapes packed with its palette.
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const [packed] = process.argv.slice(2);
if (!packed) {
  console.error("node share/bake/encode.mjs <packed dir>");
  process.exit(1);
}
const out = join(here, "../data");
mkdirSync(out, { recursive: true });

const common = JSON.parse(readFileSync(join(packed, "common.json"), "utf8"));
const { instance } = await WebAssembly.instantiate(readFileSync(join(here, "../kernel/card.wasm")));
const k = instance.exports;
k.init();
k.jpegInit();
const base = k.heapBase();
const mem = () => new Uint8Array(k.memory.buffer);
const pRgb = base, pPal = base + 1024, pIdx = base + 4096, pOut = base + 8192;

// The ground's colours are the palette's first, and the same in every card.
const rgb = new Uint8Array(256 * 3);
rgb.set(common.ground);
mem().set(rgb, pRgb);
k.ycc(pRgb, 256, pPal);

const ground = new Uint8Array(readFileSync(join(packed, "ground-mcu.idx")));
const { width: W, mcuWide: MW, mcuHigh: MH } = common;
const parts = [];
const at = new Uint32Array(MW * MH + 1);
let total = 0;
const idx = new Uint8Array(256);
for (let my = 0; my < MH; my++)
  for (let mx = 0; mx < MW; mx++) {
    for (let y = 0; y < 16; y++) idx.set(ground.subarray((my * 16 + y) * W + mx * 16, (my * 16 + y) * W + mx * 16 + 16), y * 16);
    mem().set(idx, pIdx);
    const n = k.encodeMcu(pIdx, pPal, pOut);
    parts.push(mem().slice(pOut, pOut + n));
    at[my * MW + mx] = total;
    total += n;
  }
at[MW * MH] = total;
writeFileSync(join(out, "ground.bin"), Buffer.concat(parts));
writeFileSync(join(out, "ground.at"), new Uint8Array(at.buffer));
const headerLength = k.header(pOut, common.width, common.height);
writeFileSync(join(out, "header.bin"), mem().slice(pOut, pOut + headerLength));

const maps = readdirSync(packed).filter((f) => /^cells-.*\.bin$/.test(f));
for (const f of maps) copyFileSync(join(packed, f), join(out, f));

// The version: everything packed, and the kernel that coded the ground.
const hash = createHash("sha256");
const shapes = readdirSync(packed).filter((f) => statSync(join(packed, f)).isDirectory()).sort();
let largest = 0;
for (const f of ["common.json", "ground-mcu.idx", ...maps.sort()]) hash.update(readFileSync(join(packed, f)));
for (const shape of shapes)
  for (const f of readdirSync(join(packed, shape)).sort()) {
    if (!f.endsWith(".card")) continue;
    const bytes = readFileSync(join(packed, shape, f));
    hash.update(`${shape}/${f}\n`).update(bytes);
    largest = Math.max(largest, bytes.length);
  }
hash.update(readFileSync(join(here, "../kernel/card.wasm")));
const version = hash.digest("hex").slice(0, 12);
writeFileSync(join(out, "common.json"), JSON.stringify({ ...common, version, shapes, largest }));
console.log(`${shapes.length} shapes, version ${version}; ground coded in ${total} bytes for ${MW * MH} MCUs; largest card ${largest} bytes`);
