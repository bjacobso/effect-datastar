import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "electric-board",
    include: ["test/**/*.test.ts"],
    exclude: ["test/e2e/**"],
  },
});
