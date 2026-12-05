/**
 * The detail page (`GET /users/:id`) and live record (`GET /users/:id/view`).
 */
import * as ds from "@effect-datastar/datastar/Attrs.ts";
import * as Datastar from "@effect-datastar/datastar/Datastar.ts";
import * as Endpoint from "@effect-datastar/datastar/Endpoint.ts";
import { Action } from "@effect-datastar/datastar/Expr.ts";
import * as Shared from "@effect-datastar/datastar/Shared.ts";
import { Button } from "@effect-datastar/ui/Button.ts";
import { Alert, Card, EmptyState } from "@effect-datastar/ui/display.ts";
import { h, render, sxAttrs, type HtmlNode } from "@effect-datastar/ui/Html.ts";
import { Icon } from "@effect-datastar/ui/icons.ts";
import { Context, Effect, Stream } from "effect";
import { HttpRouter } from "effect/http";
import { Reactivity } from "effect/reactivity";
import * as Components from "../components.ts";
import { toast, unexpected } from "../Feedback.ts";
import * as Policy from "../Policy.ts";
import { FROM, type Wired } from "./context.ts";
import type { TableEndpoints } from "./endpoints.ts";
import { cell, html, styles } from "./render.ts";
import type { Fields, IdKey, ModelLike, SectionInput, SectionOf } from "./types.ts";
import type { Views } from "./view.ts";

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
  endpoints: TableEndpoints<Name, M, Id, Sortable, FK, NoInfer<T>, NoInfer<L>, NoInfer<A>>,
  list: Views<Name, M, Id, Sortable, FK, NoInfer<T>, NoInfer<L>, NoInfer<A>, QK>,
  sections: ReadonlyArray<SectionInput<M["Type"], M["fields"][Id]["Type"]>>,
) => {
  type Row = M["Type"];
  type IdType = M["fields"][Id]["Type"];
  const { name, prefix, idColumn } = w;
  const { edit, remove } = endpoints;

  const RecordView = (props: {
    readonly row: Row | undefined;
    readonly lookups: Components.Lookups;
    readonly capabilities?: Policy.Capabilities | undefined;
  }): HtmlNode => {
    const row = props.row;
    if (row === undefined) {
      return h.section
        .id(`${name}-record`)
        .attrs(sxAttrs(styles.record))
        .children(
          h.h1.attrs(sxAttrs(styles.h1)).children("Not found"),
          Alert(h, { tone: "warning", children: `This ${w.noun} no longer exists.` }),
        );
    }
    const caps = props.capabilities ?? Policy.allCapabilities;
    const id = String(row[idColumn]);
    return h.section
      .id(`${name}-record`)
      .attrs(sxAttrs(styles.record))
      .children(
        h.header.attrs(sxAttrs(styles.bar, styles.flush)).children(
          h.h1.attrs(sxAttrs(styles.h1)).children(w.label(row)),
          caps.update || caps.delete
            ? h.span.attrs(sxAttrs(styles.actions)).children(
                caps.update
                  ? Button(h, {
                      icon: "edit",
                      attrs: ds.on("click", edit.call({ id })),
                      children: "Edit",
                    })
                  : undefined,
                caps.delete
                  ? Button(h, {
                      variant: "danger",
                      icon: "trash",
                      attrs: ds.on(
                        "click",
                        Action.confirm(
                          `Delete ${w.label(row)}?`,
                          remove.call({ id }, { search: { [FROM]: "detail" } }),
                        ).toExpr(),
                      ),
                      children: "Delete",
                    })
                  : undefined,
              )
            : undefined,
        ),
        Card(h, {
          children: h.dl.attrs(sxAttrs(styles.dl)).children(
            ...w.tableFields.map((field) => {
              const custom = cell(w, field, props.lookups, { link: false });
              return h.div.attrs(sxAttrs(styles.dlRow)).children(
                h.dt.attrs(sxAttrs(styles.dt)).children(field.label),
                h.dd
                  .id(`${name}-record-${field.key}`)
                  .attrs(sxAttrs(styles.dd))
                  .children(
                    custom
                      ? custom(row)
                      : Components.CellValue({ field, value: w.get(row, field.key) }),
                  ),
              );
            }),
          ),
        }),
      );
  };

  const findRecord = (id: IdType) =>
    Effect.flatMap(w.Repo, (repo) => repo.findById(id)).pipe(
      Effect.map((row): Row | undefined => row),
      Effect.catchTag("NoSuchElementError", () => Effect.succeed(undefined)),
    );

  const records = Shared.registry();

  const record = Endpoint.make(
    "GET",
    "/:id/view",
    Stream.unwrap(
      Effect.gen(function* () {
        const caps = yield* w.capabilities;
        if (!caps.read) {
          return Stream.fromEffect(
            Effect.succeed([
              toast(`Not allowed to read ${w.noun}s`, "error"),
            ] as ReadonlyArray<Datastar.DatastarEvent>),
          );
        }
        const reactivity = yield* Reactivity.Reactivity;
        const repo = yield* w.Repo;
        const services = yield* w.relationServices;
        const id = yield* w.readId;
        const tenantKey = w.scope === undefined ? null : (yield* w.scope.value).encoded;
        const tenantOnly =
          w.tenant === undefined
            ? Context.empty()
            : Context.pick(w.tenant.service)(yield* Effect.context<T>());
        const recordKey = `${yield* repo.key}:${String(w.encodeId(id))}`;
        const keys = [recordKey, name, ...(yield* Effect.forEach(services, ([, l]) => l.key))];
        const source = Effect.gen(function* () {
          const context = yield* Effect.context<T>();
          let lastOptions: string | undefined;
          let lastRecord: string | undefined;
          let lookups: Components.Lookups = {};
          const read = Effect.all([
            repo.findById(id).pipe(
              Effect.map((row): Row | undefined => row),
              Effect.catchTag("NoSuchElementError", () => Effect.succeed(undefined)),
            ),
            w.lookupsFor(services),
          ]);
          const deltas = reactivity.stream([...new Set(keys)], read).pipe(
            Stream.map(([row, loaded]): ReadonlyArray<Datastar.DatastarEvent> => {
              lookups = loaded;
              const rendered = render(RecordView({ row, lookups: loaded, capabilities: caps }));
              const events = rendered === lastRecord ? [] : [Datastar.patchElements(rendered)];
              lastRecord = rendered;
              const key = JSON.stringify(loaded);
              if (lastOptions !== undefined && key !== lastOptions) {
                events.push(...list.fieldSelects(loaded));
              }
              lastOptions = key;
              return events;
            }),
            Stream.provideContext(context),
            Stream.catch((error) => Stream.fromEffect(Effect.map(unexpected(error), (e) => [e]))),
          );
          const snapshot = (first: boolean): ReadonlyArray<Datastar.DatastarEvent> | undefined =>
            lastRecord === undefined
              ? undefined
              : first
                ? [Datastar.patchElements(lastRecord)]
                : [Datastar.patchElements(lastRecord), ...list.fieldSelects(lookups)];
          return { deltas, snapshot } satisfies Shared.Source;
        }).pipe(Effect.provideContext(tenantOnly as Context.Context<T>));
        return Shared.subscribe(
          records,
          JSON.stringify([tenantKey, Policy.capabilitiesKey(caps), w.encodeId(id)]),
          source,
        );
      }),
    ).pipe(Stream.catch((error) => Stream.fromEffect(unexpected(error)))),
    { prefix, include: [] },
  );

  const forbidden = html(
    w.layout({
      title: "Forbidden",
      active: prefix,
      children: h.main.children(
        Card(h, {
          children: EmptyState(h, {
            icon: "alert",
            title: "Forbidden",
            children: `You do not have permission to view ${w.title.toLowerCase()}.`,
          }),
        }),
      ),
    }),
    403,
  );

  const notFound = html(
    w.layout({
      title: "Not found",
      active: prefix,
      children: h.main.children(
        Card(h, {
          children: EmptyState(h, {
            icon: "alert",
            title: "Not found",
            action: h.a
              .attr("href", prefix)
              .attrs(sxAttrs(styles.link))
              .children(`Back to ${w.title}`),
            children: `There is no such ${w.noun}.`,
          }),
        }),
      ),
    }),
    404,
  );

  const route = (sectionOf: SectionOf) =>
    HttpRouter.route(
      "GET",
      `${prefix}/:id`,
      Effect.gen(function* () {
        const caps = yield* w.capabilities;
        if (!caps.read) return yield* forbidden;
        const id = yield* Effect.option(w.readId);
        if (id._tag === "None") return yield* notFound;
        const row = yield* findRecord(id.value);
        if (row === undefined) return yield* notFound;
        const lookups = yield* w.lookupsFor(yield* w.relationServices);
        const extra = yield* Effect.all(
          sections.map((section) =>
            typeof section === "function" ? section(row) : sectionOf(section)(row[idColumn]),
          ),
        );
        return yield* html(
          w.layout({
            title: w.label(row),
            active: prefix,
            children: h.main.children(
              h.p.attrs(sxAttrs(styles.crumbs)).children(
                h.a
                  .attr("href", prefix)
                  .attrs(sxAttrs(styles.crumb))
                  .children(Icon(h, { name: "arrowLeft", size: 14 }), w.title),
              ),
              h.div
                .id(`${name}-record-live`)
                .attrs(ds.init(record.call({ id: String(id.value) })))
                .children(RecordView({ row, lookups, capabilities: caps })),
              ...extra,
              caps.update ? list.Editor({ lookups }) : undefined,
              Components.Toast(),
            ),
          }),
        );
      }),
    );

  return { record, route };
};
