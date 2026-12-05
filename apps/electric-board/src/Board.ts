/**
 * Electric Effect Kanban Board.
 *
 * One standard `effect/ui` `Html.component` that runs **on the server** via
 * `WireHost`:
 * - `Command.Service` calls `BoardStore` directly (no REST routes, no fetch).
 * - `Subscription` streams `Reactivity.stream(BOARD_KEY, store.list)` directly
 *   (every open tab stays in live sync automatically).
 * - `view` emits pure `effect/ui/html`; `WireHost` diffs it and streams minimal
 *   `PatchOp` frames over SSE to the ~3 KB `electric.js` applier.
 */
import { Effect, Layer, Schema, Stream } from "effect";
import { Reactivity } from "effect/reactivity";
import { Command, Component, Head, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { BOARD_KEY, BoardStore, Card, Column, COLUMNS, Priority } from "./BoardStore.ts";
import { PriorityPickerLeaf } from "./PriorityPicker.ts";

const COLUMN_LABEL: Record<Column, string> = {
  todo: "Todo",
  doing: "In Progress",
  done: "Done",
};

const NEXT_COLUMNS: Record<Column, ReadonlyArray<Column>> = {
  todo: ["doing", "done"],
  doing: ["todo", "done"],
  done: ["todo", "doing"],
};

export const BoardProps = Schema.Struct({
  initialCards: Schema.Array(Card),
});
export type BoardProps = typeof BoardProps.Type;

export const BoardModel = Schema.Struct({
  cards: Schema.Array(Card),
  title: Schema.String,
  column: Column,
  priority: Priority,
  filter: Schema.String,
  error: Schema.String,
  busy: Schema.Boolean,
});
export type BoardModel = typeof BoardModel.Type;

export const BoardMsg = UiSchema.TaggedEnum({
  SetTitle: { value: Schema.String },
  SetColumn: { value: Column },
  SetPriority: { value: Priority },
  SetFilter: { value: Schema.String },
  SubmitCreate: {},
  CreateSucceeded: { card: Card },
  CreateFailed: { message: Schema.String },
  MoveCard: { id: Schema.Number, column: Column },
  DeleteCard: { id: Schema.Number },
  BoardSynced: { cards: Schema.Array(Card) },
});
export type BoardMsg = typeof BoardMsg.Type;

export class CreateCard extends Command.Service<CreateCard>()("electric-board/CreateCard", {
  args: { title: Schema.String, column: Column, priority: Priority },
  success: BoardMsg,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const store = yield* BoardStore;
      return (args) =>
        store.create(args).pipe(
          Effect.match({
            onSuccess: (card) => BoardMsg.CreateSucceeded({ card }),
            onFailure: (err) => BoardMsg.CreateFailed({ message: err.message }),
          }),
        );
    }),
  );
}

export class MoveCardCmd extends Command.Service<MoveCardCmd>()("electric-board/MoveCard", {
  args: { id: Schema.Number, column: Column },
  success: Component.Noop,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const store = yield* BoardStore;
      return ({ id, column }) => store.move(id, column).pipe(Effect.as(Component.noop));
    }),
  );
}

export class DeleteCardCmd extends Command.Service<DeleteCardCmd>()("electric-board/DeleteCard", {
  args: { id: Schema.Number },
  success: Component.Noop,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const store = yield* BoardStore;
      return ({ id }) => store.remove(id).pipe(Effect.as(Component.noop));
    }),
  );
}

export const BoardCommandsLayer = Layer.mergeAll(
  CreateCard.layer,
  MoveCardCmd.layer,
  DeleteCardCmd.layer,
);

export const Board = Html.component({
  name: "ElectricBoard",
  props: BoardProps,
  model: BoardModel,
  message: BoardMsg,
}).make({
  init: ({ props }) => ({
    cards: props.initialCards,
    title: "",
    column: "todo" as const,
    priority: "med" as const,
    filter: "",
    error: "",
    busy: false,
  }),

  head: ({ model }) => [Head.title(`Electric Board (${model.cards.length})`)],

  subscriptions: () => [
    Subscription.make(
      "board-live",
      Stream.unwrap(
        Effect.gen(function* () {
          const store = yield* BoardStore;
          const reactivity = yield* Reactivity.Reactivity;
          return reactivity
            .stream(BOARD_KEY, store.list)
            .pipe(Stream.map((cards) => BoardMsg.BoardSynced({ cards })));
        }),
      ),
    ),
  ],

  update: {
    SetTitle: ($, { value }) => $.evolve({ title: value, error: "" }),
    SetColumn: ($, { value }) => $.evolve({ column: value }),
    SetPriority: ($, { value }) => $.evolve({ priority: value }),
    SetFilter: ($, { value }) => $.evolve({ filter: value }),
    BoardSynced: ($, { cards }) => $.evolve({ cards }),

    SubmitCreate: ($) =>
      $.evolve({ busy: true, error: "" }).run(
        CreateCard.make({
          title: $.model.title,
          column: $.model.column,
          priority: $.model.priority,
        }),
      ),

    CreateSucceeded: ($) => $.evolve({ busy: false, title: "", error: "" }),

    CreateFailed: ($, { message }) => $.evolve({ busy: false, error: message }),

    MoveCard: ($, { id, column }) => $.run(MoveCardCmd.make({ id, column })),

    DeleteCard: ($, { id }) => $.run(DeleteCardCmd.make({ id })),
  },

  view: (h, model) => {
    const query = model.filter.trim().toLowerCase();
    const visible =
      query.length === 0
        ? model.cards
        : model.cards.filter((c) => c.title.toLowerCase().includes(query));

    return h.main.class("page").children(
      h.header.class("header").children(
        h.div
          .class("title-group")
          .children(
            h.h1.class("title").children("Electric Effect Board"),
            h.span.class("pill").children("Server-Hosted effect/ui · WireHost + ClientLeaf"),
          ),
        h.div.class("filter-bar").children(
          h.input
            .class(query.length > 0 ? "filter-input active" : "filter-input")
            .attr("type", "search")
            .attr("placeholder", "Filter cards...")
            .attr("aria-label", "Filter cards")
            .value(model.filter)
            .on("input", ({ value }) => BoardMsg.SetFilter({ value })),
          query.length > 0
            ? h.span.class("filter-badge").children(`Filter: ${model.filter.trim()}`)
            : undefined,
        ),
      ),
      h.form
        .class("composer")
        .on("submit", BoardMsg.SubmitCreate(), { preventDefault: "always" })
        .children(
          h.input
            .class("input")
            .attr("type", "text")
            .attr("name", "title")
            .attr("placeholder", "New task title...")
            .attr("aria-label", "Task title")
            .attr("aria-invalid", model.error.length > 0 ? "true" : "false")
            .value(model.title)
            .on("input", ({ value }) => BoardMsg.SetTitle({ value })),
          h.select
            .class("select")
            .attr("name", "column")
            .attr("aria-label", "Column")
            .value(model.column)
            .on("change", ({ value }) =>
              Schema.is(Column)(value) ? BoardMsg.SetColumn({ value }) : undefined,
            )
            .children(
              ...COLUMNS.map((col) =>
                h.option.key(col).attr("value", col).children(COLUMN_LABEL[col]),
              ),
            ),
          PriorityPickerLeaf(h, {
            value: model.priority,
            disabled: model.busy,
          })
            .class("priority-picker-host")
            .on("selected", ({ value }) => BoardMsg.SetPriority({ value })),
          h.button
            .class("submit")
            .attr("type", "submit")
            .attr("disabled", model.busy ? "" : undefined)
            .children("Add Card"),
          model.error.length > 0
            ? h.p.class("error").attr("role", "alert").children(model.error)
            : undefined,
        ),
      h.section.class("columns").children(
        ...COLUMNS.map((col) => {
          const colCards = visible.filter((c) => c.column === col);
          return h.div
            .key(col)
            .class("column")
            .attr("data-column", col)
            .children(
              h.div
                .class("column-header")
                .children(
                  h.h2.class("column-title").children(COLUMN_LABEL[col]),
                  h.span.class("count").attr("data-count", col).children(String(colCards.length)),
                ),
              h.div.class("list").children(
                ...colCards.map((card) =>
                  h.article
                    .key(String(card.id))
                    .class("card")
                    .attr("data-card-id", String(card.id))
                    .children(
                      h.div
                        .class("card-top")
                        .children(
                          h.span.class("card-title").children(card.title),
                          h.span
                            .class(`priority priority-${card.priority}`)
                            .children(card.priority),
                        ),
                      h.div.class("card-actions").children(
                        ...NEXT_COLUMNS[card.column].map((target) =>
                          h.button
                            .key(target)
                            .class("card-btn")
                            .attr("type", "button")
                            .on("click", BoardMsg.MoveCard({ id: card.id, column: target }))
                            .children(`-> ${COLUMN_LABEL[target]}`),
                        ),
                        h.button
                          .class("card-btn delete-btn")
                          .attr("type", "button")
                          .on("click", BoardMsg.DeleteCard({ id: card.id }))
                          .children("Delete"),
                      ),
                    ),
                ),
              ),
            );
        }),
      ),
    );
  },
});

export const BOARD_CSS = `
:root {
  color-scheme: light dark;
  --bg: #0c0c0e;
  --surface: #151519;
  --surface-muted: #111114;
  --border: #27272e;
  --text: #f4f4f6;
  --text-muted: #a1a1aa;
  --accent: #6366f1;
  --accent-soft: rgba(99, 102, 241, 0.16);
  --danger: #ef4444;
  --danger-soft: rgba(239, 68, 68, 0.16);
  --warn: #f59e0b;
  --warn-soft: rgba(245, 158, 11, 0.16);
}
@media (prefers-color-scheme: light) {
  :root {
    --bg: #f8f9fb;
    --surface: #ffffff;
    --surface-muted: #f1f3f7;
    --border: #e2e5ec;
    --text: #111827;
    --text-muted: #6b7280;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font-family: system-ui, -apple-system, sans-serif; }
.page { max-width: 1120px; margin: 0 auto; padding: 24px 20px; }
.header { display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-bottom: 20px; flex-wrap: wrap; }
.title-group { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.title { margin: 0; font-size: 22px; font-weight: 650; }
.pill { font-size: 12px; padding: 3px 10px; border-radius: 999px; background: var(--accent-soft); color: var(--accent); font-weight: 500; }
.filter-bar { display: flex; align-items: center; gap: 8px; }
.filter-input, .input, .select { padding: 8px 12px; border-radius: 8px; border: 1px solid var(--border); background: var(--surface); color: var(--text); font-size: 14px; }
.filter-badge { font-size: 12px; padding: 2px 8px; border-radius: 999px; background: var(--accent-soft); color: var(--accent); }
.composer { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; padding: 14px; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; margin-bottom: 20px; }
.input { flex: 1 1 240px; }
.submit { padding: 8px 16px; border-radius: 8px; border: none; background: var(--accent); color: #fff; font-weight: 600; font-size: 14px; cursor: pointer; }
.error { width: 100%; margin: 4px 0 0; font-size: 13px; color: var(--danger); }
.columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; align-items: start; }
.column { background: var(--surface-muted); border: 1px solid var(--border); border-radius: 12px; padding: 14px; }
.column-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
.column-title { margin: 0; font-size: 15px; font-weight: 600; }
.count { font-size: 12px; font-weight: 600; padding: 2px 8px; border-radius: 999px; background: var(--surface); border: 1px solid var(--border); color: var(--text-muted); }
.list { display: flex; flex-direction: column; gap: 10px; min-height: 48px; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; padding: 12px; display: flex; flex-direction: column; gap: 10px; }
.card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
.card-title { font-size: 14px; font-weight: 500; line-height: 1.35; }
.priority { font-size: 11px; padding: 2px 8px; border-radius: 999px; text-transform: uppercase; font-weight: 600; }
.priority-low { background: var(--surface-muted); color: var(--text-muted); }
.priority-med { background: var(--warn-soft); color: var(--warn); }
.priority-high { background: var(--danger-soft); color: var(--danger); }
.card-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.card-btn { font-size: 12px; padding: 3px 8px; border-radius: 6px; border: 1px solid var(--border); background: var(--surface-muted); color: var(--text-muted); cursor: pointer; }
.card-btn:hover { color: var(--text); }
.delete-btn { margin-left: auto; color: var(--danger); }

/* Hybrid ClientLeaf: effect/ui/kit Select (PriorityPicker) */
electric-client.priority-picker-host { display: inline-flex; align-items: center; }
.priority-picker { position: relative; display: inline-flex; }
.priority-picker-trigger {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 7px 12px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text);
  font-size: 14px;
  cursor: pointer;
  min-width: 175px;
}
.priority-picker-trigger:hover { border-color: var(--accent); }
.priority-picker-trigger[data-popup-open] { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft); }
.priority-picker-label { flex: 1; text-align: left; }
.priority-picker-chevron { color: var(--text-muted); font-size: 12px; }
.priority-picker-positioner {
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  overflow: visible;
  z-index: 50;
}
.priority-picker-popup {
  min-width: 220px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 6px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35);
  outline: none;
}
.priority-picker-popup-header {
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--accent);
  padding: 4px 8px 6px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 4px;
}
.priority-picker-list { display: flex; flex-direction: column; gap: 2px; }
.priority-picker-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 8px;
  border-radius: 7px;
  cursor: pointer;
  font-size: 13px;
  color: var(--text);
  outline: none;
}
.priority-picker-item[data-highlighted] { background: var(--accent-soft); }
.priority-picker-item[data-selected] { font-weight: 600; }
.priority-picker-item-text { flex: 1; }
.priority-picker-check { color: var(--accent); font-weight: 700; }
`;
