import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect } from "effect";
import { fileURLToPath } from "node:url";
import { createAppBuild } from "../../../src/AppBuild.ts";

const app = createAppBuild({
  root: fileURLToPath(new URL("..", import.meta.url)),
  serverEntry: "src/main.ts",
});

/** One production build, as a promise (the browser tests' global setup). */
export const build = () => Effect.runPromise(app.build.pipe(Effect.provide(NodeServices.layer)));

NodeRuntime.runMain(
  app.runFromCli(import.meta.url, process.argv).pipe(Effect.provide(NodeServices.layer)),
);
