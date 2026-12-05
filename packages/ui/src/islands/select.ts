/**
 * Select island: an `effect/ui/kit` `Select` bound to a string signal ("" = nothing chosen).
 */
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html as EffectHtml } from "effect/ui/html";
import { Select as KitSelect } from "effect/ui/kit";
import type { Option } from "../form.ts";
import { styles as formStyles } from "../form.ts";
import { sxAttrs } from "../sx.ts";
import { Icon } from "../icons.ts";
import { shared } from "../shared.ts";
import { IslandEnvelopeSchema, IslandEvent, type IslandEnvelope } from "./host.ts";
import * as Island from "./Island.ts";

export interface SelectProps {
  readonly options: ReadonlyArray<Option>;
  /** Accessible name of the trigger. */
  readonly label: string;
  /** An explicit "nothing" option (for nullable fields), shown first. */
  readonly emptyLabel?: string | undefined;
  readonly placeholder?: string | undefined;
}

const EMPTY_SENTINEL = "__ds_empty__";

const Message = UiSchema.TaggedEnum({
  RequestedOpen: {},
  RequestedClose: {},
  Picked: { value: Schema.NullOr(Schema.String) },
});

const SelectComponent = EffectHtml.component({
  name: "SelectIsland",
  props: IslandEnvelopeSchema,
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Message,
  events: IslandEvent,
}).make({
  init: () => ({ open: false }),
  update: {
    RequestedOpen: ($) => $.evolve({ open: true }),
    RequestedClose: ($) => $.evolve({ open: false }),
    Picked: ($, { value }) => {
      const next = value === null || value === EMPTY_SENTINEL ? "" : value;
      return $.evolve({ open: false }).emit(IslandEvent.SetValue({ value: next }));
    },
  },
  view: (h, model) => {
    const env = h.props as IslandEnvelope<SelectProps>;
    const props = env.props;
    const rawValue =
      env.value === "" || env.value === null || env.value === undefined ? null : String(env.value);
    const invalid = env.attrs["aria-invalid"] === "true";
    const placeholder = props.placeholder ?? "Choose…";
    const items = [
      ...(props.emptyLabel !== undefined
        ? [{ value: EMPTY_SENTINEL, label: props.emptyLabel }]
        : []),
      ...props.options.map((o) => ({ value: o.value, label: o.label })),
    ];
    const kitValue = rawValue ?? (props.emptyLabel !== undefined ? EMPTY_SENTINEL : null);
    const selectedOption = props.options.find((o) => o.value === rawValue);
    const displayLabel = selectedOption?.label ?? props.emptyLabel ?? placeholder;
    const isPlaceholder = !selectedOption && props.emptyLabel === undefined;

    return KitSelect(h, {
      props: {
        open: model.open,
        items,
        value: kitValue,
        placeholder,
        sideOffset: 4,
      },
      onEmit: {
        RequestedOpen: () => Message.RequestedOpen(),
        RequestedClose: () => Message.RequestedClose(),
        Picked: ({ value }) => Message.Picked({ value: typeof value === "string" ? value : null }),
        Settled: () => undefined,
      },
      view: (select) => {
        let trigger = select
          .trigger(h.button.attrs(sxAttrs(shared.control, formStyles.trigger, shared.focusRing)))
          .attr("aria-label", props.label);
        if (invalid) {
          trigger = trigger.attr("aria-invalid", "true").attr("data-invalid", "");
        }
        let valueSpan = select.value(h.span.attrs(sxAttrs(formStyles.triggerValue)));
        if (isPlaceholder) valueSpan = valueSpan.attr("data-placeholder", "");

        return h.div.children(
          trigger.children(
            valueSpan.children(displayLabel),
            select
              .icon(h.span.attrs(sxAttrs(formStyles.triggerIcon)))
              .children(Icon(h, { name: "chevronDown", size: 15 })),
          ),
          select.positioner(h.div.attrs(sxAttrs(formStyles.positioner))).children(
            select.open
              ? select.popup(h.div.attrs(sxAttrs(formStyles.popup, formStyles.listPopup))).children(
                  select.list(h.div).children(
                    ...items.map((item) => {
                      const indicator = select.itemIndicator({
                        element: h.span.attrs(sxAttrs(formStyles.optionCheck)),
                        value: item.value,
                      });
                      return select
                        .item({
                          element: h.div.key(item.value).attrs(sxAttrs(formStyles.option)),
                          value: item.value,
                        })
                        .children(
                          select
                            .itemText(
                              h.div.attrs(
                                sxAttrs(
                                  formStyles.optionText,
                                  item.value === EMPTY_SENTINEL && formStyles.optionMuted,
                                ),
                              ),
                            )
                            .children(item.label),
                          indicator
                            ? indicator.children(Icon(h, { name: "check", size: 14 }))
                            : undefined,
                        );
                    }),
                  ),
                )
              : undefined,
          ),
        );
      },
    });
  },
});

export const Select = Island.make<SelectProps>(
  "select",
  (h, props, host) => {
    const rawValue =
      host.value === "" || host.value === null || host.value === undefined
        ? null
        : String(host.value);
    const selectedOption = props.options.find((o) => o.value === rawValue);
    const displayLabel =
      selectedOption?.label ?? props.emptyLabel ?? props.placeholder ?? "Choose…";
    const isPlaceholder = !selectedOption && props.emptyLabel === undefined;
    const invalid = host.attr("aria-invalid") === "true";
    let btn = h.button
      .attr("type", "button")
      .attr("aria-label", props.label)
      .attrs(sxAttrs(shared.control, formStyles.trigger, shared.focusRing));
    if (invalid) btn = btn.attr("aria-invalid", "true").attr("data-invalid", "");
    let valSpan = h.span.attrs(sxAttrs(formStyles.triggerValue));
    if (isPlaceholder) valSpan = valSpan.attr("data-placeholder", "");
    return btn.children(
      valSpan.children(displayLabel),
      h.span
        .attrs(sxAttrs(formStyles.triggerIcon))
        .children(Icon(h, { name: "chevronDown", size: 15 })),
    );
  },
  SelectComponent,
);
