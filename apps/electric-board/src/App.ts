/**
 * HTTP app wiring for `apps/electric-board`.
 */
import { fileURLToPath } from "node:url";
import * as Session from "@effect-datastar/electric/Session.ts";
import { Effect, Layer } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { Reactivity } from "effect/reactivity";
import * as esbuild from "esbuild";
import { BOARD_CSS, Board, BoardCommandsLayer } from "./Board.ts";
import { BoardStore, type Card, DEFAULT_SEED, makeBoardStoreLayer } from "./BoardStore.ts";

const CLIENT_LEAVES_ENTRY = fileURLToPath(new URL("./client-leaves.ts", import.meta.url));
const CLIENT_LEAVES_URL = "/client-leaves.js";

let cachedClientLeavesJs: string | undefined = undefined;
const loadClientLeavesJs = (): string => {
  if (cachedClientLeavesJs === undefined) {
    const result = esbuild.buildSync({
      entryPoints: [CLIENT_LEAVES_ENTRY],
      bundle: true,
      format: "esm",
      platform: "browser",
      target: "es2022",
      write: false,
      minify: false,
    });
    const output = result.outputFiles[0];
    if (!output) {
      throw new Error("esbuild produced no output for client-leaves.ts");
    }
    cachedClientLeavesJs = output.text;
  }
  return cachedClientLeavesJs;
};

const injectClientLeavesScript = HttpRouter.middleware(
  (app) =>
    Effect.map(app, (response) => {
      const contentType = response.headers["content-type"] ?? "";
      if (!contentType.includes("text/html") || response.body._tag !== "Uint8Array") {
        return response;
      }
      const html = new TextDecoder().decode(response.body.body);
      if (html.includes(CLIENT_LEAVES_URL)) return response;
      const updated = html.replace(
        "</body>",
        `  <script type="module" src="${CLIENT_LEAVES_URL}"></script>\n</body>`,
      );
      return HttpServerResponse.text(updated, {
        status: response.status,
        headers: response.headers,
      });
    }),
  { global: true },
);

const ClientLeavesRoute = HttpRouter.add(
  "GET",
  CLIENT_LEAVES_URL,
  Effect.sync(() =>
    HttpServerResponse.text(loadClientLeavesJs(), {
      headers: {
        "content-type": "application/javascript; charset=utf-8",
        "cache-control": "no-cache",
      },
    }),
  ),
);

export interface AppOptions {
  readonly seed?: ReadonlyArray<Omit<Card, "id">> | undefined;
  readonly onManager?: ((manager: Session.SessionManager) => void) | undefined;
}

export const makeRouterLayer = (options?: AppOptions) => {
  const storeLayer = makeBoardStoreLayer(options?.seed ?? DEFAULT_SEED).pipe(
    Layer.provideMerge(Reactivity.layer),
  );
  const depsLayer = BoardCommandsLayer.pipe(Layer.provideMerge(storeLayer));

  const sessionLayer = Session.serve(Board, {
    path: "/",
    title: "Electric Effect Board",
    css: BOARD_CSS,
    props: Effect.gen(function* () {
      const store = yield* BoardStore;
      const initialCards = yield* store.list;
      return { initialCards };
    }),
    onManager: options?.onManager,
  }).pipe(Layer.provide(depsLayer));

  return Layer.mergeAll(sessionLayer, ClientLeavesRoute, injectClientLeavesScript);
};

export const makeAppLayer = (options?: AppOptions) =>
  HttpRouter.toWebHandler(makeRouterLayer(options));
