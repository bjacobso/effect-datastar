/**
 * Dialog island: an `effect/ui/kit` `Dialog` around server-rendered content.
 *
 * Open while the host has an `open` attribute (`data-attr:open="$users.dialog"`); Escape,
 * the backdrop and the X emit `close` (`data-on:close="$users.dialog = false"`).
 * The server-rendered content is moved in once from `[data-island-content]` and kept
 * mounted (`keepMounted: true`) so Datastar binds it and patches can always find it.
 */
import * as stylex from "@stylexjs/stylex";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html as EffectHtml } from "effect/ui/html";
import { Dialog as KitDialog } from "effect/ui/kit";
import { sxAttrs } from "../sx.ts";
import { Icon } from "../icons.ts";
import { styles as overlayStyles } from "../overlay.ts";
import { shared } from "../shared.ts";
import { IslandEnvelopeSchema, IslandEvent, type IslandEnvelope } from "./host.ts";
import * as Island from "./Island.ts";

export interface DialogProps {
  /** Id of the heading inside the content, which names the dialog. */
  readonly labelledBy: string;
}

const Message = UiSchema.TaggedEnum({
  RequestedClose: {},
});

const DialogComponent = EffectHtml.component({
  name: "DialogIsland",
  props: IslandEnvelopeSchema,
  model: Schema.Struct({}),
  message: Message,
  events: IslandEvent,
}).make({
  init: () => ({}),
  update: {
    RequestedClose: ($) => $.emit(IslandEvent.Emit({ type: "close" })),
  },
  view: (h) => {
    const env = h.props as IslandEnvelope<DialogProps>;
    const props = env.props;
    const open = env.attrs.open !== undefined;

    return KitDialog(h, {
      props: {
        open,
        modal: open,
        keepMounted: true,
      },
      onEmit: (event) => {
        if (event._tag === "RequestedClose") return Message.RequestedClose();
        return undefined;
      },
      view: (dialog) => {
        const portal = dialog.portal(h.div.attrs(sxAttrs(overlayStyles.portal)));
        const backdrop = dialog.backdrop(h.div.attrs(sxAttrs(overlayStyles.backdrop)));
        return portal
          ? portal.children(
              backdrop,
              dialog.viewport(h.div).children(
                dialog
                  .popup(h.div.attrs(sxAttrs(overlayStyles.dialog)))
                  .attr("aria-labelledby", props.labelledBy)
                  .children(
                    dialog
                      .close(h.button.attrs(sxAttrs(overlayStyles.close, shared.focusRing)))
                      .attr("aria-label", "Close")
                      .children(Icon(h, { name: "x" })),
                    h.div.attrs(sxAttrs(styles.contents)).attr("data-dialog-content", ""),
                  ),
              ),
            )
          : h.div;
      },
    });
  },
});

export const Dialog = Island.make<DialogProps>("dialog", (h) => h.div, DialogComponent);

const styles = stylex.create({
  contents: { display: "contents" },
});
