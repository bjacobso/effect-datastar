/**
 * A table, rendered: the section with its filters, live table, paging and
 * create/edit dialog (`View`), the dialog alone (`Editor`, for the detail
 * page), a whole table and a single row (for the live view's patches), and
 * the relation selects re-sent when their options change.
 */
import * as ds from "@effect-datastar/datastar/Attrs.ts";
import * as Datastar from "@effect-datastar/datastar/Datastar.ts";
import * as Endpoint from "@effect-datastar/datastar/Endpoint.ts";
import { Action, type Signal, Signals } from "@effect-datastar/datastar/Expr.ts";
import { Button } from "@effect-datastar/ui/Button.ts";
import { Skeleton } from "@effect-datastar/ui/display.ts";
import { h, render, sxAttrs, type HtmlNode } from "@effect-datastar/ui/Html.ts";
import { Effect, Schema } from "effect";
import * as Bulk from "../Bulk.ts";
import * as Components from "../components.ts";
import * as Policy from "../Policy.ts";
import type * as Query from "../Query.ts";
import type * as Repo from "../Repo.ts";
import * as UrlState from "../UrlState.ts";
import type { Wired } from "./context.ts";
import type { TableEndpoints } from "./endpoints.ts";
import { cell, styles } from "./render.ts";
import type { Lock, Model } from "./table.ts";
import type { Fields, IdKey, ModelLike } from "./types.ts";

export const make = <
  Name extends string,
  M extends ModelLike,
  Id extends IdKey<M>,
  Sortable extends Fields<M>,
  FK extends string,
  T,
  L,
  A,
  QK extends string,
>(
  w: Wired<Name, M, Id, Sortable, FK, T, L, A>,
  t: Model<Name, M, Id, Sortable, FK, NoInfer<T>, NoInfer<L>, NoInfer<A>, QK>,
  endpoints: TableEndpoints<Name, M, Id, Sortable, FK, NoInfer<T>, NoInfer<L>, NoInfer<A>>,
) => {
  type Row = M["Type"];
  type Q = Query.ListQuery<Sortable, QK>;
  const { ns, path, search, bulkPaths, spec } = t;
  const { bulkRemove, bulkUpdate, create, edit, remove, restore, update, view } = endpoints;

  const fieldSelects = (
    lookups: Components.Lookups,
    only?: ReadonlySet<string>,
  ): Array<Datastar.DatastarEvent> =>
    t.scopedRelations
      .filter(([key]) => only === undefined || only.has(key))
      .flatMap(([key]) => {
        const field = t.fields.find((f) => f.key === key);
        return field
          ? [
              Datastar.patchElements(
                render(
                  Components.FieldSelect({
                    prefix: ns,
                    field,
                    draft: path("draft"),
                    errors: path("errors"),
                    lookup: lookups[key],
                  }),
                ),
                { selector: `#${Components.fieldId(ns, key)}`, mode: "replace" },
              ),
            ]
          : [];
      });

  const relationSelects = (
    lookups: Components.Lookups,
    only?: ReadonlySet<string>,
  ): Array<Datastar.DatastarEvent> => [
    ...t.scopedRelations
      .filter(([key]) => only === undefined || only.has(key))
      .flatMap(([key]) => {
        const filter = spec.query.filters.find((f) => f.key === key);
        return filter
          ? [
              Datastar.patchElements(
                render(
                  Components.FilterSelect({
                    prefix: ns,
                    filter,
                    query: path("query"),
                    lookup: lookups[key],
                  }),
                ),
                { selector: `#${Components.filterId(ns, key)}`, mode: "replace" },
              ),
            ]
          : [];
      }),
    ...fieldSelects(lookups, only),
  ];

  const columnsFor = (lookups: Components.Lookups): ReadonlyArray<Components.Column<Row>> =>
    t.columns.map((field) => ({
      field,
      sortable: (w.query.sortable as ReadonlyArray<string>).includes(field.key),
      render: cell(w, field, lookups, { link: true }),
    }));

  const paginationId = `${ns}-pagination`;
  const splitPagination = (html: string): readonly [string, string] => {
    const start = html.lastIndexOf(`<nav id="${paginationId}"`);
    const end = html.indexOf("</nav>", start);
    return start < 0 || end < 0
      ? [html, ""]
      : [html.slice(0, start) + html.slice(end + 6), html.slice(start, end + 6)];
  };

  const rowId = (row: Row) => `${ns}-${String(row[w.idColumn])}`;
  const actions = (lock: Lock, caps: Policy.Capabilities) => {
    if (!caps.update && !caps.delete) return undefined;
    return (row: Row): HtmlNode => {
      const id = String(row[w.idColumn]);
      const editAction = edit.call({ id }, { search: search(lock) });
      const removeAction = Action.confirm(
        `Delete ${w.label(row)}?`,
        remove.call({ id }, { search: search(lock) }),
      );
      if (caps.update && caps.delete) {
        return Components.RowActions({ edit: editAction, remove: removeAction });
      }
      return h.span.attrs(sxAttrs(styles.actions)).children(
        caps.update
          ? Button(h, {
              variant: "ghost",
              size: "sm",
              icon: "edit",
              attrs: ds.on("click", Action.raw(editAction).toExpr()),
              children: "Edit",
            })
          : undefined,
        caps.delete
          ? Button(h, {
              variant: "ghost",
              size: "sm",
              icon: "trash",
              attrs: ds.on("click", removeAction.toExpr()),
              children: "Delete",
            })
          : undefined,
      );
    };
  };

  const select: Components.Select<Row> = {
    header: Bulk.SelectAll({ paths: bulkPaths }),
    cell: (row) =>
      Bulk.SelectRow({ paths: bulkPaths, id: w.encodeId(row[w.idColumn]), label: w.label(row) }),
  };

  const RowView = (props: {
    readonly row: Row;
    readonly lookups: Components.Lookups;
    readonly lock: Lock;
    readonly capabilities?: Policy.Capabilities | undefined;
  }): HtmlNode => {
    const caps = props.capabilities ?? Policy.allCapabilities;
    return Components.TableRow({
      row: props.row,
      columns: columnsFor(props.lookups),
      rowId,
      actions: actions(props.lock, caps),
      select: caps.bulk ? select : undefined,
    });
  };

  const TableView = (props: {
    readonly page: Repo.Page<Row>;
    readonly current: { readonly sort: string; readonly dir: Query.Dir };
    readonly lookups: Components.Lookups;
    readonly lock: Lock;
    readonly capabilities?: Policy.Capabilities | undefined;
  }): HtmlNode => {
    const caps = props.capabilities ?? Policy.allCapabilities;
    return Components.TablePanel({
      id: `${ns}-table`,
      children: [
        caps.bulk
          ? Bulk.Bar({
              id: `${ns}-bulk`,
              paths: bulkPaths,
              plural: `${w.noun}s`,
              setters: t.setFields.map((f) => ({
                key: f.key,
                label: f.label,
                options: Components.fieldOptions(f, props.lookups[f.key]),
                nullable: f.nullable,
              })),
              update: bulkUpdate.call(undefined, {
                include: [path("selection"), path("bulk")],
                search: search(props.lock),
              }),
              remove: bulkRemove.call(undefined, {
                include: [path("selection")],
                search: search(props.lock),
              }),
            })
          : undefined,
        Components.Table({
          id: `${ns}-rows`,
          columns: columnsFor(props.lookups),
          rows: props.page.rows,
          rowId,
          query: path("query"),
          current: props.current,
          actions: actions(props.lock, caps),
          select: caps.bulk ? select : undefined,
        }),
        Components.Pagination({
          id: paginationId,
          query: path("query"),
          page: props.page.page,
          pages: props.page.pages,
          total: props.page.total,
          pageSizes: w.query.pageSizes,
        }),
      ],
    });
  };

  const editorSig = Signals.from(
    Schema.Struct({
      draft: Schema.Struct({ id: Schema.Unknown }),
      errors: Schema.Unknown,
      dialog: Schema.Boolean,
    }),
    ns,
  );
  const draftSig = editorSig.draft as unknown as Signal<unknown>;
  const draftIdSig = editorSig.draft.id;

  const Dialog = (props: {
    readonly lock: Lock;
    readonly lookups?: Components.Lookups | undefined;
  }): HtmlNode => {
    const updateCall = update.call(
      { id: Endpoint.js(draftIdSig) },
      { include: [path("draft")], search: search(props.lock) },
    );
    const createCall = create.call(undefined, {
      include: [path("draft")],
      search: search(props.lock),
    });
    return Components.FormDialog({
      prefix: ns,
      noun: w.noun,
      fields: t.fields,
      draft: path("draft"),
      errors: path("errors"),
      open: path("dialog"),
      submit: Action.raw(
        `if (${draftIdSig.isNotNull().and(draftIdSig.neq("")).toExpr()}) { ${updateCall} } else { ${createCall} }`,
      ),
      lookups: props.lookups,
    });
  };

  interface Initial {
    readonly page: Repo.Page<Row>;
    readonly lookups: Components.Lookups;
  }

  const View = (props: {
    readonly query: Q;
    readonly lock: Lock;
    readonly initial?: Initial | undefined;
    readonly capabilities?: Policy.Capabilities | undefined;
  }): HtmlNode => {
    const caps = props.capabilities ?? Policy.allCapabilities;
    const liveCall = view.call(undefined, { include: [path("query")], search: search(props.lock) });
    const openCreate = Action.seq(
      draftSig.set(t.blankDraft),
      editorSig.errors.set(t.noErrors),
      editorSig.dialog.set(true),
    );
    const sectionAttrs = ds.merge(
      t.signals.init({
        [ns]: {
          query: props.query,
          draft: t.blankDraft,
          errors: t.noErrors,
          dialog: false,
          selection: [],
          bulk: { field: "", value: "" },
          _page: props.initial ? w.pageIds(props.initial.page.rows) : [],
          ...(spec.syncUrl ? UrlState.initial(t.urlFor(spec.full(props.query, props.lock))) : {}),
        },
      }),
      spec.syncUrl && ds.effect(UrlState.effect(ns).toExpr()),
      spec.syncUrl &&
        ds.on(
          "popstate",
          UrlState.popstate(
            ns,
            restore.call(undefined, { include: [], searchExpr: "location.search" }),
          ).toExpr(),
          { window: true },
        ),
    );
    const liveAttrs = ds.merge(
      ds.init(liveCall),
      ds.onSignalPatch(liveCall, { include: [path("query")], debounce: "200ms" }),
      caps.bulk && ds.effect(Bulk.prune(bulkPaths)),
    );
    return h.section
      .id(`${ns}-section`)
      .attrs(sxAttrs(styles.section))
      .attrs(sectionAttrs)
      .children(
        h.header.attrs(sxAttrs(styles.bar)).children(
          spec.heading === "h1"
            ? h.h1.attrs(sxAttrs(styles.h1)).children(spec.title)
            : h.h2.attrs(sxAttrs(styles.h2)).children(spec.title),
          caps.create
            ? Button(h, {
                variant: "primary",
                icon: "plus",
                attrs: ds.on("click", openCreate.toExpr()),
                children: `New ${w.noun}`,
              })
            : undefined,
        ),
        Components.FilterBar({
          prefix: ns,
          filters: spec.query.filters,
          query: path("query"),
          lookups: props.initial?.lookups,
        }),
        h.div
          .id(`${ns}-live`)
          .attrs(liveAttrs)
          .children(
            props.initial
              ? TableView({
                  page: props.initial.page,
                  current: props.query,
                  lookups: props.initial.lookups,
                  lock: props.lock,
                  capabilities: caps,
                })
              : Components.TablePanel({
                  id: `${ns}-table`,
                  busy: true,
                  children: h.div
                    .attrs(sxAttrs(styles.loading))
                    .children(Skeleton(h, { lines: 4 })),
                }),
          ),
        caps.create || caps.update
          ? Dialog({ lock: props.lock, lookups: props.initial?.lookups })
          : undefined,
      );
  };

  const Editor = (props: { readonly lookups: Components.Lookups }): HtmlNode =>
    h.div
      .attrs(
        t.editorSignals.init({ [ns]: { draft: t.blankDraft, errors: t.noErrors, dialog: false } }),
      )
      .children(Dialog({ lock: undefined, lookups: props.lookups }));

  const initial = (q: Q, lock: Lock) =>
    Effect.gen(function* () {
      const repo = yield* w.Repo;
      const services = yield* w.relationServices;
      let current = q;
      let page = yield* repo.list(spec.full(current, lock));
      if (page.page > page.pages) {
        current = { ...current, page: page.pages };
        page = yield* repo.list(spec.full(current, lock));
      }
      return { query: current, page, lookups: yield* w.lookupsFor(services) };
    }).pipe(
      Effect.tapError((e) => Effect.logError("initial render failed", e)),
      Effect.option,
    );

  return {
    fieldSelects,
    relationSelects,
    splitPagination,
    RowView,
    TableView,
    View,
    Editor,
    initial,
  };
};

export type Views<
  Name extends string,
  M extends ModelLike,
  Id extends IdKey<M>,
  Sortable extends Fields<M>,
  FK extends string,
  T,
  L,
  A,
  QK extends string,
> = ReturnType<typeof make<Name, M, Id, Sortable, FK, T, L, A, QK>>;
