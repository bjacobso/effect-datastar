import { Effect, Schema, Stream } from "effect";
import { Head, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { describe, expect, it } from "vitest";
import * as LiveCollection from "../src/LiveCollection.ts";
import * as WireHost from "../src/WireHost.ts";

const CounterMsg = UiSchema.TaggedEnum({
  Inc: {},
  Dec: {},
  SetLabel: { value: Schema.String },
});

const Counter = Html.component({
  name: "Counter",
  model: Schema.Struct({ count: Schema.Number, label: Schema.String }),
  message: CounterMsg,
}).make({
  init: () => ({ count: 0, label: "Clicks" }),
  head: ({ model }) => [Head.title(`${model.label}: ${model.count}`)],
  update: {
    Inc: ($) => $.evolve({ count: (n) => n + 1 }),
    Dec: ($) => $.evolve({ count: (n) => n - 1 }),
    SetLabel: ($, { value }) => $.evolve({ label: value }),
  },
  view: (h, model) =>
    h.div.class("counter").children(
      h.span.class("value").children(`${model.label}: ${model.count}`),
      h.button.class("inc").on("click", CounterMsg.Inc()).children("+"),
      h.button.class("dec").on("click", CounterMsg.Dec()).children("-"),
      h.input
        .attr("type", "text")
        .value(model.label)
        .on("input", ({ value }) => CounterMsg.SetLabel({ value })),
    ),
});

describe("WireHost", () => {
  it("mounts an effect/ui component on the server, renders SSR HTML, and streams minimal WireFrame diffs", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { wire, root } = yield* WireHost.mount(Counter, {}, { recordHistory: true });

          // Initial SSR HTML contains node IDs and text markers
          const html = wire.toHtml();
          expect(html).toContain('class="counter"');
          expect(html).toContain("Clicks: 0");
          expect(html).toContain("data-e-id=");
          expect(html).toContain("<!--t:");

          const initialFrames = wire.history().length;
          expect(initialFrames).toBeGreaterThanOrEqual(1);

          // Find the "+" button's wire node ID via initPayload
          const init = wire.initPayload({
            sessionId: "test-session",
            streamUrl: "/stream",
            eventUrl: "/event",
          });
          const clickNodeIds = Object.entries(init.events)
            .filter(([, specs]) => specs.some((s) => s.name === "click"))
            .map(([id]) => Number(id));
          expect(clickNodeIds.length).toBe(2);

          // Dispatch click on "+" button
          const handled = wire.dispatchEvent(clickNodeIds[0]!, "click", {});
          expect(handled).toBe(true);
          expect(root.model()?.count).toBe(1);

          // Wait for the scheduled render flush
          yield* Effect.sleep("10 millis");

          // Verify a minimal diff frame was emitted (only SetText + SetTitle, no full rebuild!)
          const history = wire.history();
          expect(history.length).toBeGreaterThan(initialFrames);
          const lastFrame = history[history.length - 1]!;
          const tags = lastFrame.ops.map((op) => op._tag);
          expect(tags).toContain("SetText");
          expect(tags).not.toContain("CreateElement");
          expect(wire.toHtml()).toContain("Clicks: 1");

          // Dispatch input event on the text input
          const inputNodeId = Number(
            Object.entries(init.events).find(([, specs]) =>
              specs.some((s) => s.name === "input"),
            )![0],
          );
          wire.dispatchEvent(inputNodeId, "input", { value: "Taps" });
          yield* Effect.sleep("10 millis");
          expect(root.model()).toEqual({ count: 1, label: "Taps" });
          expect(wire.toHtml()).toContain("Taps: 1");
        }),
      ),
    );
  });
});

describe("LiveCollection (IVM)", () => {
  interface Item {
    readonly id: number;
    readonly score: number;
    readonly active: boolean;
  }

  it("emits minimal InsertAt, UpdateAt, Move, and RemoveAt deltas", () => {
    const view = LiveCollection.make<Item, number>(
      {
        keyOf: (i) => i.id,
        compare: (a, b) => b.score - a.score || a.id - b.id,
        filter: (i) => i.active,
      },
      [
        { id: 1, score: 10, active: true },
        { id: 2, score: 20, active: true },
        { id: 3, score: 30, active: false },
      ],
    );

    expect(view.items().map((i) => i.id)).toEqual([2, 1]);

    // Insert higher-scoring active item -> InsertAt(0)
    expect(view.apply({ _tag: "Insert", item: { id: 4, score: 25, active: true } })).toEqual({
      _tag: "InsertAt",
      index: 0,
      item: { id: 4, score: 25, active: true },
    });
    expect(view.items().map((i) => i.id)).toEqual([4, 2, 1]);

    // Update without changing order -> UpdateAt
    expect(view.apply({ _tag: "Update", item: { id: 2, score: 21, active: true } })).toEqual({
      _tag: "UpdateAt",
      index: 1,
      item: { id: 2, score: 21, active: true },
    });

    // Update that changes sort position -> Move(2 -> 0)
    expect(view.apply({ _tag: "Update", item: { id: 1, score: 100, active: true } })).toEqual({
      _tag: "Move",
      from: 2,
      to: 0,
      item: { id: 1, score: 100, active: true },
    });
    expect(view.items().map((i) => i.id)).toEqual([1, 4, 2]);

    // Update that fails filter -> RemoveAt
    expect(view.apply({ _tag: "Update", item: { id: 4, score: 25, active: false } })).toEqual({
      _tag: "RemoveAt",
      index: 1,
      key: 4,
    });
    expect(view.items().map((i) => i.id)).toEqual([1, 2]);

    // Delete -> RemoveAt
    expect(view.apply({ _tag: "Delete", key: 2 })).toEqual({
      _tag: "RemoveAt",
      index: 1,
      key: 2,
    });
    expect(view.items().map((i) => i.id)).toEqual([1]);
  });

  it("streams minimal deltas via LiveCollection.maintain", async () => {
    const changes: Stream.Stream<LiveCollection.CollectionChange<Item, number>> =
      Stream.fromIterable([
        { _tag: "Insert", item: { id: 1, score: 10, active: true } },
        { _tag: "Insert", item: { id: 2, score: 50, active: false } },
        { _tag: "Update", item: { id: 2, score: 50, active: true } },
        { _tag: "Delete", key: 1 },
      ]);

    const deltas = await Effect.runPromise(
      Stream.runCollect(
        LiveCollection.maintain(
          {
            keyOf: (i) => i.id,
            compare: (a, b) => b.score - a.score || a.id - b.id,
            filter: (i) => i.active,
          },
          changes,
        ),
      ),
    );

    expect(Array.from(deltas)).toEqual([
      { _tag: "InsertAt", index: 0, item: { id: 1, score: 10, active: true } },
      { _tag: "InsertAt", index: 0, item: { id: 2, score: 50, active: true } },
      { _tag: "RemoveAt", index: 1, key: 1 },
    ]);
  });
});
