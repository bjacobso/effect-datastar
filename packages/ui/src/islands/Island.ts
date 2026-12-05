/**
 * Effect UI islands (`effect/ui/kit` + `BrowserHost.mount`) inside Datastar pages.
 *
 * The server renders every page with `effect/ui/html`, without client JS. An island is an
 * `effect/ui/html` component (using `effect/ui/kit` headless primitives) that mounts in the
 * browser inside `<ds-island>`:
 *
 *   <ds-island name="select" props='{"options":[...]}' data-bind="users.draft.teamId">
 *     <div data-island-root data-ignore-morph>…placeholder rendered on the server…</div>
 *     <div data-island-content data-ignore-morph hidden>…optional server-rendered content…</div>
 *   </ds-island>
 */
import * as stylex from "@stylexjs/stylex";
import type { Component, View } from "effect/ui";
import { Html as EffectHtml } from "effect/ui/html";
import type { Attrs } from "@effect-datastar/datastar/Attrs.ts";
import type { HtmlNode } from "../Html.ts";
import { sxAttrs } from "../sx.ts";
import { type Host, type IslandEnvelope, type IslandEvent, TAG } from "./host.ts";

const DsIsland = EffectHtml.customElement({ tag: TAG });

export { type Host, type IslandEnvelope, type IslandEvent, TAG };

export interface Island<P = unknown> {
  readonly name: string;
  readonly placeholder: (h: EffectHtml.H<never>, props: P, host: Host) => View.Content<never>;
  readonly Component: Component.Members<
    string,
    IslandEnvelope<any>,
    any,
    any,
    IslandEvent,
    any,
    EffectHtml.Elements,
    any
  >;
}

export const make = <P>(
  name: string,
  placeholder: Island<P>["placeholder"],
  Component: Island<P>["Component"],
): Island<P> => ({ name, placeholder, Component });

const staticHost = (value: unknown, attrs: Attrs): Host => ({
  value,
  setValue: () => {},
  attr: (name) => attrs[name] ?? null,
  emit: () => {},
  content: null,
});

export interface MountProps<P> {
  readonly island: Island<P>;
  readonly props: P;
  readonly id?: string | undefined;
  readonly attrs?: Attrs | undefined;
  readonly value?: unknown;
  readonly content?: HtmlNode | undefined;
  readonly display?: "block" | "contents" | undefined;
}

/** Server side: an island's `<ds-island>` host with its server-rendered placeholder. */
export const Mount = <P>(h: EffectHtml.H<never>, options: MountProps<P>): View.Content<never> => {
  const hostAttrs: Attrs = options.attrs ?? {};
  let el = DsIsland(h)
    .attrs(sxAttrs(options.display === "contents" ? styles.contents : styles.block))
    .attr("name", options.island.name)
    .attr("props", JSON.stringify(options.props));
  if (options.id) el = el.id(options.id);
  if (options.attrs) el = el.attrs(options.attrs);
  return el.children(
    h.div
      .attr("data-island-root", "")
      .attr("data-ignore-morph", "")
      .children(
        options.island.placeholder(h, options.props, staticHost(options.value ?? "", hostAttrs)),
      ),
    options.content !== undefined
      ? h.div
          .attr("data-island-content", "")
          .attr("data-ignore-morph", "")
          .attr("hidden", "")
          .children(options.content)
      : undefined,
  );
};

const styles = stylex.create({
  block: { display: "block", minWidth: 0 },
  contents: { display: "contents" },
});
