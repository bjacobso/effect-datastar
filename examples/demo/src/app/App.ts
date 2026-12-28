/**
 * App composition, shared by `main.ts` and the tests.
 */
import { Config, type Duration, Effect, Layer } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse, HttpStaticServer } from "effect/http";
import * as NodeMetrics from "../../../../src/NodeMetrics.ts";
import * as DistributedReactivity from "../../../../src/reactivity/DistributedReactivity.ts";
import * as SqliteBroadcast from "../../../../src/reactivity/SqliteBroadcast.ts";
import { Sessions } from "../auth/Auth.ts";
import { RequireSession } from "../auth/Middleware.ts";
import { ApiRoutes } from "./Api.ts";
import * as Db from "./Db.ts";
import { LoginRoutes } from "./Login.ts";
import { Resources } from "./Resources.ts";

const Protected = Layer.mergeAll(
  HttpRouter.add("GET", "/", HttpServerResponse.redirect("/users")),
  Resources.routes,
).pipe(Layer.provide(RequireSession.layer));

const MetricsRoutes: Layer.Layer<never, never, HttpRouter.HttpRouter> = Layer.unwrap(
  Effect.gen(function* () {
    const enabled = yield* Config.Boolean("METRICS").pipe(Config.withDefault(false));
    if (!enabled) return Layer.empty as Layer.Layer<never, never, HttpRouter.HttpRouter>;
    NodeMetrics.install();
    return HttpRouter.add(
      "GET",
      "/_metrics",
      Effect.map(HttpServerRequest.HttpServerRequest, (request) => {
        const gc = (globalThis as { gc?: () => void }).gc;
        if (request.url.includes("gc=1") && gc) gc();
        return HttpServerResponse.jsonUnsafe(NodeMetrics.snapshot());
      }),
    );
  }).pipe(Effect.orDie),
);

/** All routes. */
export const Routes = Layer.mergeAll(
  MetricsRoutes,
  Protected,
  LoginRoutes,
  ApiRoutes,
  HttpStaticServer.layer({ root: "public" }),
);

export const Infra = (db: {
  readonly filename: string;
  readonly seed?: boolean | "load";
  readonly pollInterval?: Duration.Input;
}) =>
  Layer.mergeAll(Resources.layer, Sessions.layer).pipe(
    Layer.provideMerge(DistributedReactivity.layer),
    Layer.provide(SqliteBroadcast.layer({ pollInterval: db.pollInterval })),
    Layer.provideMerge(Db.layer(db)),
  );
