/**
 * Regenerates the `exports` map in package.json from the public modules under `src/`:
 * every PascalCase module and `index.ts` in `src/`, `src/reactivity/`, `src/ui/` and
 * `src/crud/`, plus the few lower-case entry points listed in `extra`.
 * Run with `pnpm exports` after adding or removing a public module. With `--check` it
 * writes nothing and exits 1 if package.json is out of date (`test/boundaries.test.ts`).
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const areas = ["", "reactivity", "ui", "crud"];
const extra = [
  "ui/islands/Island",
  "ui/islands/islands",
  "ui/islands/client",
  "ui/theme/themes",
  "ui/theme/tokens.stylex",
  "ui/theme/palette.stylex",
];

const entry = (subpath) => ({
  types: `./dist/${subpath}.d.ts`,
  import: `./dist/${subpath}.js`,
});

const exports = {};
for (const area of areas) {
  const prefix = area === "" ? "" : `${area}/`;
  exports[area === "" ? "." : `./${area}`] = entry(`${prefix}index`);
  const modules = readdirSync(`${root}src/${area}`)
    .filter((name) => /^[A-Z][A-Za-z0-9]*\.ts$/.test(name))
    .map((name) => name.slice(0, -3))
    .sort();
  for (const name of modules) exports[`./${prefix}${name}`] = entry(`${prefix}${name}`);
}
for (const subpath of extra) exports[`./${subpath}`] = entry(subpath);
exports["./ui/theme/global.css"] = "./dist/ui/theme/global.css";
exports["./client/datastar.js"] = "./client/datastar.js";
exports["./package.json"] = "./package.json";

const file = `${root}package.json`;
const pkg = JSON.parse(readFileSync(file, "utf8"));
if (process.argv.includes("--check")) {
  if (JSON.stringify(pkg.exports) !== JSON.stringify(exports)) {
    console.error("package.json exports are out of date: run `pnpm exports`");
    process.exit(1);
  }
} else {
  pkg.exports = exports;
  writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
  console.log(`wrote ${Object.keys(exports).length} exports`);
}
