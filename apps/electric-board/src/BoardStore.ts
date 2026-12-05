/**
 * In-memory Kanban board store backed by Effect `Reactivity`.
 *
 * Every mutation invalidates `BOARD_KEY`, waking every live server-hosted
 * `effect/ui` `Board` session via its `Subscription`.
 */
import { Context, Data, Effect, Layer, Schema } from "effect";
import { Reactivity } from "effect/reactivity";

export const Column = Schema.Literals(["todo", "doing", "done"]);
export type Column = typeof Column.Type;
export const COLUMNS: ReadonlyArray<Column> = ["todo", "doing", "done"];

export const Priority = Schema.Literals(["low", "med", "high"]);
export type Priority = typeof Priority.Type;
export const PRIORITIES: ReadonlyArray<Priority> = ["low", "med", "high"];

export const Card = Schema.Struct({
  id: Schema.Number,
  title: Schema.String,
  column: Column,
  priority: Priority,
});
export type Card = typeof Card.Type;

export class BoardValidationError extends Data.TaggedError("BoardValidationError")<{
  readonly message: string;
}> {}

export const BOARD_KEY = ["electric-board"] as const;

export interface BoardStoreService {
  readonly list: Effect.Effect<ReadonlyArray<Card>>;
  readonly create: (input: {
    readonly title: string;
    readonly column: Column;
    readonly priority: Priority;
  }) => Effect.Effect<Card, BoardValidationError>;
  readonly move: (id: number, to: Column) => Effect.Effect<Card | undefined>;
  readonly remove: (id: number) => Effect.Effect<Card | undefined>;
}

export class BoardStore extends Context.Service<BoardStore, BoardStoreService>()(
  "@effect-datastar/electric-board/BoardStore",
) {}

export const DEFAULT_SEED: ReadonlyArray<Omit<Card, "id">> = [
  { title: "Build server-hosted effect/ui WireHost", column: "done", priority: "high" },
  { title: "Stream batched PatchOp frames over SSE", column: "doing", priority: "high" },
  { title: "Add incremental LiveCollection IVM", column: "todo", priority: "med" },
  { title: "Inspect live Model & dispatch typed Messages", column: "todo", priority: "low" },
];

export const makeBoardStoreLayer = (
  seed: ReadonlyArray<Omit<Card, "id">> = DEFAULT_SEED,
): Layer.Layer<BoardStore, never, Reactivity.Reactivity> =>
  Layer.effect(
    BoardStore,
    Effect.gen(function* () {
      const reactivity = yield* Reactivity.Reactivity;
      let nextId = 1;
      let cards: Array<Card> = seed.map((item) => ({ id: nextId++, ...item }));

      const list: Effect.Effect<ReadonlyArray<Card>> = Effect.sync(() => [...cards]);

      const create: BoardStoreService["create"] = ({ title, column, priority }) =>
        Effect.gen(function* () {
          const trimmed = title.trim();
          if (trimmed.length === 0) {
            return yield* new BoardValidationError({ message: "Card title is required." });
          }
          const card: Card = { id: nextId++, title: trimmed, column, priority };
          cards = [card, ...cards];
          yield* reactivity.invalidate(BOARD_KEY);
          return card;
        });

      const move: BoardStoreService["move"] = (id, to) =>
        Effect.gen(function* () {
          const idx = cards.findIndex((c) => c.id === id);
          if (idx === -1) return undefined;
          const existing = cards[idx]!;
          if (existing.column === to) return existing;
          const updated: Card = { ...existing, column: to };
          cards = [updated, ...cards.filter((c) => c.id !== id)];
          yield* reactivity.invalidate(BOARD_KEY);
          return updated;
        });

      const remove: BoardStoreService["remove"] = (id) =>
        Effect.gen(function* () {
          const existing = cards.find((c) => c.id === id);
          if (!existing) return undefined;
          cards = cards.filter((c) => c.id !== id);
          yield* reactivity.invalidate(BOARD_KEY);
          return existing;
        });

      return { list, create, move, remove };
    }),
  );
