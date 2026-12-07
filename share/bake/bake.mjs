// node share/bake/bake.mjs <out dir> [shape key ...]
//
// Bakes every shape the link maker draws cards for (see share/README.md):
// each construction, size, neck and direction at the site's own tension,
// knitted and drawn by the site's code in a headless browser (bake.ts), into
// <out dir>/<shape key>/, and the card's ground and the globe's maps into
// <out dir>/shared/. A shape already baked is left as it is; name shapes to
// bake only those. pack.py packs what this writes.
import { createRequire } from "node:module";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const [out, ...only] = process.argv.slice(2);
if (!out) {
  console.error("node share/bake/bake.mjs <out dir> [shape key ...]");
  process.exit(1);
}

const server = await createServer({ root, logLevel: "error", server: { port: 5297, strictPort: false } });
await server.listen();
const site = server.resolvedUrls.local[0];
const { constructions, sizes, defaultTension } = await server.ssrLoadModule("/src/design/grade.ts");
const tension = `${defaultTension.stitchesPer10cm}x${defaultTension.roundsPer10cm}`;
const shapes = [];
for (const { id: construction } of constructions)
  for (const { id: size } of sizes)
    for (const neck of ["rib", "plain"])
      for (const direction of ["top-down", "bottom-up"]) shapes.push({ key: `${construction}-${size}-${tension}-${neck}-${direction}`, choice: { construction, size, neck, direction, tension: defaultTension } });
const todo = shapes.filter((s) => (only.length ? only.includes(s.key) : true) && !existsSync(join(out, s.key, "meta.json")));
console.log(`${shapes.length} shapes, ${todo.length} to bake, from ${site}`);

const put = (file, b64) => writeFileSync(file, Buffer.from(b64, "base64"));
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
let page;
const open = async () => {
  await page?.close();
  page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  page.on("pageerror", (e) => console.log("page:", String(e)));
  await page.goto(`${site}share/bake/index.html`);
  await page.waitForFunction(() => document.title === "bake ready", null, { timeout: 180_000 });
};
await open();

mkdirSync(join(out, "shared"), { recursive: true });
if (!existsSync(join(out, "shared", "ground.rgba"))) {
  const s = await page.evaluate(() => window.shared());
  for (const [k, v] of Object.entries(s.cells)) put(join(out, "shared", `cells-${k || "plain"}.bin`), v);
  put(join(out, "shared", "ground.rgba"), s.ground);
  console.log("ground drawn with", s.fonts.join(", "));
}

const failed = [];
let since = 0;
for (const { key, choice } of todo) {
  // A fresh page now and then: each bake leaves the page a little bigger.
  if (since++ === 6) {
    await open();
    since = 1;
  }
  const started = Date.now();
  let r;
  try {
    r = await page.evaluate((c) => window.bake(c), choice);
  } catch (e) {
    console.log(key, "FAILED", String(e).slice(0, 300));
    failed.push(key);
    await open();
    since = 0;
    continue;
  }
  const dir = join(out, key);
  mkdirSync(dir, { recursive: true });
  put(join(dir, "round.i32"), r.round);
  put(join(dir, "rib.i32"), r.rib);
  put(join(dir, "purl.u8"), r.purl);
  put(join(dir, "next.i32"), r.next);
  put(join(dir, "below.i32"), r.below);
  for (const [k, v] of Object.entries(r.dirs)) put(join(dir, `dir-${k}.f32`), v);
  for (const [k, h] of Object.entries(r.holes)) {
    put(join(dir, `holes-${k}.dir.f32`), h.dir);
    put(join(dir, `holes-${k}.group.i32`), h.group);
    put(join(dir, `holes-${k}.alone.u8`), h.alone);
  }
  for (const [k, v] of Object.entries(r.views)) {
    put(join(dir, `${k}.white.rgba`), v.white);
    put(join(dir, `${k}.black.rgba`), v.black);
    put(join(dir, `${k}.ids.u32`), v.ids);
  }
  // Last, so a shape half written is baked again.
  const holes = Object.fromEntries(Object.entries(r.holes).map(([k, h]) => [k, h.count]));
  writeFileSync(join(dir, "meta.json"), JSON.stringify({ key, choice, n: r.n, rounds: r.rounds, view: r.view, holes, times: r.times }, null, 1));
  console.log(key, "n", r.n, "rounds", r.rounds, `${((Date.now() - started) / 1000).toFixed(1)} s`);
}
// Which stitches touch which, for a shape baked before they were: only knitted, not drawn.
for (const { key, choice } of shapes) {
  const dir = join(out, key);
  if (!existsSync(join(dir, "meta.json")) || existsSync(join(dir, "below.i32"))) continue;
  const r = await page.evaluate((c) => window.links(c), choice);
  put(join(dir, "next.i32"), r.next);
  put(join(dir, "below.i32"), r.below);
  console.log(key, "links for", r.n);
}
if (failed.length) console.log("failed:", failed.join(" "));
await browser.close();
await server.close();
