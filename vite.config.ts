import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";

export default defineConfig({
  plugins: [react()],
  // Relative, so the same build works from the root of its own domain and from GitHub Pages' /jumpers-which-look-like-earth/ until the domain is ready.
  base: "./",
  worker: { format: "es" },
  build: { chunkSizeWarningLimit: 900 },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}", "share/*.test.ts"],
  },
});
