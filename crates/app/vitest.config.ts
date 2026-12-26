import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "jsdom",
    // Property tests take about a second alone and several under a full parallel run.
    testTimeout: 20_000,
    setupFiles: ["./src/test-setup.ts"],
  },
});
