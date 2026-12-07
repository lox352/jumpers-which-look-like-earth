// node share/deploy.mjs
//
// Deploys the link maker (npx wrangler deploy), then sets its routes in front of the site to fail open: were the
// Worker ever past the free plan's requests for a day, a design's address would go on to the site as if the Worker
// were not there - the page, without the design's preview - and not to Cloudflare's error page. wrangler.toml cannot
// say so, and each deploy sets the routes afresh, failing closed. Needs CLOUDFLARE_ACCOUNT_ID, and
// CLOUDFLARE_API_TOKEN with Workers Routes edit on the zone. The token is tried before anything is deployed, and the
// routes are read back after, so it never leaves them failing closed without saying so.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const fail = (why) => {
  console.error(`share/deploy.mjs: ${why}`);
  process.exit(1);
};
const here = new URL(".", import.meta.url);
const toml = readFileSync(new URL("wrangler.toml", here), "utf8");
// The Worker's own name - the first, before any [section]'s - and its routes in front of the site, with their zone.
const script = /^name = "([^"]+)"$/m.exec(toml)?.[1];
const routes = [...toml.matchAll(/\{ pattern = "([^"]+)", zone_name = "([^"]+)" \}/g)].map(([, pattern, zone]) => ({ pattern, zone }));
const zoneName = routes[0]?.zone;
if (!script || !zoneName || routes.some((r) => r.zone !== zoneName)) fail("wrangler.toml has no name, or no routes in one zone");
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) fail("needs CLOUDFLARE_API_TOKEN");

/** What the API answers, or a stop with Cloudflare's own errors. */
const api = async (path, init) => {
  const reply = await fetch(`https://api.cloudflare.com/client/v4${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } });
  const body = await reply.json().catch(() => ({ success: false, errors: [`${reply.status} ${reply.statusText}`] }));
  if (!body.success) fail(`${init?.method ?? "GET"} ${path}: ${JSON.stringify(body.errors)}`);
  return body.result;
};
const routesOf = async (zone) => (await api(`/zones/${zone}/workers/routes`)).filter((r) => r.script === script);

// Before deploying: the zone and its routes, which the token must see, so that a deploy is not left failing closed for want of them.
const [zone] = await api(`/zones?name=${zoneName}`);
if (!zone) fail(`the token cannot see the zone ${zoneName}`);
await routesOf(zone.id);
execFileSync("npx", ["wrangler", "deploy"], { cwd: here, stdio: "inherit", shell: process.platform === "win32" });
for (const route of await routesOf(zone.id))
  await api(`/zones/${zone.id}/workers/routes/${route.id}`, { method: "PUT", body: JSON.stringify({ pattern: route.pattern, script, request_limit_fail_open: true }) });
// Read back: each route wrangler.toml has, failing open.
const open = new Set((await routesOf(zone.id)).filter((r) => r.request_limit_fail_open).map((r) => r.pattern));
const shut = routes.map((r) => r.pattern).filter((pattern) => !open.has(pattern));
if (shut.length) fail(`not failing open: ${shut.join(", ")}`);
for (const { pattern } of routes) console.log(`${pattern}: fails open`);
