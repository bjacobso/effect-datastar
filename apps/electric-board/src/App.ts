/**
 * HTTP app wiring for `apps/electric-board`.
 */
import * as Session from "@effect-datastar/electric/Session.ts"
import { Effect, Layer } from "effect"
import { Reactivity } from "effect/reactivity"
import { HttpRouter } from "effect/http"
import { BOARD_CSS, Board, BoardCommandsLayer } from "./Board.ts"
import { BoardStore, type Card, DEFAULT_SEED, makeBoardStoreLayer } from "./BoardStore.ts"

export interface AppOptions {
  readonly seed?: ReadonlyArray<Omit<Card, "id">> | undefined
  readonly onManager?: ((manager: Session.SessionManager) => void) | undefined
}

export const makeRouterLayer = (options?: AppOptions) => {
  const storeLayer = makeBoardStoreLayer(options?.seed ?? DEFAULT_SEED).pipe(
    Layer.provideMerge(Reactivity.layer)
  )
  const depsLayer = BoardCommandsLayer.pipe(Layer.provideMerge(storeLayer))

  return Session.serve(Board, {
    path: "/",
    title: "Electric Effect Board",
    css: BOARD_CSS,
    props: Effect.gen(function*() {
      const store = yield* BoardStore
      const initialCards = yield* store.list
      return { initialCards }
    }),
    onManager: options?.onManager
  }).pipe(Layer.provide(depsLayer))
}

export const makeAppLayer = (options?: AppOptions) =>
  HttpRouter.toWebHandler(makeRouterLayer(options))
