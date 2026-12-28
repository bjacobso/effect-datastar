/**
 * Browser-safe StyleX helpers (`sx`, `sxClass`, `sxAttrs`, `x`) for `effect/ui/html` views
 * and browser islands. Kept separate from `Html.ts` so client bundles never pull in server
 * metrics or `HtmlServer`.
 */
import * as stylex from "@stylexjs/stylex";

export type StyleInput =
  | Readonly<Record<string, unknown>>
  | ReadonlyArray<unknown>
  | false
  | null
  | undefined;

export interface SxResult {
  readonly class: string;
  readonly style?: string | undefined;
}

const serializeInlineStyle = (
  styleObj: Readonly<Record<string, unknown>> | undefined,
): string | undefined => {
  if (!styleObj) return undefined;
  const entries = Object.entries(styleObj).filter(([, v]) => v !== undefined && v !== null);
  if (entries.length === 0) return undefined;
  return entries
    .map(([key, value]) => {
      const cssKey = key.startsWith("--")
        ? key
        : key.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
      return `${cssKey}:${String(value)}`;
    })
    .join(";");
};

/** Compile StyleX styles to `{ class, style? }` for `effect/ui/html` elements. */
export const sx = (...styles: ReadonlyArray<StyleInput>): SxResult => {
  const result = (
    stylex.props as (...args: ReadonlyArray<StyleInput>) => {
      readonly className?: string;
      readonly style?: Readonly<Record<string, unknown>>;
    }
  )(...styles);
  const style = serializeInlineStyle(result.style);
  return style ? { class: result.className ?? "", style } : { class: result.className ?? "" };
};

/** Compile StyleX styles to a `class` string. */
export const sxClass = (...styles: ReadonlyArray<StyleInput>): string => sx(...styles).class;

/** Shorthand alias for `sxClass`, matching `effect-forge`'s `x(...)` convention. */
export const x = sxClass;

/** Compile StyleX styles to an attribute record (`{ class?, style? }`) for `.attrs(...)`. */
export const sxAttrs = (...styles: ReadonlyArray<StyleInput>): Record<string, string> => {
  const { class: cls, style } = sx(...styles);
  const out: Record<string, string> = {};
  if (cls) out.class = cls;
  if (style) out.style = style;
  return out;
};

/** Join non-empty CSS class strings. */
export const joinClasses = (...classes: ReadonlyArray<string | false | null | undefined>): string =>
  classes.filter((c): c is string => typeof c === "string" && c.length > 0).join(" ");
