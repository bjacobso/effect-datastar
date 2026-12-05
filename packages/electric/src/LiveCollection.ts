/**
 * `LiveCollection`: Incremental View Maintenance (Differential Dataflow lite)
 * for sorted, filtered live collections.
 *
 * Instead of re-querying and re-sorting an entire table on every write, a
 * `LiveCollection` maintains its materialized view incrementally from a stream
 * of `CollectionChange`s (`Insert | Update | Delete | Reset`) and emits
 * minimal `CollectionDelta` operations (`InsertAt | UpdateAt | Move | RemoveAt | Reset`).
 */
import { Stream } from "effect";

export type CollectionChange<A, K> =
  | { readonly _tag: "Insert"; readonly item: A }
  | { readonly _tag: "Update"; readonly item: A }
  | { readonly _tag: "Delete"; readonly key: K }
  | { readonly _tag: "Reset"; readonly items: ReadonlyArray<A> };

export type CollectionDelta<A, K> =
  | { readonly _tag: "Reset"; readonly items: ReadonlyArray<A> }
  | { readonly _tag: "InsertAt"; readonly index: number; readonly item: A }
  | { readonly _tag: "UpdateAt"; readonly index: number; readonly item: A }
  | { readonly _tag: "Move"; readonly from: number; readonly to: number; readonly item: A }
  | { readonly _tag: "RemoveAt"; readonly index: number; readonly key: K };

export interface LiveCollectionConfig<A, K> {
  readonly keyOf: (item: A) => K;
  readonly compare: (a: A, b: A) => number;
  readonly filter?: ((item: A) => boolean) | undefined;
}

export interface MaterializedView<A, K> {
  readonly items: () => ReadonlyArray<A>;
  readonly apply: (change: CollectionChange<A, K>) => CollectionDelta<A, K> | undefined;
}

const findInsertIndex = <A>(
  items: ReadonlyArray<A>,
  item: A,
  compare: (a: A, b: A) => number,
): number => {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (compare(items[mid]!, item) <= 0) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

/**
 * Creates a stateful incremental materialized view that maintains a sorted,
 * filtered array in O(log N) search + minimal delta emission.
 */
export const make = <A, K>(
  config: LiveCollectionConfig<A, K>,
  initial: ReadonlyArray<A> = [],
): MaterializedView<A, K> => {
  const predicate = config.filter ?? (() => true);
  let items: Array<A> = initial.filter(predicate).sort(config.compare);

  const indexOfKey = (key: K): number => items.findIndex((x) => Object.is(config.keyOf(x), key));

  const apply = (change: CollectionChange<A, K>): CollectionDelta<A, K> | undefined => {
    switch (change._tag) {
      case "Reset": {
        items = change.items.filter(predicate).sort(config.compare);
        return { _tag: "Reset", items: [...items] };
      }

      case "Delete": {
        const idx = indexOfKey(change.key);
        if (idx === -1) return undefined;
        items.splice(idx, 1);
        return { _tag: "RemoveAt", index: idx, key: change.key };
      }

      case "Insert": {
        const key = config.keyOf(change.item);
        const existing = indexOfKey(key);
        if (existing !== -1) {
          return apply({ _tag: "Update", item: change.item });
        }
        if (!predicate(change.item)) return undefined;
        const index = findInsertIndex(items, change.item, config.compare);
        items.splice(index, 0, change.item);
        return { _tag: "InsertAt", index, item: change.item };
      }

      case "Update": {
        const key = config.keyOf(change.item);
        const prevIdx = indexOfKey(key);
        const matches = predicate(change.item);

        if (prevIdx === -1 && !matches) return undefined;
        if (prevIdx === -1 && matches) {
          const index = findInsertIndex(items, change.item, config.compare);
          items.splice(index, 0, change.item);
          return { _tag: "InsertAt", index, item: change.item };
        }
        if (prevIdx !== -1 && !matches) {
          items.splice(prevIdx, 1);
          return { _tag: "RemoveAt", index: prevIdx, key };
        }

        // Still present and still matches: check if sort order changed
        items.splice(prevIdx, 1);
        const nextIdx = findInsertIndex(items, change.item, config.compare);
        items.splice(nextIdx, 0, change.item);
        if (nextIdx === prevIdx) {
          return { _tag: "UpdateAt", index: nextIdx, item: change.item };
        }
        return { _tag: "Move", from: prevIdx, to: nextIdx, item: change.item };
      }
    }
  };

  return {
    items: () => items,
    apply,
  };
};

/**
 * Lifts a stream of `CollectionChange`s into a stream of minimal
 * `CollectionDelta`s using incremental view maintenance.
 */
export const maintain = <A, K, E, R>(
  config: LiveCollectionConfig<A, K>,
  changes: Stream.Stream<CollectionChange<A, K>, E, R>,
  initial: ReadonlyArray<A> = [],
): Stream.Stream<CollectionDelta<A, K>, E, R> => {
  const view = make(config, initial);
  return changes.pipe(
    Stream.map((change) => view.apply(change)),
    Stream.filter((delta): delta is CollectionDelta<A, K> => delta !== undefined),
  );
};
