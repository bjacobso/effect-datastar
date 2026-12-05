/**
 * Effect UI HTML rendering layer (`effect/ui/html` + StyleX) for Datastar pages and patches.
 *
 * Pure server-rendered views are authored with `effect/ui/html`'s typed `Html.H<never>` builder
 * (`h`) and serialized synchronously to clean HTML strings (no hydration comment wrappers, so
 * Datastar morphing sees exact DOM elements). Full `Html.component` trees can also be rendered
 * via `HtmlServer.renderToHtml` (`renderComponent`).
 */
import type { Effect } from "effect";
import { View } from "effect/ui";
import { Html as EffectHtml, HtmlServer } from "effect/ui/html";
import { timeRender } from "@effect-datastar/datastar/Metrics.ts";
export { joinClasses, sx, sxAttrs, sxClass, x, type StyleInput, type SxResult } from "./sx.ts";

export { EffectHtml, HtmlServer };

/** A single node/child accepted inside arrays and `.children(...)`. */
export type HtmlNode<Msg = never> = View.Content<Msg, never> | string | false | null | undefined;

/** One or more nodes accepted by `Html.render` and component `children` props. */
export type HtmlChildren<Msg = never> = View.Input<Msg, never>;

/** Typed `effect/ui/html` element builder for pure server-rendered views. */
export type HtmlHelper<Msg = never> = EffectHtml.H<Msg>;

/** Custom element builder for `<ds-island>` hosts. */
export const DsIsland = EffectHtml.customElement({ tag: "ds-island" });

/** Shared `effect/ui/html` tag builder for server-rendered views (`h.div`, `h.span`, `h.svg`, ...). */
export const h: EffectHtml.H<never> = Object.assign(Object.create(EffectHtml.tags), {
  text: View.text,
}) as EffectHtml.H<never>;

// ---------------------------------------------------------------------------
// Synchronous HTML serializer for `effect/ui` `View` nodes
// ---------------------------------------------------------------------------

const VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr",
]);

const RAW_TEXT_TAGS = new Set(["script", "style"]);

const TEXT_SPECIAL = /[&<>]/;
const ATTR_SPECIAL = /[&"<>]/;

export const escapeText = (text: string): string =>
  TEXT_SPECIAL.test(text)
    ? text.replace(/[&<>]/g, (ch) => (ch === "&" ? "&amp;" : ch === "<" ? "&lt;" : "&gt;"))
    : text;

export const escapeAttr = (value: string): string =>
  ATTR_SPECIAL.test(value)
    ? value.replace(/[&"<>]/g, (ch) =>
        ch === "&" ? "&amp;" : ch === '"' ? "&quot;" : ch === "<" ? "&lt;" : "&gt;",
      )
    : value;

const serializeAttrs = (
  tag: string,
  attrs: Readonly<Record<string, string>>,
  props: Readonly<Record<string, unknown>>,
): string => {
  const map = new Map<string, string>();
  for (const [name, value] of Object.entries(attrs)) {
    map.set(name, value);
  }
  for (const [name, value] of Object.entries(props)) {
    switch (name) {
      case "value":
        if (tag !== "textarea" && tag !== "select" && value !== undefined) {
          map.set("value", String(value));
        }
        break;
      case "checked":
      case "selected":
      case "open":
        if (value === true) map.set(name, "");
        else map.delete(name);
        break;
      default:
        break;
    }
  }
  let out = "";
  for (const [name, value] of map) {
    out += value === "" ? ` ${name}` : ` ${name}="${escapeAttr(value)}"`;
  }
  return out;
};

const serializeNode = (node: View.Node<unknown, unknown>): string => {
  if (node._tag === "Text") return escapeText(node.text);
  if (node._tag !== "Element") return "";

  const { tag, attrs, props, children } = node;
  const attrStr = serializeAttrs(tag, attrs, props);
  if (VOID_TAGS.has(tag)) return `<${tag}${attrStr}>`;

  if (tag === "textarea" && children.length === 0 && typeof props.value === "string") {
    return `<textarea${attrStr}>${escapeText(props.value)}</textarea>`;
  }

  let inner = "";
  if (RAW_TEXT_TAGS.has(tag)) {
    for (const child of children) {
      if (child._tag === "Text") inner += child.text;
    }
  } else {
    for (const child of children) {
      inner += serializeNode(child);
    }
  }
  return `<${tag}${attrStr}>${inner}</${tag}>`;
};

const serializeNodes = (node: HtmlChildren): string => {
  const nodes = View.children([node]);
  let out = "";
  for (const n of nodes) out += serializeNode(n);
  return out;
};

/** Render an `effect/ui/html` view node to an HTML fragment string (for Datastar patches). */
export const render = (node: HtmlChildren): string => timeRender(() => serializeNodes(node));

export interface DocumentOptions {
  readonly title: string;
  readonly lang?: string | undefined;
  readonly head?: ReadonlyArray<string> | undefined;
  readonly htmlAttrs?: Readonly<Record<string, string>> | undefined;
  readonly bodyAttrs?: Readonly<Record<string, string>> | undefined;
  readonly body: HtmlChildren;
}

const formatRecordAttrs = (record: Readonly<Record<string, string>> | undefined): string => {
  if (!record) return "";
  let out = "";
  for (const [name, value] of Object.entries(record)) {
    out += value === "" ? ` ${name}` : ` ${name}="${escapeAttr(value)}"`;
  }
  return out;
};

/** Render a full HTML document (`<!doctype html>...`) from an `effect/ui/html` body view. */
export const document = (options: DocumentOptions): string => {
  const htmlAttrs = formatRecordAttrs({
    ...(options.lang ? { lang: options.lang } : {}),
    ...options.htmlAttrs,
  });
  const bodyAttrs = formatRecordAttrs(options.bodyAttrs);
  const headExtra = options.head ? options.head.join("") : "";
  const bodyHtml = serializeNodes(options.body);
  return `<!doctype html><html${htmlAttrs}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeText(options.title)}</title>${headExtra}</head><body${bodyAttrs}>${bodyHtml}</body></html>`;
};

/** Render an `effect/ui/html` `Html.component` via `HtmlServer.renderToHtml`. */
export const renderComponent: typeof HtmlServer.renderToHtml = HtmlServer.renderToHtml;

/** Re-export `Effect` type helper for callers building SSR pages with `renderComponent`. */
export type RenderedEffect<Model, R = never> = Effect.Effect<HtmlServer.Rendered<Model>, never, R>;
