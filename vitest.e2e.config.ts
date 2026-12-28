import { defineConfig } from "vitest/config";

/**
 * Browser tests for the examples (`pnpm test:e2e`). Each project builds its example once
 * (global setup); the tests then spawn the built server and drive it with Playwright Chromium.
 */
const project = (name: string) => ({
  test: {
    name,
    include: [`examples/${name}/test/e2e/**/*.test.ts`],
    globalSetup: [`examples/${name}/test/e2e/setup.ts`],
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});

export default defineConfig({
  test: { projects: [project("demo"), project("board")] },
});
