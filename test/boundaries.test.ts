/**
 * Layering inside the single `effect-datastar` package.
 *
 * `src/` has four areas, each published under its own subpath:
 *
 * | Area         | Directory          | May import                |
 * | ------------ | ------------------ | ------------------------- |
 * | `core`       | `src/*.ts`         | nothing else              |
 * | `reactivity` | `src/reactivity/`  | nothing else              |
 * | `ui`         | `src/ui/`          | `core`                    |
 * | `crud`       | `src/crud/`        | `core`, `reactivity`, `ui` |
 *
 * `src/AppBuild.ts` is build tooling: it only names the browser entry and stylesheet as
 * files, so it is checked like `core`. Nothing under `src/` may import from `examples/`
 * or `test/`, and `package.json`'s `exports` must match `scripts/exports.mjs`.
 *
 * Node itself is confined to `src/Node*.ts` (today `NodeMetrics`), which no other module
 * imports: everything else reaches the platform through Effect's services.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const SRC = path.join(REPO_ROOT, "src");

type Area = "core" | "reactivity" | "ui" | "crud";

const ALLOWED: Readonly<Record<Area, ReadonlySet<Area>>> = {
  core: new Set(["core"]),
  reactivity: new Set(["reactivity"]),
  ui: new Set(["ui", "core"]),
  crud: new Set(["crud", "core", "reactivity", "ui"]),
};

const collectSourceFiles = (dir: string): ReadonlyArray<string> => {
  const files: Array<string> = [];
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) walk(fullPath);
      else if (entry.isFile() && entry.name.endsWith(".ts")) files.push(fullPath);
    }
  };
  walk(dir);
  return files;
};

/** Strips comments, then returns every static, type-only, re-exported and dynamic import specifier. */
export const extractImportSpecifiers = (source: string): ReadonlyArray<string> => {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const specifiers: Array<string> = [];
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[^"';]*?\s+from\s+)?["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of code.matchAll(pattern)) specifiers.push(match[1]!);
  }
  return specifiers;
};

const areaOf = (file: string): Area | undefined => {
  const relative = path.relative(SRC, file);
  if (relative.startsWith("..")) return undefined;
  const [first, ...rest] = relative.split(path.sep);
  if (rest.length === 0) return "core";
  return first === "reactivity" || first === "ui" || first === "crud" ? first : undefined;
};

interface RelativeImport {
  readonly file: string;
  readonly specifier: string;
  readonly target: string;
}

const relativeImports = (): ReadonlyArray<RelativeImport> =>
  collectSourceFiles(SRC).flatMap((file) =>
    extractImportSpecifiers(readFileSync(file, "utf8"))
      .filter((specifier) => specifier.startsWith("."))
      .map((specifier) => ({
        file,
        specifier,
        target: path.resolve(path.dirname(file), specifier),
      })),
  );

const show = (file: string) => path.relative(REPO_ROOT, file);

describe("package layering", () => {
  it("finds the four areas", () => {
    const areas = new Set(collectSourceFiles(SRC).map(areaOf));
    expect(areas).toEqual(new Set(["core", "reactivity", "ui", "crud"]));
  });

  it("every relative import in src/ resolves to a file in src/", () => {
    const violations = relativeImports()
      .filter(({ target }) => areaOf(target) === undefined || !existsSync(target))
      .map(({ file, specifier }) => `${show(file)} imports ${specifier}`);
    expect(violations).toEqual([]);
  });

  it("each area imports only the areas below it", () => {
    const violations = relativeImports().flatMap(({ file, specifier, target }) => {
      const from = areaOf(file)!;
      const to = areaOf(target);
      return to !== undefined && !ALLOWED[from].has(to)
        ? [`${show(file)} (${from}) imports ${specifier} (${to})`]
        : [];
    });
    expect(violations).toEqual([]);
  });

  it("nothing imports a Node* module", () => {
    const violations = relativeImports()
      .filter(({ target }) => /^Node[A-Z]/.test(path.relative(SRC, target)))
      .map(({ file, specifier }) => `${show(file)} imports ${specifier}`);
    expect(violations).toEqual([]);
  });

  it("src/ never names the package itself or the examples", () => {
    const violations = collectSourceFiles(SRC).flatMap((file) =>
      extractImportSpecifiers(readFileSync(file, "utf8"))
        .filter(
          (specifier) =>
            specifier === "effect-datastar" || specifier.startsWith("effect-datastar/"),
        )
        .map((specifier) => `${show(file)} imports ${specifier}`),
    );
    expect(violations).toEqual([]);
  });

  it("only src/Node*.ts touches Node: no node: imports, process or Buffer elsewhere", () => {
    const violations = collectSourceFiles(SRC)
      .filter((file) => !/^Node[A-Z]/.test(path.relative(SRC, file)))
      .flatMap((file) => {
        const source = readFileSync(file, "utf8");
        const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
        const imports = extractImportSpecifiers(source).filter((specifier) =>
          specifier.startsWith("node:"),
        );
        // `process.env.NODE_ENV` is a bundler define, not a Node API.
        const globals = [
          ...code
            .replaceAll("process.env.NODE_ENV", "")
            .matchAll(/\b(?:process\.|Buffer\b|__dirname\b)/g),
        ].map((match) => match[0]);
        return [...imports, ...globals].map((found) => `${show(file)} uses ${found}`);
      });
    expect(violations).toEqual([]);
  });

  it("package.json exports match the public modules (pnpm exports)", () => {
    const file = path.join(REPO_ROOT, "package.json");
    const before = readFileSync(file, "utf8");
    execFileSync(process.execPath, [path.join(REPO_ROOT, "scripts/exports.mjs"), "--check"], {
      cwd: REPO_ROOT,
    });
    expect(readFileSync(file, "utf8")).toBe(before);
  });

  it("extractImportSpecifiers handles static, type, dynamic, and ignores commented imports", () => {
    const source = `
      import { a } from "./a.ts";
      import type { B } from "../b.ts";
      export * as C from "./c.ts";
      import "./side-effect.ts";
      const d = () => import("./d.ts");
      // import { no } from "./commented.ts";
      /* import { nope } from "./block.ts"; */
    `;
    expect(extractImportSpecifiers(source)).toEqual([
      "./a.ts",
      "../b.ts",
      "./c.ts",
      "./side-effect.ts",
      "./d.ts",
    ]);
  });
});
