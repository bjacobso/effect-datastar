import stylex from "@stylexjs/unplugin/vite";
import { defineConfig } from "vitest/config";

/** Unit and in-process HTTP tests for the library and the examples. Browser tests: `pnpm test:e2e`. */
export default defineConfig({
  // Compiles StyleX in the code under test: `stylex.create` throws if it runs uncompiled.
  // Only class names matter here; the CSS comes from an app build.
  plugins: [stylex({ devMode: "css-only" })],
  test: {
    include: ["test/**/*.test.ts", "examples/*/test/**/*.test.ts"],
    exclude: ["examples/*/test/e2e/**"],
  },
});
