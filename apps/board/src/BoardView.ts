/**
 * Collaborative Kanban Board view built with `effect/ui/html` + Datastar DSL.
 */
import * as ds from "@effect-datastar/datastar/Attrs.ts";
import * as Datastar from "@effect-datastar/datastar/Datastar.ts";
import { Action, E, lit } from "@effect-datastar/datastar/Expr.ts";
import * as Shared from "@effect-datastar/datastar/Shared.ts";
import { Slot } from "@effect-datastar/datastar/Slot.ts";
import { View } from "@effect-datastar/datastar/View.ts";
import * as Html from "@effect-datastar/ui/Html.ts";
import { h, sxAttrs, type HtmlNode } from "@effect-datastar/ui/Html.ts";
import { color, font, radius, shadow, space } from "@effect-datastar/ui/theme/tokens.stylex.ts";
import * as stylex from "@stylexjs/stylex";
import { Effect, Schema, Stream } from "effect";
import { Reactivity } from "effect/reactivity";
import {
  BOARD_KEY,
  BoardStore,
  type Card,
  Column,
  COLUMNS,
  PRIORITIES,
  Priority,
} from "./BoardStore.ts";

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

export const BoardSignals = Schema.Struct({
  title: Schema.String,
  column: Column,
  priority: Priority,
  filter: Schema.String,
  error: Schema.String,
  _busy: Schema.Boolean,
});

const styles = stylex.create({
  page: {
    maxWidth: "1120px",
    margin: "0 auto",
    padding: `${space["--dw-space-6"]} ${space["--dw-space-5"]}`,
    fontFamily: font["--dw-font-sans"],
    color: color["--dw-text"],
  },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: space["--dw-space-4"],
    marginBottom: space["--dw-space-5"],
    flexWrap: "wrap",
  },
  title: {
    margin: 0,
    fontSize: font["--dw-text-xl"],
    fontWeight: font["--dw-weight-semibold"],
  },
  filterBar: {
    display: "flex",
    alignItems: "center",
    gap: space["--dw-space-2"],
  },
  filterInput: {
    padding: `${space["--dw-space-2"]} ${space["--dw-space-3"]}`,
    borderRadius: radius["--dw-radius-md"],
    border: `1px solid ${color["--dw-border"]}`,
    backgroundColor: color["--dw-surface"],
    color: color["--dw-text"],
    fontSize: font["--dw-text-sm"],
  },
  filterBadge: {
    fontSize: font["--dw-text-xs"],
    color: color["--dw-accent-text"],
    backgroundColor: color["--dw-accent-soft"],
    padding: `2px ${space["--dw-space-2"]}`,
    borderRadius: radius["--dw-radius-full"],
  },
  composer: {
    display: "flex",
    gap: space["--dw-space-2"],
    flexWrap: "wrap",
    alignItems: "center",
    padding: space["--dw-space-4"],
    backgroundColor: color["--dw-surface"],
    border: `1px solid ${color["--dw-border"]}`,
    borderRadius: radius["--dw-radius-lg"],
    boxShadow: shadow["--dw-shadow-sm"],
    marginBottom: space["--dw-space-5"],
  },
  input: {
    flex: "1 1 240px",
    padding: `${space["--dw-space-2"]} ${space["--dw-space-3"]}`,
    borderRadius: radius["--dw-radius-md"],
    border: `1px solid ${color["--dw-border"]}`,
    backgroundColor: color["--dw-bg"],
    color: color["--dw-text"],
    fontSize: font["--dw-text-md"],
  },
  select: {
    padding: `${space["--dw-space-2"]} ${space["--dw-space-3"]}`,
    borderRadius: radius["--dw-radius-md"],
    border: `1px solid ${color["--dw-border"]}`,
    backgroundColor: color["--dw-bg"],
    color: color["--dw-text"],
    fontSize: font["--dw-text-sm"],
  },
  submit: {
    padding: `${space["--dw-space-2"]} ${space["--dw-space-4"]}`,
    borderRadius: radius["--dw-radius-md"],
    border: "none",
    backgroundColor: color["--dw-accent"],
    color: color["--dw-on-accent"],
    fontWeight: font["--dw-weight-medium"],
    fontSize: font["--dw-text-sm"],
    cursor: "pointer",
  },
  error: {
    width: "100%",
    margin: 0,
    fontSize: font["--dw-text-sm"],
    color: color["--dw-danger"],
  },
  columns: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
    gap: space["--dw-space-4"],
    alignItems: "start",
  },
  column: {
    backgroundColor: color["--dw-surface-muted"],
    border: `1px solid ${color["--dw-border"]}`,
    borderRadius: radius["--dw-radius-lg"],
    padding: space["--dw-space-4"],
  },
  columnHeader: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: space["--dw-space-3"],
  },
  columnTitle: {
    margin: 0,
    fontSize: font["--dw-text-md"],
    fontWeight: font["--dw-weight-semibold"],
  },
  count: {
    fontSize: font["--dw-text-xs"],
    fontWeight: font["--dw-weight-medium"],
    padding: `2px ${space["--dw-space-2"]}`,
    borderRadius: radius["--dw-radius-full"],
    backgroundColor: color["--dw-surface"],
    border: `1px solid ${color["--dw-border"]}`,
    color: color["--dw-text-muted"],
  },
  list: {
    display: "flex",
    flexDirection: "column",
    gap: space["--dw-space-2"],
    minHeight: "48px",
  },
  card: {
    backgroundColor: color["--dw-surface"],
    border: `1px solid ${color["--dw-border"]}`,
    borderRadius: radius["--dw-radius-md"],
    padding: space["--dw-space-3"],
    boxShadow: shadow["--dw-shadow-sm"],
    display: "flex",
    flexDirection: "column",
    gap: space["--dw-space-2"],
  },
  cardTop: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: space["--dw-space-2"],
  },
  cardTitle: {
    fontSize: font["--dw-text-sm"],
    fontWeight: font["--dw-weight-medium"],
    lineHeight: font["--dw-leading-tight"],
  },
  priority: {
    fontSize: font["--dw-text-xs"],
    padding: `1px ${space["--dw-space-2"]}`,
    borderRadius: radius["--dw-radius-full"],
    textTransform: "uppercase",
  },
  priorityLow: {
    backgroundColor: color["--dw-neutral-soft"],
    color: color["--dw-text-muted"],
  },
  priorityMed: {
    backgroundColor: color["--dw-warning-soft"],
    color: color["--dw-warning"],
  },
  priorityHigh: {
    backgroundColor: color["--dw-danger-soft"],
    color: color["--dw-danger"],
  },
  cardActions: {
    display: "flex",
    gap: space["--dw-space-1"],
    flexWrap: "wrap",
  },
  cardBtn: {
    fontSize: font["--dw-text-xs"],
    padding: `2px ${space["--dw-space-2"]}`,
    borderRadius: radius["--dw-radius-sm"],
    border: `1px solid ${color["--dw-border"]}`,
    backgroundColor: color["--dw-surface-raised"],
    color: color["--dw-text-muted"],
    cursor: "pointer",
  },
  deleteBtn: {
    marginLeft: "auto",
    color: color["--dw-danger"],
  },
});

const priorityStyle = (priority: Priority) =>
  priority === "high"
    ? styles.priorityHigh
    : priority === "med"
      ? styles.priorityMed
      : styles.priorityLow;

export const makeBoardView = () => {
  const hubs = Shared.registry();

  let moveCall: (params: { readonly id: number; readonly column: Column }) => Action = () =>
    Action.raw("");
  let removeCall: (params: { readonly id: number }) => Action = () => Action.raw("");
  let filterExpr = lit("");

  const CardItem = ({ card, id }: { readonly card: Card; readonly id: string }): HtmlNode => {
    const matchFilter = filterExpr
      .trim()
      .empty()
      .or(lit(card.title.toLowerCase()).includes(filterExpr.trim()));
    return h.article
      .id(id)
      .attrs(sxAttrs(styles.card))
      .attrs(ds.show(matchFilter.toExpr()))
      .children(
        h.div
          .attrs(sxAttrs(styles.cardTop))
          .children(
            h.span.attrs(sxAttrs(styles.cardTitle)).children(card.title),
            h.span
              .attrs(sxAttrs(styles.priority, priorityStyle(card.priority)))
              .children(card.priority),
          ),
        h.div.attrs(sxAttrs(styles.cardActions)).children(
          ...NEXT_COLUMNS[card.column].map((target) =>
            h.button
              .attr("type", "button")
              .attrs(sxAttrs(styles.cardBtn))
              .attrs(ds.on("click", moveCall({ id: card.id, column: target }).toExpr()))
              .children(`-> ${COLUMN_LABEL[target]}`),
          ),
          h.button
            .attr("type", "button")
            .attrs(sxAttrs(styles.cardBtn, styles.deleteBtn))
            .attrs(
              ds.on(
                "click",
                Action.confirm(`Delete "${card.title}"?`, removeCall({ id: card.id })).toExpr(),
              ),
            )
            .children("Delete"),
        ),
      );
  };

  const renderCard = (card: Card, itemId: string) => Html.render(CardItem({ card, id: itemId }));
  const renderCount = (count: number, id: string) =>
    Html.render(h.span.id(id).attrs(sxAttrs(styles.count)).children(String(count)));

  const todoSlot = Slot.keyed("todo", (c: Card) => c.id, renderCard);
  const doingSlot = Slot.keyed("doing", (c: Card) => c.id, renderCard);
  const doneSlot = Slot.keyed("done", (c: Card) => c.id, renderCard);

  const todoCount = Slot.make("todo-count", renderCount);
  const doingCount = Slot.make("doing-count", renderCount);
  const doneCount = Slot.make("done-count", renderCount);

  const renderColumnsNode = (cards: ReadonlyArray<Card>, id: string): HtmlNode => {
    const byCol = (col: Column) => cards.filter((c) => c.column === col);
    return h.section
      .id(id)
      .attrs(sxAttrs(styles.columns))
      .children(
        ...COLUMNS.map((col) => {
          const list = byCol(col);
          const listSlot = view.slots[col];
          const countSlot =
            col === "todo"
              ? view.slots.todoCount
              : col === "doing"
                ? view.slots.doingCount
                : view.slots.doneCount;
          return h.div.attrs(sxAttrs(styles.column)).children(
            h.div
              .attrs(sxAttrs(styles.columnHeader))
              .children(
                h.h2.attrs(sxAttrs(styles.columnTitle)).children(COLUMN_LABEL[col]),
                h.span.id(countSlot.id).attrs(sxAttrs(styles.count)).children(String(list.length)),
              ),
            h.div
              .id(listSlot.containerId)
              .attrs(sxAttrs(styles.list))
              .children(...list.map((card) => CardItem({ card, id: listSlot.itemId(card.id) }))),
          );
        }),
      );
  };

  const columnsSlot = Slot.make("columns", (cards: ReadonlyArray<Card>, id: string) =>
    Html.render(renderColumnsNode(cards, id)),
  );

  const view = View.make("board", {
    signals: BoardSignals,
    slots: {
      todo: todoSlot,
      doing: doingSlot,
      done: doneSlot,
      todoCount,
      doingCount,
      doneCount,
      columns: columnsSlot,
    },
    actions: ({ action, slots, patchSignals }) => {
      const countSlotFor = (col: Column) =>
        col === "todo" ? slots.todoCount : col === "doing" ? slots.doingCount : slots.doneCount;

      return {
        create: action("POST", "/board/cards", {
          signals: ["title", "column", "priority"] as const,
          handle: ({ signals }) =>
            Effect.gen(function* () {
              const store = yield* BoardStore;
              const created = yield* store.create(signals).pipe(Effect.result);
              if (created._tag === "Failure") {
                return [patchSignals({ error: created.failure.message })];
              }
              const card = created.success;
              const count = yield* store.countIn(card.column);
              return [
                patchSignals({ title: "", error: "" }),
                slots[card.column].removeItem(card.id),
                slots[card.column].prepend(card),
                countSlotFor(card.column).morph(count),
              ];
            }),
        }),

        move: action("POST", "/board/cards/:id/move/:column", {
          handle: ({ params }) =>
            Effect.gen(function* () {
              const id = Number(params.id);
              const to = params.column;
              if (!Number.isInteger(id) || !Schema.is(Column)(to)) return [];
              const store = yield* BoardStore;
              const moved = yield* store.move(id, to);
              if (!moved || moved.from === to) return [];
              const fromCount = yield* store.countIn(moved.from);
              const toCount = yield* store.countIn(to);
              return [
                slots[moved.from].removeItem(id),
                slots[to].removeItem(id),
                slots[to].prepend(moved.card),
                countSlotFor(moved.from).morph(fromCount),
                countSlotFor(to).morph(toCount),
              ];
            }),
        }),

        remove: action("DELETE", "/board/cards/:id", {
          handle: ({ params }) =>
            Effect.gen(function* () {
              const id = Number(params.id);
              if (!Number.isInteger(id)) return [];
              const store = yield* BoardStore;
              const removed = yield* store.remove(id);
              if (!removed) return [];
              const count = yield* store.countIn(removed.column);
              return [
                slots[removed.column].removeItem(id),
                countSlotFor(removed.column).morph(count),
              ];
            }),
        }),
      };
    },
    live: ({ live, slots }) =>
      live(
        "/board/live",
        () =>
          Stream.unwrap(
            Effect.gen(function* () {
              const store = yield* BoardStore;
              const reactivity = yield* Reactivity.Reactivity;
              return Shared.subscribe(
                hubs,
                "board",
                Effect.sync(() => {
                  let latest: ReadonlyArray<Datastar.DatastarEvent> | undefined = undefined;
                  const deltas = reactivity.stream(BOARD_KEY, store.list).pipe(
                    Stream.map((cards) => {
                      const events: ReadonlyArray<Datastar.DatastarEvent> = [
                        slots.columns.morph(cards),
                      ];
                      latest = events;
                      return events;
                    }),
                  );
                  return {
                    deltas,
                    snapshot: () => latest,
                  };
                }),
              );
            }),
          ),
        { jitter: { min: 1000, max: 2000 } },
      ),
    onSignalsError: () => [Datastar.patchSignals({ board: { error: "Invalid board input." } })],
  });

  moveCall = (params) => view.actions.move.call(params);
  removeCall = (params) => view.actions.remove.call(params);
  filterExpr = view.$.filter;

  const renderPage = (cards: ReadonlyArray<Card>): string => {
    const $ = view.$;
    const initial = $.init({
      title: "",
      column: "todo",
      priority: "med",
      filter: "",
      error: "",
      _busy: false,
    });

    return Html.document({
      title: "Kanban Board — Effect + Datastar",
      lang: "en",
      head: [
        `<link rel="stylesheet" href="/build/app.css">`,
        `<script type="module" src="/datastar.js"></script>`,
      ],
      body: h.main
        .attrs(sxAttrs(styles.page))
        .attrs(ds.merge(initial, ds.init(view.live.call().toExpr())))
        .children(
          h.header.attrs(sxAttrs(styles.header)).children(
            h.h1.attrs(sxAttrs(styles.title)).children("Task Board"),
            h.div.attrs(sxAttrs(styles.filterBar)).children(
              h.input
                .attr("type", "search")
                .attr("placeholder", "Filter cards...")
                .attr("aria-label", "Filter cards")
                .attrs(sxAttrs(styles.filterInput))
                .attrs(
                  ds.merge(ds.bind($.filter.path), ds.cls("active", $.filter.nonEmpty().toExpr())),
                ),
              h.span
                .attrs(sxAttrs(styles.filterBadge))
                .attrs(
                  ds.merge(
                    ds.show($.filter.trim().nonEmpty().toExpr()),
                    ds.text(E`Filter: ${$.filter.trim()}`.toExpr()),
                  ),
                ),
            ),
          ),
          h.form
            .attrs(sxAttrs(styles.composer))
            .attrs(
              ds.merge(
                ds.on("submit", view.actions.create.call().toExpr(), { prevent: true }),
                ds.indicator($._busy.path),
              ),
            )
            .children(
              h.input
                .attr("type", "text")
                .attr("placeholder", "New task title...")
                .attr("aria-label", "Task title")
                .attrs(sxAttrs(styles.input))
                .attrs(
                  ds.merge(
                    ds.bind($.title.path),
                    ds.attr("aria-invalid", $.error.nonEmpty().toExpr()),
                  ),
                ),
              h.select
                .attr("aria-label", "Column")
                .attrs(sxAttrs(styles.select))
                .attrs(ds.bind($.column.path))
                .children(
                  ...COLUMNS.map((col) => h.option.attr("value", col).children(COLUMN_LABEL[col])),
                ),
              h.select
                .attr("aria-label", "Priority")
                .attrs(sxAttrs(styles.select))
                .attrs(ds.bind($.priority.path))
                .children(...PRIORITIES.map((p) => h.option.attr("value", p).children(p))),
              h.button
                .attr("type", "submit")
                .attrs(sxAttrs(styles.submit))
                .attrs(ds.attr("disabled", $._busy.or($.title.trim().empty()).toExpr()))
                .children("Add Card"),
              h.p
                .attr("role", "alert")
                .attrs(sxAttrs(styles.error))
                .attrs(ds.merge(ds.show($.error.nonEmpty().toExpr()), ds.text($.error.toExpr()))),
            ),
          renderColumnsNode(cards, view.slots.columns.id),
        ),
    });
  };

  return { view, renderPage, hubs };
};
