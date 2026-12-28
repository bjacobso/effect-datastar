/**
 * esbuild + StyleX + islands build helper for apps built on `effect-datastar/ui` and
 * `effect-datastar/crud`. Needs the optional peer dependencies `esbuild` and
 * `@stylexjs/unplugin`.
 *
 * It touches the file system and spawns the server only through Effect's platform services
 * (`FileSystem`, `Path`, `ChildProcessSpawner`), so the caller picks the platform:
 *
 * ```ts
 * import { NodeRuntime, NodeServices } from "@effect/platform-node"
 *
 * const app = createAppBuild({ root, serverEntry: "src/main.ts" })
 * NodeRuntime.runMain(
 *   app.runFromCli(import.meta.url, process.argv).pipe(Effect.provide(NodeServices.layer))
 * )
 * ```
 *
 * Produces:
 * - `<outDir>/server.js`: the server bundle (third-party dependencies stay external;
 *   `effect-datastar` itself is bundled so its StyleX is compiled with the app's).
 * - `<publicDir>/build/islands.js`: the browser islands loader, plus
 *   `<publicDir>/build/chunks/` for on-demand island chunks.
 * - `<publicDir>/build/app.css`: global CSS plus every StyleX rule collected across
 *   both the server and browser builds (both run in one process so StyleX's unplugin
 *   shares a single rule store).
 * - `<publicDir>/datastar.js`: copied from `effect-datastar/client/datastar.js`.
 */
import stylex from "@stylexjs/unplugin/esbuild";
import { Data, Effect, Exit, FileSystem, Path, type PlatformError, Scope } from "effect";
import { ChildProcess, type ChildProcessSpawner } from "effect/process";
import * as esbuild from "esbuild";

export interface AppBuildOptions {
  /** Absolute path to the app directory. */
  readonly root: string;
  /** Server entry point relative to `root` (e.g. `"src/main.ts"`). */
  readonly serverEntry: string;
  /** Server output directory relative to `root`. Defaults to `"dist"`. */
  readonly outDir?: string;
  /** Public static assets directory relative to `root`. Defaults to `"public"`. */
  readonly publicDir?: string;
  /** Browser islands entry point. Defaults to `effect-datastar/ui/islands/client`. */
  readonly clientEntry?: string;
  /** Global CSS entry point. Defaults to `effect-datastar/ui/theme/global.css`. */
  readonly cssEntry?: string;
  /** The command that runs the built server in watch mode. Defaults to `"node"`. */
  readonly runtime?: string;
}

/** esbuild failed (its own messages were already logged). */
export class BuildError extends Data.TaggedError("BuildError")<{ readonly cause: unknown }> {}

export type AppBuildError = BuildError | PlatformError.PlatformError;

export interface AppBuild {
  /** One production build of the server, the islands bundle, the CSS, and `datastar.js`. */
  readonly build: Effect.Effect<void, AppBuildError, FileSystem.FileSystem | Path.Path>;
  /** Watch mode: rebuild on change and (re)start the server (`pnpm dev`). Runs until interrupted. */
  readonly watch: Effect.Effect<
    never,
    AppBuildError,
    FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
  >;
  /**
   * `build`, or `watch` with `--watch` in `argv`, when the calling script is the one being
   * executed (`argv[1]`); nothing when it was only imported.
   */
  readonly runFromCli: (
    scriptUrl: string,
    argv: ReadonlyArray<string>,
  ) => Effect.Effect<
    void,
    AppBuildError,
    FileSystem.FileSystem | Path.Path | ChildProcessSpawner.ChildProcessSpawner
  >;
}

/**
 * Leaves third-party packages external, but bundles `effect-datastar` (its StyleX has to be
 * compiled) and the small `@stylexjs/stylex` runtime: under a strict `node_modules` layout
 * (pnpm) only `effect-datastar` can resolve it, so an app that does not depend on it directly
 * would build and then fail to start.
 */
const externalDependencies: esbuild.Plugin = {
  name: "external-dependencies",
  setup: (b) =>
    b.onResolve({ filter: /^[^./]/ }, (args) =>
      args.path === "@stylexjs/stylex" ||
      args.path === "effect-datastar" ||
      args.path.startsWith("effect-datastar/")
        ? undefined
        : { path: args.path, external: true },
    ),
};

/**
 * This module's siblings, as shipped: `.ts` when run from the sources (this repository's
 * examples), `.js` from the published `dist/`.
 */
const sibling = (path: Path.Path, relative: string) => {
  const extension = import.meta.url.endsWith(".ts") ? ".ts" : ".js";
  return path.fromFileUrl(new URL(relative.replace(/\.ts$/, extension), import.meta.url));
};

const esbuildPromise = <A>(run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => new BuildError({ cause }) });

export const createAppBuild = (config: AppBuildOptions): AppBuild => {
  const settings = Effect.gen(function* () {
    const path = yield* Path.Path;
    const root = path.resolve(config.root);
    const outDir = path.join(root, config.outDir ?? "dist");
    const publicDir = path.join(root, config.publicDir ?? "public");
    const publicBuildDir = path.join(publicDir, "build");
    const clientEntry =
      config.clientEntry ?? (yield* Effect.orDie(sibling(path, "./ui/islands/client.ts")));
    const cssEntry =
      config.cssEntry ?? (yield* Effect.orDie(sibling(path, "./ui/theme/global.css")));
    const datastarClient = yield* Effect.orDie(sibling(path, "../client/datastar.js"));

    const options = (dev: boolean) => {
      // `dev` adds readable class names. `treeshakeCompensation` keeps a bare import of each
      // `*.stylex.ts` file whose vars were inlined; without it esbuild never loads
      // tokens.stylex.ts, so its `defineVars` rules (the `--dw-*` values) never reach the CSS.
      const plugins = () => [stylex({ dev, useCSSLayers: false, treeshakeCompensation: true })];
      // Every path is absolute and `absWorkingDir` is left at the process's working directory:
      // the StyleX esbuild plugin resolves the CSS file it appends its rules to against
      // the working directory, so with `absWorkingDir: root` a build started from another
      // directory (a repository root, a test runner) would silently produce an `app.css`
      // without them.
      const common = {
        bundle: true,
        sourcemap: true,
        logLevel: "warning",
        metafile: true,
      } satisfies esbuild.BuildOptions;

      const server: esbuild.BuildOptions = {
        ...common,
        entryPoints: { server: path.resolve(root, config.serverEntry) },
        outdir: outDir,
        platform: "node",
        format: "esm",
        target: "node24",
        plugins: [externalDependencies, ...plugins()],
      };

      const client: esbuild.BuildOptions = {
        ...common,
        entryPoints: {
          islands: clientEntry,
          app: cssEntry,
        },
        outdir: publicBuildDir,
        platform: "browser",
        format: "esm",
        // `islands.js` is a small loader; each island (and the shared runtime) is a chunk it
        // imports on demand (`ui/islands/loaders.ts`).
        splitting: true,
        chunkNames: "chunks/[name]-[hash]",
        target: "es2023",
        minify: !dev,
        define: { "process.env.NODE_ENV": JSON.stringify(dev ? "development" : "production") },
        loader: { ".woff": "file", ".woff2": "file" },
        assetNames: "fonts/[name]-[hash]",
        // ui-sdk marks modules "use client" for React Server Components; meaningless here.
        logOverride: { "unsupported-directive": "silent" },
        plugins: plugins(),
      };

      return { server, client };
    };

    return {
      root,
      publicDir,
      publicBuildDir,
      outDir,
      datastarClient,
      options,
      serverBundle: path.join(outDir, "server.js"),
      serverCss: path.join(outDir, "stylex.css"),
      publicDatastar: path.join(publicDir, "datastar.js"),
    };
  });

  /** The unplugin also writes the rules next to the server bundle; only `<publicDir>/build/app.css` is served. */
  const dropServerCss = (file: string) =>
    Effect.flatMap(FileSystem.FileSystem, (fs) => fs.remove(file, { force: true }));

  /** The Datastar client, served as `/datastar.js`. */
  const copyDatastar = (from: string, publicDir: string, to: string) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* fs.makeDirectory(publicDir, { recursive: true });
      yield* fs.copyFile(from, to);
    });

  const build: AppBuild["build"] = Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const s = yield* settings;
    yield* fs.remove(s.outDir, { recursive: true, force: true });
    yield* fs.remove(s.publicBuildDir, { recursive: true, force: true });
    const { server, client } = s.options(false);
    // Server first: the browser build writes app.css, with every rule collected so far.
    yield* esbuildPromise(() => esbuild.build(server));
    yield* esbuildPromise(() => esbuild.build(client));
    yield* dropServerCss(s.serverCss);
    yield* copyDatastar(s.datastarClient, s.publicDir, s.publicDatastar);
  });

  const watch: AppBuild["watch"] = Effect.scoped(
    Effect.gen(function* () {
      const s = yield* settings;
      const { server, client } = s.options(true);
      const context = yield* Effect.context<
        FileSystem.FileSystem | ChildProcessSpawner.ChildProcessSpawner
      >();

      // The running server lives in its own scope: closing it kills the process and waits
      // for it to exit, which lets it release the port before the next one starts.
      let running: Scope.Closeable | undefined;
      const stop = Effect.suspend(() => {
        const scope = running;
        running = undefined;
        return scope === undefined ? Effect.void : Scope.close(scope, Exit.void);
      });
      const restart = Effect.gen(function* () {
        yield* stop;
        const scope = yield* Scope.make();
        running = scope;
        yield* ChildProcess.make(
          config.runtime ?? "node",
          ["--enable-source-maps", s.serverBundle],
          { cwd: s.root, stdin: "inherit", stdout: "inherit", stderr: "inherit" },
        ).pipe(Scope.provide(scope));
      });
      yield* Effect.addFinalizer(() => stop);

      yield* copyDatastar(s.datastarClient, s.publicDir, s.publicDatastar);
      const contextOf = (options: esbuild.BuildOptions) =>
        Effect.acquireRelease(
          esbuildPromise(() => esbuild.context(options)),
          (ctx) => Effect.promise(() => ctx.dispose()),
        );
      const clientCtx = yield* contextOf(client);
      const serverCtx = yield* contextOf({
        ...server,
        plugins: [
          ...server.plugins!,
          {
            name: "restart",
            setup: (b) =>
              b.onEnd((result) => {
                if (result.errors.length > 0) return;
                // Regenerate app.css with the server's (possibly changed) rules, then restart.
                return Effect.runPromiseWith(context)(
                  Effect.promise(() => clientCtx.rebuild().catch(() => {})).pipe(
                    Effect.andThen(dropServerCss(s.serverCss)),
                    Effect.andThen(restart),
                    Effect.catchCause((cause) => Effect.logError("restart failed", cause)),
                  ),
                );
              }),
          },
        ],
      });
      yield* esbuildPromise(() => clientCtx.watch());
      yield* esbuildPromise(() => serverCtx.watch());
      return yield* Effect.never;
    }),
  );

  const runFromCli: AppBuild["runFromCli"] = (scriptUrl, argv) =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const entry = argv[1];
      const script = yield* Effect.orDie(path.fromFileUrl(new URL(scriptUrl)));
      if (!entry || path.resolve(entry) !== script) return;
      if (argv.includes("--watch")) yield* watch;
      else yield* build;
    });

  return { build, watch, runFromCli };
};
