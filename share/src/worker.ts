/*
 * The link maker, at share.whichlooklike.earth: links to designs that show
 * the design wherever they are posted.
 *
 * The site keeps a design after the # in its address, which a chat or a feed
 * reading a link for its preview never sees, so every link to the site
 * looks the same. A link here has the design after the / instead -
 * share.whichlooklike.earth/raglan/m/28x32/... - so this can read it: its
 * page has the design's name, a line about it and its card for the
 * preview, and sends a person on to the design on the site. The card, at
 * /card/<the design>.jpg, is drawn from the link as it is asked for (see
 * card), and kept at the edge after. Nothing is stored for a link: the
 * link is the design, as the site's own address is.
 */
import wasm from "../kernel.wasm";
import kernelBuilt from "../kernel.json";
import common from "../data/common.json";
import header from "../data/header.bin";
import ground from "../data/ground.bin";
import groundAt from "../data/ground.at";
import cellsPlain from "../data/cells-plain.bin";
import cellsI from "../data/cells-i.bin";
import cellsX from "../data/cells-x.bin";
import cellsIX from "../data/cells-ix.bin";
import cubePlain from "../data/cube-plain.bin";
import cubeI from "../data/cube-i.bin";
import cubeX from "../data/cube-x.bin";
import cubeIX from "../data/cube-ix.bin";
import { DRAWING, Slots, Space, drawCard, readRest, readShape, warmUp, type Common, type Kernel } from "./card";
import { cardOf, cellsOf, looksLikeDesign, mapOf, readDesign, shapeOf, words, type Design } from "./design";
import { isReader, linkPage } from "./parts";

interface Env {
  /** The site the designs are on, with no / at the end. */
  SITE: string;
  /** Its name, as a link's preview gives it. */
  NAME: string;
  /** Where the links are, with no / at the end. */
  HERE: string;
  /** The baked shapes, under earth/<version>/: see bake/. */
  SHAPES: R2Bucket;
  /** How many cards one visitor may have drawn a minute: see wrangler.toml. */
  DRAWING: RateLimit;
}

const c = common as Common;

// Made as the Worker starts: the kernel, and what every card uses copied into its memory: the globe's four maps, each also on a cube's faces.
const k = new WebAssembly.Instance(wasm, {}).exports as unknown as Kernel;
const space = new Space(k);
const u8 = (b: ArrayBuffer) => new Uint8Array(b);
const cells: Record<string, number> = { plain: space.keep(u8(cellsPlain)), i: space.keep(u8(cellsI)), x: space.keep(u8(cellsX)), ix: space.keep(u8(cellsIX)) };
const cubes: Record<string, number> = { plain: space.keep(u8(cubePlain)), i: space.keep(u8(cubeI)), x: space.keep(u8(cubeX)), ix: space.keep(u8(cubeIX)) };
// The ground coded ahead, MCU by MCU, and where each MCU's code starts.
const groundScan = space.keep(u8(ground));
const groundTable = space.keep(u8(groundAt));
const headerBytes = u8(header);
const grounds = (name: string) => ({ cells: cells[name], cube: cubes[name], header: headerBytes, ground: groundScan, groundAt: groundTable });
warmUp(space, c, grounds("plain"));
// The last few cards' shapes, each with its map, and the last few rests: a card on the same as one just drawn needs nothing fetched.
const shapes = new Slots(space, c.largest, 6);
const rests = new Slots(space, c.largestRest, 3);
let drawn = 0;

/** A part of a shape, with its map: null if it is in the kernel's memory, else its bytes, fetched, or undefined if it was not baked. */
const fetchPart = async (env: Env, slots: Slots, key: string): Promise<ArrayBuffer | null | undefined> => {
  if (slots.has(key)) return null;
  const object = await env.SHAPES.get(`earth/${c.version}/${key}`);
  return object ? object.arrayBuffer() : undefined;
};

/** The design's card, on its own shape, or on one like it if that was not baked. */
const draw = async (d: Design, env: Env): Promise<{ jpeg: Uint8Array; shape: string; fetched: number } | undefined> => {
  const map = mapOf(d);
  const like = [shapeOf(d), shapeOf({ ...d, size: "m" }), shapeOf(readDesign(""))];
  for (const shape of [...new Set(like)]) {
    const card = `${shape}/${map}.card`;
    const rest = `${shape}/${map}.rest`;
    // The shape, and its rest if the design has two yarns a round, fetched together; then both placed, and nothing
    // waits from there to the card's end, so nothing else uses the kernel's memory meanwhile. One kept as it was asked
    // for may have gone from its slot by the time the other has come, and is fetched after all.
    let parts: (ArrayBuffer | null | undefined)[];
    do parts = await Promise.all([fetchPart(env, shapes, card), d.twoARound ? fetchPart(env, rests, rest) : null]);
    while ((parts[0] === null && !shapes.has(card)) || (d.twoARound && parts[1] === null && !rests.has(rest)));
    const [shapeBytes, restBytes] = parts;
    if (shapeBytes === undefined || restBytes === undefined) continue;
    const s = readShape(space, shapes.place(card, shapeBytes ?? undefined));
    const r = d.twoARound ? readRest(space, rests.place(rest, restBytes ?? undefined), s) : undefined;
    const fetched = (shapeBytes?.byteLength ?? 0) + (restBytes?.byteLength ?? 0);
    return { jpeg: drawCard(space, c, d, s, r, grounds(cellsOf(d))), shape, fetched };
  }
  return undefined;
};

const HTML = { "Content-Type": "text/html; charset=utf-8" };

/** A link's card: from the edge's cache, or drawn and kept there. */
const card = async (request: Request, path: string, env: Env, ctx: ExecutionContext): Promise<Response> => {
  const d = readDesign(path);
  // One card for every link to the same jumper, kept under the shapes it was drawn from, the kernel that drew it and how card.ts drew it.
  const key = new Request(`${env.HERE}/card/${cardOf(d)}.jpg?v=${c.version}.${kernelBuilt.version}.${DRAWING}`);
  const cache = caches.default;
  const hit = await cache.match(key);
  if (hit) return request.method === "HEAD" ? new Response(null, hit) : hit;
  const generic = Response.redirect(`${env.SITE}/card.jpg`, 302);
  const { success } = await env.DRAWING.limit({ key: request.headers.get("CF-Connecting-IP") ?? "" });
  if (!success) return generic;
  let made;
  try {
    made = await draw(d, env);
  } catch (e) {
    console.error({ card: shapeOf(d), failed: String(e) });
  }
  console.log({ card: shapeOf(d), map: mapOf(d), two: d.twoARound, drawnOn: made?.shape, fetched: made?.fetched, first: drawn++ === 0, kept: shapes.count });
  if (!made) return generic;
  const response = new Response(made.jpeg, {
    headers: {
      "Content-Type": "image/jpeg",
      // A week where it is fetched; a year at the edge, where a new version of the shapes is a new key.
      "Cache-Control": "public, max-age=604800, s-maxage=31536000",
      "Access-Control-Allow-Origin": "*",
    },
  });
  ctx.waitUntil(cache.put(key, response.clone()));
  return request.method === "HEAD" ? new Response(null, response) : response;
};

/** A link's page: see linkPage. Only a person is sent on, so its answer is one thing to a program reading it for a preview and another to a person. */
const page = (request: Request, path: string, env: Env): Response => {
  const d = readDesign(path);
  const link = { design: path, ...words(d), card: `${env.HERE}/card/${cardOf(d)}.jpg` };
  const html = linkPage(link, { site: env.SITE, name: env.NAME, here: env.HERE }, !isReader(request.headers.get("User-Agent")));
  return new Response(request.method === "HEAD" ? null : html, {
    headers: { ...HTML, "Cache-Control": "public, max-age=3600", Vary: "User-Agent" },
  });
};

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Links are only read.", { status: 405, headers: { Allow: "GET, HEAD" } });
    const url = new URL(request.url);
    const path = url.pathname.slice(1);
    if (path === "robots.txt") return new Response("User-agent: *\nAllow: /\n", { headers: { "Content-Type": "text/plain; charset=utf-8" } });
    const asked = /^card\/(.+)\.jpg$/.exec(path);
    if (asked) return looksLikeDesign(asked[1]) ? card(request, asked[1], env, ctx) : Response.redirect(`${env.SITE}/card.jpg`, 302);
    if (looksLikeDesign(path)) return page(request, path, env);
    // The site's own icon, for what shows one beside a link's preview.
    if (/^favicon\.(ico|svg)$/.test(path)) return Response.redirect(`${env.SITE}/favicon.svg`, 301);
    // A design too long to read for its preview - its yarns named at length - is still the design: sent on to it.
    if (/^(round|fitted|raglan)\//.test(path)) return Response.redirect(`${env.SITE}/#${path}`, 302);
    return Response.redirect(`${env.SITE}/`, 302);
  },
};
