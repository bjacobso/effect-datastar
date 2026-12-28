import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/**/*.ts"],
  format: "esm",
  unbundle: true,
  dts: true,
  clean: true,
  fixedExtension: false,
  target: "es2023",
  tsconfig: "tsconfig.build.json",
  // The global stylesheet is consumed as a file by `AppBuild` (and by consumers' own bundlers).
  copy: [{ from: "src/ui/theme/global.css", to: "dist/ui/theme" }],
});
