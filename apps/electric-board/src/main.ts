/**
 * Starts the Electric Effect Kanban board server on `PORT` (default 3002).
 */
import { createServer } from "node:http";
import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { makeRouterLayer } from "./App.ts";

const port = Number(process.env.PORT ?? 3002);

const ServerLive = Layer.mergeAll(
  HttpRouter.serve(makeRouterLayer()),
  Layer.effectDiscard(
    Effect.sync(() => console.log(`Electric Effect Board listening on http://localhost:${port}`)),
  ),
).pipe(Layer.provide(NodeHttpServer.layer(createServer, { port })));

NodeRuntime.runMain(Layer.launch(ServerLive));
