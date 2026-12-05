/**
 * The live table (`GET /users/view`).
 */
import * as Datastar from "@effect-datastar/datastar/Datastar.ts";
import * as Shared from "@effect-datastar/datastar/Shared.ts";
import { render } from "@effect-datastar/ui/Html.ts";
import { Context, Effect, Stream } from "effect";
import type { SqlError } from "effect/sql";
import type * as Components from "../components.ts";
import { toast, unexpected } from "../Feedback.ts";
import type * as Lookup from "../Lookup.ts";
import * as Policy from "../Policy.ts";
import type * as Query from "../Query.ts";
import type * as Repo from "../Repo.ts";
import type { Wired } from "./context.ts";
import type { Lock, Model, Requires } from "./table.ts";
import type { Fields, IdKey, ModelLike } from "./types.ts";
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
  t: Model<Name, M, Id, Sortable, FK, NoInfer<T>, NoInfer<L>, NoInfer<A>, QK>,
  views: Views<Name, M, Id, Sortable, FK, NoInfer<T>, NoInfer<L>, NoInfer<A>, QK>,
) => {
  type Row = M["Type"];
  type Q = Query.ListQuery<Sortable, QK>;
  const { ns, spec } = t;
  const { RowView, TableView, relationSelects, splitPagination } = views;

  const hubs = Shared.registry();

  const sharedSource = (
    repo: Repo.Repo<M, Id, Sortable, FK, T>,
    services: ReadonlyArray<readonly [string, Lookup.Lookup<T>]>,
    q: Q,
    full: Query.ListQuery<Sortable, FK>,
    lock: Lock,
    caps: Policy.Capabilities,
  ): Effect.Effect<Shared.Source, never, T> =>
    Effect.gen(function* () {
      const context = yield* Effect.context<T>();
      let lookups: Components.Lookups = {};
      const lastOptions = new Map<string, string>();
      let lastTable: string | undefined;
      let lastIds: string | undefined;
      let current: Repo.Page<Row> | undefined;
      let clamp: number | undefined;
      const snapshots: Record<
        "plain" | "first",
        ReadonlyArray<Datastar.DatastarEvent> | undefined
      > = {
        plain: undefined,
        first: undefined,
      };
      const snapshot = (first: boolean): ReadonlyArray<Datastar.DatastarEvent> | undefined => {
        const cached = first ? snapshots.first : snapshots.plain;
        if (cached !== undefined) return cached;
        if (clamp !== undefined) {
          return [Datastar.patchSignals({ [ns]: { query: { page: clamp } } })];
        }
        if (current === undefined) return undefined;
        lastTable ??= render(
          TableView({ page: current, current: q, lookups, lock, capabilities: caps }),
        );
        const local: Record<string, unknown> = { _page: w.pageIds(current.rows) };
        if (first && spec.syncUrl) local["_url"] = t.urlFor(full);
        const events = [
          Datastar.patchElements(lastTable),
          ...relationSelects(lookups),
          Datastar.patchSignals({ [ns]: local }),
        ];
        snapshots[first ? "first" : "plain"] = events;
        return events;
      };
      const dependsOn = yield* Effect.forEach(services, ([, l]) => l.key);
      const deltas = repo.live(full, { dependsOn }).pipe(
        Stream.mapEffect((event): Effect.Effect<Repo.LiveEvent<Row>, SqlError.SqlError, T> =>
          event._tag === "Page" && event.reason !== "table"
            ? Effect.map(w.lookupsFor(services), (loaded) => {
                lookups = loaded;
                return event;
              })
            : event._tag === "Related"
              ? Effect.map(
                  w.lookupsFor(services.filter(([, l]) => event.tables.includes(l.table))),
                  (loaded) => {
                    lookups = { ...lookups, ...loaded };
                    return event;
                  },
                )
              : Effect.succeed(event),
        ),
        Stream.map((event): ReadonlyArray<Datastar.DatastarEvent> => {
          snapshots.plain = undefined;
          snapshots.first = undefined;
          if (event._tag === "Rows") {
            const byId = new Map(event.rows.map((row) => [row[w.idColumn], row] as const));
            if (current) {
              current = {
                ...current,
                rows: current.rows.map((row) => byId.get(row[w.idColumn]) ?? row),
              };
            }
            lastTable = undefined;
            return event.rows.map((row) =>
              Datastar.patchElements(render(RowView({ row, lookups, lock, capabilities: caps }))),
            );
          }
          const page = event.page;
          if (page.page > page.pages) {
            clamp = page.pages;
            return [Datastar.patchSignals({ [ns]: { query: { page: page.pages } } })];
          }
          clamp = undefined;
          current = page;
          const table = render(TableView({ page, current: q, lookups, lock, capabilities: caps }));
          const events: Array<Datastar.DatastarEvent> = [];
          if (table !== lastTable) {
            const [rows, pagination] = splitPagination(table);
            const [lastRows] = lastTable === undefined ? [undefined] : splitPagination(lastTable);
            events.push(
              Datastar.patchElements(rows === lastRows && pagination !== "" ? pagination : table),
            );
          }
          lastTable = table;
          const changed = new Set(
            Object.keys(lookups).filter((k) => JSON.stringify(lookups[k]) !== lastOptions.get(k)),
          );
          for (const k of changed) lastOptions.set(k, JSON.stringify(lookups[k]));
          if (changed.size > 0) events.push(...relationSelects(lookups, changed));
          const ids = w.pageIds(page.rows);
          const idsKey = JSON.stringify(ids);
          if (idsKey !== lastIds) events.push(Datastar.patchSignals({ [ns]: { _page: ids } }));
          lastIds = idsKey;
          return events;
        }),
        Stream.provideContext(context),
        Stream.catch((error) => Stream.fromEffect(Effect.map(unexpected(error), (e) => [e]))),
      );
      return { deltas, snapshot };
    });

  return (lock: Lock): Stream.Stream<Datastar.Events, never, Requires<Name, T, A>> =>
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
        const repo = yield* w.Repo;
        const services = yield* w.relationServices;
        const q = yield* t.readQuery;
        const full = spec.full(q, lock);
        const tenantKey = w.scope === undefined ? null : (yield* w.scope.value).encoded;
        const key = JSON.stringify([tenantKey, Policy.capabilitiesKey(caps), lock ?? null, q]);
        const tenantOnly =
          w.tenant === undefined
            ? Context.empty()
            : Context.pick(w.tenant.service)(yield* Effect.context<T>());
        const source = sharedSource(repo, services, q, full, lock, caps).pipe(
          Effect.provideContext(tenantOnly as Context.Context<T>),
        );
        return Shared.subscribe(hubs, key, source);
      }),
    ).pipe(Stream.catch((error) => Stream.fromEffect(unexpected(error))));
};
