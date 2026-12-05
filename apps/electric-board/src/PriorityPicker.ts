/**
 * Zero-latency client leaf component (`PriorityPicker`) built with
 * `effect/ui/kit/Select`.
 *
 * - Mounted on the server in `Board.ts` via `PriorityPickerLeaf(h, props)`.
 * - Hydrated in the browser by `<electric-client>` via `BrowserHost.mountEffect`.
 * - Open, close, hover, and keyboard arrow navigation run 100% locally on the
 *   client with zero server round-trips.
 * - Picking a priority emits `Selected({ value })` back to the server `Board`,
 *   which updates `BoardModel.priority` and pushes the updated `data-props`
 *   back via a minimal `SetAttr` diff (`root.setProps`).
 */
import * as ClientLeaf from "@effect-datastar/electric/ClientLeaf.ts";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import * as Select from "effect/ui/kit/Select";
import { Priority } from "./BoardStore.ts";

export const PRIORITY_ITEMS: ReadonlyArray<{
  readonly value: Priority;
  readonly label: string;
  readonly badge: string;
}> = [
  { value: "low", label: "Low priority", badge: "LOW" },
  { value: "med", label: "Medium priority", badge: "MED" },
  { value: "high", label: "High priority", badge: "HIGH" },
];

const PRIORITY_BY_VALUE: Record<Priority, { readonly label: string; readonly badge: string }> = {
  low: { label: "Low priority", badge: "LOW" },
  med: { label: "Medium priority", badge: "MED" },
  high: { label: "High priority", badge: "HIGH" },
};

export const PriorityPickerProps = Schema.Struct({
  value: Priority,
  disabled: Schema.Boolean,
});
export type PriorityPickerProps = typeof PriorityPickerProps.Type;

export const PriorityPickerEvent = UiSchema.TaggedEnum({
  Selected: { value: Priority },
});
export type PriorityPickerEvent = typeof PriorityPickerEvent.Type;

/**
 * Typed server-side `ClientLeaf` binding used inside `Board.ts`.
 */
export const PriorityPickerLeaf = ClientLeaf.define({
  name: "PriorityPicker",
  props: PriorityPickerProps,
  events: {
    selected: Schema.Struct({ value: Priority }),
  },
});

const PriorityPickerMsg = UiSchema.TaggedEnum({
  Open: {},
  Close: {},
  Pick: { value: Priority },
});

/**
 * Client-side `effect/ui` component powered by `effect/ui/kit/Select`.
 */
export const PriorityPicker = Html.component({
  name: "PriorityPicker",
  props: PriorityPickerProps,
  model: Schema.Struct({
    open: Schema.Boolean,
  }),
  message: PriorityPickerMsg,
  events: PriorityPickerEvent,
}).make({
  init: () => ({ open: false }),

  update: {
    Open: ($) => $.evolve({ open: true }),
    Close: ($) => $.evolve({ open: false }),
    Pick: ($, { value }) => $.evolve({ open: false }).emit(PriorityPickerEvent.Selected({ value })),
  },

  view: (h, model) => {
    const current = PRIORITY_BY_VALUE[h.props.value];
    return Select.Select(h, {
      props: {
        open: model.open,
        value: h.props.value,
        disabled: h.props.disabled,
        side: "bottom",
        align: "start",
        sideOffset: 6,
        alignItemWithTrigger: false,
        highlightItemOnHover: true,
        items: PRIORITY_ITEMS.map((item) => ({
          value: item.value,
          label: item.label,
        })),
      },
      onEmit: (event) => {
        switch (event._tag) {
          case "RequestedOpen":
            return PriorityPickerMsg.Open();
          case "RequestedClose":
            return PriorityPickerMsg.Close();
          case "Picked":
            return typeof event.value === "string" && Schema.is(Priority)(event.value)
              ? PriorityPickerMsg.Pick({ value: event.value })
              : undefined;
          case "Settled":
            return undefined;
        }
      },
      view: (s) =>
        h.div.class("priority-picker").children(
          s.trigger(
            h.button
              .class("priority-picker-trigger")
              .attr("aria-label", "Priority")
              .attr("data-priority-value", h.props.value)
              .children(
                h.span.class(`priority priority-${h.props.value}`).children(current.badge),
                s.value(h.span.class("priority-picker-label").children(current.label)),
                s.icon(h.span.class("priority-picker-chevron").children("▾")),
              ),
          ),
          s.mounted
            ? s.positioner(
                h.div.class("priority-picker-positioner").children(
                  s.popup(
                    h.div.class("priority-picker-popup").children(
                      h.div
                        .class("priority-picker-popup-header")
                        .children("Priority · Client Leaf (0ms)"),
                      s.list(
                        h.div.class("priority-picker-list").children(
                          ...PRIORITY_ITEMS.map((item) =>
                            s.item({
                              value: item.value,
                              element: h.div
                                .key(item.value)
                                .class("priority-picker-item")
                                .attr("data-priority-option", item.value)
                                .children(
                                  h.span
                                    .class(`priority priority-${item.value}`)
                                    .children(item.badge),
                                  s.itemText(
                                    h.div.class("priority-picker-item-text").children(item.label),
                                  ),
                                  s.itemIndicator({
                                    value: item.value,
                                    element: h.span.class("priority-picker-check").children("✓"),
                                  }),
                                ),
                            }),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              )
            : undefined,
        ),
    });
  },
});
