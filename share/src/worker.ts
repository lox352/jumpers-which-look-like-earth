/*
 * The link maker, at share.whichlooklike.earth: links to designs that show
 * the design wherever they are posted.
 *
 * The site keeps a design after the # in its address, which a chat or a feed
 * reading a link for its preview never sees, so every link to the site
 * looks the same. Copy link on the designer draws the design's card - the
 * jumper from the front and the back (see src/ui/card) - and sends it here
 * with the design and a line about it; this keeps them and answers with a
 * link of its own. That link's page has the design's name, its line and its
 * card for the preview, and sends a person straight on to the design.
 *
 * Kept in D1 (see schema.sql), a card once only: a link is named by a hash
 * of all it holds, so nothing sent can change a link already made.
 */
import { CARD, LINK, jpegSize, linkId, linkPage, plainWords } from "./parts";
import { isDesign } from "./designs";

interface Env {
  DB: D1Database;
  /** The site the designs are on, with no / at the end. */
  SITE: string;
  /** Its name, as a link's preview gives it. */
  NAME: string;
  /** Where the links are, with no / at the end. */
  HERE: string;
  /** How many cards one visitor may send a minute: see wrangler.toml. */
  MAKING: RateLimit;
}

/** Cards come from the site, or from it running on this computer while it is worked on. */
const allowed = (origin: string | null, env: Env) =>
  origin !== null && (origin === env.SITE || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));

const answer = (body: string, status: number, origin: string | null, env: Env, type = "text/plain; charset=utf-8") =>
  new Response(body, {
    status,
    headers: {
      "Content-Type": type,
      "Cache-Control": "no-store",
      ...(allowed(origin, env) ? { "Access-Control-Allow-Origin": origin!, Vary: "Origin" } : {}),
    },
  });

/** A card sent to be kept: its design, the words under it, and the JPEG. */
const make = async (request: Request, env: Env): Promise<Response> => {
  const origin = request.headers.get("Origin");
  if (!allowed(origin, env)) return answer("Cards are made on the site.", 403, origin, env);
  const { success } = await env.MAKING.limit({ key: request.headers.get("CF-Connecting-IP") ?? "unknown" });
  if (!success) return answer("Too many cards at once: try again in a minute.", 429, origin, env);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return answer("Not a card.", 400, origin, env);
  }
  const design = form.get("design");
  const title = plainWords(form.get("title"), 90);
  const about = plainWords(form.get("about"), 320);
  const card = form.get("card");
  if (typeof design !== "string" || !isDesign(design) || !title || !about) return answer("Not a design.", 400, origin, env);
  if (!(card instanceof File) || card.size > CARD.most) return answer("Not a card.", 400, origin, env);
  const bytes = new Uint8Array(await card.arrayBuffer());
  const size = jpegSize(bytes);
  if (!size || size.width !== CARD.width || size.height !== CARD.height) return answer("Not a card.", 400, origin, env);
  const id = await linkId([design, title, about], bytes);
  await env.DB.prepare("INSERT OR IGNORE INTO cards (id, design, title, about, card, made) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
    .bind(id, design, title, about, bytes, Date.now())
    .run();
  return answer(JSON.stringify({ url: `${env.HERE}/${id}` }), 201, origin, env, "application/json");
};

const missing = (env: Env) =>
  new Response(`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=${env.SITE}/"><a href="${env.SITE}/">${env.NAME}</a>`, {
    status: 404,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=60" },
  });

/** A link's page: see linkPage. */
const page = async (id: string, env: Env): Promise<Response> => {
  const row = await env.DB.prepare("SELECT design, title, about FROM cards WHERE id = ?1").bind(id).first<{ design: string; title: string; about: string }>();
  if (!row) return missing(env);
  return new Response(linkPage({ id, ...row }, { site: env.SITE, name: env.NAME, here: env.HERE }), {
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  });
};

/** A link's card. It never changes, so it is kept as long as anything will keep it. */
const image = async (id: string, env: Env): Promise<Response> => {
  const row = await env.DB.prepare("SELECT card FROM cards WHERE id = ?1").bind(id).first<{ card: ArrayBuffer | number[] }>();
  if (!row) return new Response("No such card.", { status: 404, headers: { "Cache-Control": "public, max-age=60" } });
  const bytes = row.card instanceof ArrayBuffer ? row.card : Uint8Array.from(row.card).buffer;
  return new Response(bytes, {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable" },
  });
};

/** Answered from the edge's cache where it can be, and kept there after. */
const cached = async (request: Request, ctx: ExecutionContext, make: () => Promise<Response>): Promise<Response> => {
  if (request.method !== "GET") return make();
  const cache = caches.default;
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await make();
  if (response.ok) ctx.waitUntil(cache.put(request, response.clone()));
  return response;
};

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/cards") {
      const origin = request.headers.get("Origin");
      if (request.method === "OPTIONS") {
        if (!allowed(origin, env)) return new Response(null, { status: 403 });
        return new Response(null, {
          status: 204,
          headers: { "Access-Control-Allow-Origin": origin!, "Access-Control-Allow-Methods": "POST", "Access-Control-Max-Age": "86400", Vary: "Origin" },
        });
      }
      if (request.method === "POST") return make(request, env);
      return answer("Cards are sent here.", 405, origin, env);
    }
    const asked = /^\/([^/.]+)(\.jpg)?$/.exec(url.pathname);
    if (asked && LINK.test(asked[1]) && (request.method === "GET" || request.method === "HEAD")) {
      const id = asked[1];
      return cached(request, ctx, () => (asked[2] ? image(id, env) : page(id, env)));
    }
    return Response.redirect(`${env.SITE}/`, 302);
  },
};
