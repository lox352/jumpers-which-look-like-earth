/*
 * The link maker: links to designs that show the design wherever they are
 * posted.
 *
 * A design's address on the site is the design, after the / -
 * jumpers.whichlooklike.earth/raglan/m/28x32/... (src/ui/address.ts) - and
 * this answers those addresses (wrangler.toml's routes), in front of the
 * site: the site's own page, with the design's name, a line about it and its
 * card for its preview. The card, at share.whichlooklike.earth/card/<the
 * design>.jpg, is drawn from the address as it is asked for (see card), and
 * kept at the edge after. A link made here before, at
 * share.whichlooklike.earth/<the design>, is sent on to the design's address.
 * Nothing is stored for a link: the link is the design.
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
import { isDesignPath } from "../../src/design/constructions";
import { previewTags, withPreview } from "./parts";

interface Env {
  /** The site the designs are on, with no / at the end. */
  SITE: string;
  /** Its name, as a link's preview gives it. */
  NAME: string;
  /** The link maker's own address, where the cards are, with no / at the end. */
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

/**
 * A design's address on the site: the site's own page, as GitHub Pages has it
 * at the site's root - which none of the routes is - with the design's preview
 * in place of the site's. A person's browser opens the design from the
 * address; a program reading it for its preview finds the design's. A design
 * it cannot read for one is given the site's own. Should the site's page not
 * come, or this fail, the site answers instead, as it would without this: its
 * 404.html is its page too, though under GitHub's 404, which a program reading
 * the link for a preview may take for no page at all.
 */
const sitePage = async (request: Request, path: string, env: Env, ctx: ExecutionContext): Promise<Response> => {
  ctx.passThroughOnException();
  const site = await fetch(`${env.SITE}/`);
  if (!site.ok) return fetch(request);
  const page = await site.text();
  let tagged: string | undefined;
  try {
    // A design too long to read for its preview - its yarns named at length - is still the design: the site's own preview.
    const d = looksLikeDesign(path) ? readDesign(path) : undefined;
    tagged = d && withPreview(page, previewTags({ design: path, ...words(d), card: `${env.HERE}/card/${cardOf(d)}.jpg` }, { site: env.SITE, name: env.NAME }));
    if (d && !tagged) console.error({ preview: "the site's page has no place for one" });
  } catch (e) {
    console.error({ preview: path.slice(0, 200), failed: String(e) });
  }
  return new Response(request.method === "HEAD" ? null : (tagged ?? page), {
    // As long as the site's own page is kept: it names the site's scripts as built, which the next build replaces.
    headers: { ...HTML, "Cache-Control": site.headers.get("Cache-Control") ?? "max-age=600" },
  });
};

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Links are only read.", { status: 405, headers: { Allow: "GET, HEAD" } });
    const url = new URL(request.url);
    const path = url.pathname.slice(1);
    // On the site, only a design's address is this one's; anything else, the site's own, as if this were not there.
    if (url.origin === env.SITE) return isDesignPath(path) ? sitePage(request, path, env, ctx) : fetch(request);
    if (path === "robots.txt") return new Response("User-agent: *\nAllow: /\n", { headers: { "Content-Type": "text/plain; charset=utf-8" } });
    const asked = /^card\/(.+)\.jpg$/.exec(path);
    if (asked) return looksLikeDesign(asked[1]) ? card(request, asked[1], env, ctx) : Response.redirect(`${env.SITE}/card.jpg`, 302);
    // A link made here before: the design, at its address, which shows it wherever it is posted.
    if (isDesignPath(path)) return Response.redirect(`${env.SITE}/${path}`, 301);
    // The site's own icon, for what shows one beside a link's preview.
    if (/^favicon\.(ico|svg)$/.test(path)) return Response.redirect(`${env.SITE}/favicon.svg`, 301);
    return Response.redirect(`${env.SITE}/`, 302);
  },
};
