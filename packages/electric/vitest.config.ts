import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { name: "electric", include: ["test/**/*.test.ts"] },
});
