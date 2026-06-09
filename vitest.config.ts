import { defineConfig } from "vitest/config";

/**
 * Root Vitest config. Tests live in each package's `tests/` folder and import
 * from that package's `src/` directly (no build step needed to run tests).
 */
export default defineConfig({
  test: {
    include: ["packages/*/tests/**/*.test.ts"],
    environment: "node",
  },
});
