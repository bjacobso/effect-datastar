import { fileURLToPath } from "node:url";
import { createAppBuild } from "../../../src/AppBuild.ts";

const app = createAppBuild({
  root: fileURLToPath(new URL("..", import.meta.url)),
  serverEntry: "src/main.ts",
});

export const { build, watch } = app;

await app.runFromCli(import.meta.url);
