import { Effect, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { describe, expect, it, vi } from "vitest";
import * as ClientLeaf from "../src/ClientLeaf.ts";
import * as WireHost from "../src/WireHost.ts";

const Priority = Schema.Literals(["low", "med", "high"]);

const PriorityLeaf = ClientLeaf.define({
  name: "PriorityPicker",
  props: Schema.Struct({
    value: Priority,
    disabled: Schema.Boolean,
  }),
  events: {
    selected: Schema.Struct({
      value: Priority,
    }),
  },
});

const ParentMsg = UiSchema.TaggedEnum({
  SetPriority: { value: Priority },
  ToggleDisabled: {},
  BumpNote: {},
});

const Parent = Html.component({
  name: "HybridParent",
  model: Schema.Struct({
    priority: Priority,
    disabled: Schema.Boolean,
    noteCount: Schema.Number,
  }),
  message: ParentMsg,
}).make({
  init: () => ({ priority: "med" as const, disabled: false, noteCount: 0 }),
  update: {
    SetPriority: ($, { value }) => $.evolve({ priority: value }),
    ToggleDisabled: ($) => $.evolve({ disabled: (d) => !d }),
    BumpNote: ($) => $.evolve({ noteCount: (n) => n + 1 }),
  },
  view: (h, model) =>
    h.div.class("hybrid-parent").children(
      h.span.class("status").children(`Priority: ${model.priority} (${model.noteCount})`),
      PriorityLeaf(h, { value: model.priority, disabled: model.disabled })
        .class("priority-leaf")
        .on("selected", ({ value }) => ParentMsg.SetPriority({ value })),
      h.button.class("bump").on("click", ParentMsg.BumpNote()).children("Bump"),
    ),
});

describe("ClientLeaf + WireHost (Hybrid Mounting)", () => {
  it("renders <electric-client>, diffs data-props as a minimal SetAttr, and dispatches leaf events to the server parent", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { wire, root } = yield* WireHost.mount(Parent, {}, { recordHistory: true });

          // 1. Initial SSR HTML contains <electric-client> with data-leaf and encoded data-props
          const html = wire.toHtml();
          expect(html).toContain("<electric-client");
          expect(html).toContain('data-leaf="PriorityPicker"');
          expect(html).toContain('class="priority-leaf"');
          expect(html).toContain("data-props=");
          expect(html).toContain("&quot;value&quot;:&quot;med&quot;");
          expect(html).toContain("&quot;disabled&quot;:false");

          // 2. initPayload registers the custom leaf event "selected"
          const init = wire.initPayload({
            sessionId: "hybrid-session",
            streamUrl: "/stream",
            eventUrl: "/event",
          });
          const leafEntry = Object.entries(init.events).find(([, specs]) =>
            specs.some((s) => s.name === "selected"),
          );
          expect(leafEntry).toBeDefined();
          const leafNodeId = Number(leafEntry![0]);

          // 3. Dispatching the custom leaf event updates the server parent's Model
          const beforeSelectFrames = wire.history().length;
          const handled = wire.dispatchEvent(leafNodeId, "selected", {
            detail: { value: "high" },
          });
          expect(handled).toBe(true);
          expect(root.model()?.priority).toBe("high");

          yield* Effect.sleep("10 millis");

          // 4. Verify the re-render emitted a minimal SetAttr("data-props", ...) without remounting
          const afterSelectHistory = wire.history();
          expect(afterSelectHistory.length).toBeGreaterThan(beforeSelectFrames);
          const selectOps = afterSelectHistory.slice(beforeSelectFrames).flatMap((f) => f.ops);
          const propPatch = selectOps.find(
            (op) => op._tag === "SetAttr" && op.id === leafNodeId && op.name === "data-props",
          );
          expect(propPatch).toEqual({
            _tag: "SetAttr",
            id: leafNodeId,
            name: "data-props",
            value: JSON.stringify({ value: "high", disabled: false }),
          });
          expect(selectOps.some((op) => op._tag === "CreateElement" || op._tag === "Remove")).toBe(
            false,
          );

          // 5. Server-driven prop update (ToggleDisabled) also flows as a single SetAttr("data-props")
          const beforeToggleFrames = wire.history().length;
          root.send(ParentMsg.ToggleDisabled());
          yield* Effect.sleep("10 millis");

          const toggleOps = wire
            .history()
            .slice(beforeToggleFrames)
            .flatMap((f) => f.ops);
          const toggleDomOps = toggleOps.filter((op) => op._tag !== "SetEvents");
          expect(toggleDomOps).toEqual([
            {
              _tag: "SetAttr",
              id: leafNodeId,
              name: "data-props",
              value: JSON.stringify({ value: "high", disabled: true }),
            },
          ]);

          // 6. Unrelated server state update emits NO SetAttr on <electric-client>
          const beforeBumpFrames = wire.history().length;
          root.send(ParentMsg.BumpNote());
          yield* Effect.sleep("10 millis");

          const bumpOps = wire
            .history()
            .slice(beforeBumpFrames)
            .flatMap((f) => f.ops);
          expect(bumpOps.some((op) => op._tag === "SetAttr" && op.id === leafNodeId)).toBe(false);
          expect(bumpOps.some((op) => op._tag === "SetText")).toBe(true);

          // 7. Invalid event detail is rejected by the Schema without mutating parent Model
          const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
          try {
            wire.dispatchEvent(leafNodeId, "selected", { detail: { value: "invalid" } });
            expect(root.model()?.priority).toBe("high");
            expect(errorSpy).toHaveBeenCalled();
          } finally {
            errorSpy.mockRestore();
          }
        }),
      ),
    );
  });
});
