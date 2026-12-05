/**
 * MultiSelect island: an `effect/ui/kit` `Combobox` in `multiple` mode holding an array of
 * option values (strings). Many-to-many fields of the CRUD form (e.g. a user's tags).
 *
 * The value comes in as JSON in `data-value` (`data-attr:data-value="JSON.stringify(...)"`)
 * and goes out as the host's `value` on `change`.
 */
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html as EffectHtml } from "effect/ui/html";
import { Combobox as KitCombobox } from "effect/ui/kit";
import type { ColorOption } from "../form.ts";
import { styles as formStyles } from "../form.ts";
import { sxAttrs } from "../sx.ts";
import { Icon } from "../icons.ts";
import { shared } from "../shared.ts";
import { IslandEnvelopeSchema, IslandEvent, type IslandEnvelope } from "./host.ts";
import * as Island from "./Island.ts";

/** The host attribute holding the value, as a JSON array. */
export const MultiSelectValue = "data-value";

export interface MultiSelectProps {
  readonly options: ReadonlyArray<ColorOption>;
  /** Accessible name of the input. */
  readonly label: string;
  readonly placeholder?: string | undefined;
}

const parseValues = (json: string | null | undefined): ReadonlyArray<string> => {
  try {
    const parsed: unknown = JSON.parse(json ?? "[]");
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

const Message = UiSchema.TaggedEnum({
  RequestedOpen: {},
  RequestedClose: {},
  RequestedInputValue: { inputValue: Schema.String },
  Picked: { value: Schema.Array(Schema.String) },
});

const MultiSelectComponent = EffectHtml.component({
  name: "MultiSelectIsland",
  props: IslandEnvelopeSchema,
  model: Schema.Struct({
    open: Schema.Boolean,
    inputValue: Schema.String,
  }),
  message: Message,
  events: IslandEvent,
}).make({
  init: () => ({ open: false, inputValue: "" }),
  update: {
    RequestedOpen: ($) => $.evolve({ open: true }),
    RequestedClose: ($) => $.evolve({ open: false, inputValue: "" }),
    RequestedInputValue: ($, { inputValue }) => $.evolve({ inputValue }),
    Picked: ($, { value }) =>
      $.evolve({ inputValue: "" }).emit(IslandEvent.SetValue({ value: [...value] })),
  },
  view: (h, model) => {
    const env = h.props as IslandEnvelope<MultiSelectProps>;
    const props = env.props;
    const selected = parseValues(env.attrs[MultiSelectValue]);
    const invalid = env.attrs["aria-invalid"] === "true";
    const placeholder = props.placeholder ?? `Add ${props.label.toLowerCase()}…`;
    const colorByValue = new Map(props.options.map((o) => [o.value, o.color]));

    return KitCombobox(h, {
      props: {
        open: model.open,
        multiple: true,
        inputValue: model.inputValue,
        value: selected,
        items: props.options.map((o) => ({ value: o.value, label: o.label })),
        sideOffset: 4,
      },
      onEmit: {
        RequestedOpen: () => Message.RequestedOpen(),
        RequestedClose: () => Message.RequestedClose(),
        RequestedInputValue: ({ inputValue }) => Message.RequestedInputValue({ inputValue }),
        Picked: ({ value }) =>
          Message.Picked({
            value: Array.isArray(value) ? [...value] : typeof value === "string" ? [value] : [],
          }),
        Highlighted: () => undefined,
        Settled: () => undefined,
      },
      view: (cb) => {
        let chipsBox = cb.chips(h.div.attrs(sxAttrs(shared.control, formStyles.chips)));
        if (invalid) chipsBox = chipsBox.attr("data-invalid", "");

        let input = cb
          .input(h.input.attrs(sxAttrs(formStyles.chipsInput)))
          .attr("aria-label", props.label);
        if (selected.length === 0) input = input.attr("placeholder", placeholder);
        if (invalid) input = input.attr("aria-invalid", "true");

        return h.div.children(
          cb.inputGroup(h.div.attrs(sxAttrs(formStyles.inputWithButton))).children(
            chipsBox.children(
              ...cb.selectedItems.map((item) => {
                const swatchColor = colorByValue.get(item.value);
                return cb
                  .chip({
                    element: h.div.key(item.value).attrs(sxAttrs(formStyles.chip)),
                    value: item.value,
                  })
                  .children(
                    swatchColor
                      ? h.span
                          .attrs(sxAttrs(formStyles.swatch))
                          .attr("style", `background-color:${swatchColor}`)
                      : undefined,
                    item.label,
                    cb
                      .chipRemove({
                        element: h.button.attrs(sxAttrs(formStyles.chipRemove, shared.focusRing)),
                        value: item.value,
                      })
                      .attr("aria-label", `Remove ${item.label}`)
                      .children(Icon(h, { name: "x", size: 12 })),
                  );
              }),
              input,
            ),
            cb
              .trigger(h.button.attrs(sxAttrs(formStyles.inlineButton, shared.focusRing)))
              .attr("aria-label", `Toggle ${props.label}`)
              .children(Icon(h, { name: "chevronDown", size: 15 })),
          ),
          cb.positioner(h.div.attrs(sxAttrs(formStyles.positioner))).children(
            cb.popup(h.div.attrs(sxAttrs(formStyles.popup, formStyles.listPopup))).children(
              cb.empty(h.div.attrs(sxAttrs(formStyles.empty))).children("No matches"),
              cb.list(h.div).children(
                ...cb.items.map((item) => {
                  const swatchColor = colorByValue.get(item.value);
                  const indicator = cb.itemIndicator({
                    element: h.span.attrs(sxAttrs(formStyles.optionCheck)),
                    value: item.value,
                  });
                  return cb
                    .item({
                      element: h.div.key(item.value).attrs(sxAttrs(formStyles.option)),
                      value: item.value,
                    })
                    .children(
                      swatchColor
                        ? h.span
                            .attrs(sxAttrs(formStyles.swatch))
                            .attr("style", `background-color:${swatchColor}`)
                        : undefined,
                      h.span.attrs(sxAttrs(formStyles.optionText)).children(item.label),
                      indicator
                        ? indicator.children(Icon(h, { name: "check", size: 14 }))
                        : undefined,
                    );
                }),
              ),
            ),
          ),
        );
      },
    });
  },
});

export const MultiSelect = Island.make<MultiSelectProps>(
  "multiselect",
  (h, props, host) => {
    const selected = parseValues(host.attr(MultiSelectValue));
    const optionMap = new Map(props.options.map((o) => [o.value, o]));
    const placeholder = props.placeholder ?? `Add ${props.label.toLowerCase()}…`;
    const invalid = host.attr("aria-invalid") === "true";
    let chipsBox = h.div.attrs(sxAttrs(shared.control, formStyles.chips));
    if (invalid) chipsBox = chipsBox.attr("data-invalid", "");
    let input = h.input
      .attr("type", "text")
      .attr("aria-label", props.label)
      .attrs(sxAttrs(formStyles.chipsInput));
    if (selected.length === 0) input = input.attr("placeholder", placeholder);
    if (invalid) input = input.attr("aria-invalid", "true");
    return h.div.attrs(sxAttrs(formStyles.inputWithButton)).children(
      chipsBox.children(
        ...selected.map((val) => {
          const opt = optionMap.get(val);
          const label = opt?.label ?? val;
          return h.div
            .attrs(sxAttrs(formStyles.chip))
            .children(
              opt?.color
                ? h.span
                    .attrs(sxAttrs(formStyles.swatch))
                    .attr("style", `background-color:${opt.color}`)
                : undefined,
              label,
            );
        }),
        input,
      ),
      h.button
        .attr("type", "button")
        .attr("aria-label", `Toggle ${props.label}`)
        .attrs(sxAttrs(formStyles.inlineButton, shared.focusRing))
        .children(Icon(h, { name: "chevronDown", size: 15 })),
    );
  },
  MultiSelectComponent,
);
