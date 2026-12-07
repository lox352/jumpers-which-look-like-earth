import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";
import type { Connect, Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";
import { isDesignPath } from "./src/design/constructions";

/**
 * The kernel's file (src/kernel/site.ts), preloaded by index.html: fetched alongside the page's script, not once the
 * script has run and asks for it, which would put a second wait before the page can start.
 */
const preloadKernel = (): Plugin => {
  let base = "/";
  return {
    name: "preload-kernel",
    apply: "build",
    configResolved: (config) => {
      base = config.base;
    },
    transformIndexHtml: {
      order: "post",
      handler: (_html, { bundle }) => {
        const wasm = Object.values(bundle ?? {}).find((file) => file.type === "asset" && file.names.includes("kernel.wasm"));
        if (!wasm) throw new Error("the kernel's file is not in the build, to be preloaded");
        return [{ tag: "link", attrs: { rel: "preload", href: base + wasm.fileName, as: "fetch", type: "application/wasm", crossorigin: true }, injectTo: "head" }];
      },
    },
  };
};

/**
 * A design's address (src/ui/address.ts) is the site's own page. In front of the site, the link maker answers it, with
 * the design's preview (see share/). Built, the page is also 404.html, which GitHub Pages answers any address it has no
 * file for with, so a design's address opens the design without the link maker too; and run here, in development or
 * previewed, it is the page - which Vite's own fallback leaves out where the address's last part has a dot in it, as
 * a jumper knitted from the hem up's does.
 */
const designsAreTheSite = (): Plugin => {
  let out = "dist";
  const page: Connect.NextHandleFunction = (request, _response, next) => {
    if (isDesignPath((request.url ?? "").slice(1))) request.url = "/index.html";
    next();
  };
  return {
    name: "designs-are-the-site",
    configResolved: (config) => {
      out = resolve(config.root, config.build.outDir);
    },
    configureServer: (server) => {
      server.middlewares.use(page);
    },
    configurePreviewServer: (server) => {
      server.middlewares.use(page);
    },
    closeBundle: () => {
      // Only a build has a page to copy.
      if (existsSync(resolve(out, "index.html"))) copyFileSync(resolve(out, "index.html"), resolve(out, "404.html"));
    },
  };
};

/**
 * The shapes the page fetches from public/ by name - each jumper's surfaces as worn, and the bodies under them - as
 * one short hash of all of them. The page asks for each with it (shapeAt in src/ui/address.ts), so however long a
 * browser or Cloudflare keeps one, a new settle is fetched as soon as it is the site's, never an old one with it.
 */
const shapes = (): string => {
  const hash = createHash("sha256");
  for (const folder of ["worn", "bodies"]) {
    const at = new URL(`public/${folder}/`, import.meta.url);
    for (const name of readdirSync(at).sort()) hash.update(`${folder}/${name}\n`).update(readFileSync(new URL(name, at)));
  }
  return hash.digest("hex").slice(0, 12);
};

export default defineConfig({
  plugins: [react(), preloadKernel(), designsAreTheSite()],
  // From the root of its own domain: a design's address is a path (src/ui/address.ts), so what the page fetches is
  // found from the root, not from the design.
  base: "/",
  define: { __SHAPES__: JSON.stringify(shapes()) },
  worker: { format: "es" },
  // ES2022 for the kernel's top-level await (src/kernel/site.ts): every browser with the module workers the page needs has it.
  build: { chunkSizeWarningLimit: 900, target: "es2022" },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}", "share/*.test.ts"],
  },
});
