/**
 * Theme island: an `effect/ui/kit` `Menu` for Light / Dark / System color scheme.
 */
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html as EffectHtml } from "effect/ui/html";
import { Menu as KitMenu } from "effect/ui/kit";
import { sxAttrs } from "../sx.ts";
import { Icon } from "../icons.ts";
import { menuStyles } from "../menu.ts";
import { shared } from "../shared.ts";
import { colorScheme, type ColorScheme } from "../theme/themes.ts";
import { IslandEnvelopeSchema, IslandEvent } from "./host.ts";
import * as Island from "./Island.ts";

const schemes = {
  system: { label: "System", icon: "monitor" },
  light: { label: "Light", icon: "sun" },
  dark: { label: "Dark", icon: "moon" },
} as const;

const schemeKeys = Object.keys(schemes) as ReadonlyArray<ColorScheme>;

const SchemeSchema = Schema.Literals(["system", "light", "dark"]);

const Message = UiSchema.TaggedEnum({
  RequestedOpen: {},
  RequestedClose: {},
  Picked: { scheme: SchemeSchema },
});

const ThemeComponent = EffectHtml.component({
  name: "ThemeIsland",
  props: IslandEnvelopeSchema,
  model: Schema.Struct({
    open: Schema.Boolean,
    scheme: SchemeSchema,
  }),
  message: Message,
  events: IslandEvent,
}).make({
  init: () => ({
    open: false,
    scheme: colorScheme.get().value,
  }),
  update: {
    RequestedOpen: ($) => $.evolve({ open: true }),
    RequestedClose: ($) => $.evolve({ open: false }),
    Picked: ($, { scheme }) => {
      colorScheme.set(scheme);
      return $.evolve({ open: false, scheme });
    },
  },
  view: (h, model) =>
    KitMenu(h, {
      props: {
        open: model.open,
        align: "end",
        sideOffset: 6,
        items: schemeKeys.map((key) => ({ value: key, label: schemes[key].label })),
      },
      onEmit: {
        RequestedOpen: () => Message.RequestedOpen(),
        RequestedClose: () => Message.RequestedClose(),
        Picked: ({ value }) => {
          if (value === "system" || value === "light" || value === "dark") {
            return Message.Picked({ scheme: value });
          }
          return undefined;
        },
        Highlighted: () => undefined,
        RequestedQuery: () => undefined,
        Settled: () => undefined,
      },
      view: (menu) =>
        h.div.children(
          menu
            .trigger({
              element: h.button.attrs(sxAttrs(menuStyles.textTrigger, shared.focusRing)),
            })
            .children(schemes[model.scheme].label, Icon(h, { name: "chevronDown" })),
          menu.positioner(h.div.attrs(sxAttrs(menuStyles.positioner))).children(
            menu.popup(h.div.attrs(sxAttrs(menuStyles.content))).children(
              menu.list(h.div).children(
                ...schemeKeys.map((key) =>
                  menu
                    .item({
                      element: h.div.key(key).attrs(sxAttrs(menuStyles.item)),
                      value: key,
                    })
                    .children(
                      h.span
                        .attrs(sxAttrs(menuStyles.itemIcon))
                        .children(Icon(h, { name: schemes[key].icon })),
                      schemes[key].label,
                    ),
                ),
              ),
            ),
          ),
        ),
    }),
});

export const Theme = Island.make<Record<never, never>>(
  "theme",
  (h) =>
    h.button
      .attr("type", "button")
      .attrs(sxAttrs(menuStyles.textTrigger, shared.focusRing))
      .children("System", Icon(h, { name: "chevronDown" })),
  ThemeComponent,
);
