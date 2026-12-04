import { defineConfig } from "vitest/config";

// The experiment's scripts run as tests, so they can import the site's TypeScript as it is.
export default defineConfig({
  test: { include: ["experiments/settle/**/*.run.ts"], testTimeout: 3_600_000, environment: "node" },
});
