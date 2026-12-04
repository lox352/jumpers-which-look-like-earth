import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";

export default defineConfig({
  plugins: [react()],
  // Served from its own domain, jumpers.whichlooklike.earth, so from the root.
  base: "/",
  worker: { format: "es" },
  build: { chunkSizeWarningLimit: 900 },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
