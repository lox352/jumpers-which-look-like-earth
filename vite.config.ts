import { defineConfig } from "vitest/config";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react-swc";

/**
 * The kernel's file (src/kernel/site.ts), preloaded by index.html: fetched alongside the page's script, not once the
 * script has run and asks for it, which would put a second wait before the page can start.
 */
const preloadKernel = (): Plugin => {
  let base = "./";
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

export default defineConfig({
  plugins: [react(), preloadKernel()],
  // Relative, so the same build works from the root of its own domain and from GitHub Pages' /jumpers-which-look-like-earth/ until the domain is ready.
  base: "./",
  worker: { format: "es" },
  // ES2022 for the kernel's top-level await (src/kernel/site.ts): every browser with the module workers the page needs has it.
  build: { chunkSizeWarningLimit: 900, target: "es2022" },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}", "share/*.test.ts"],
  },
});
