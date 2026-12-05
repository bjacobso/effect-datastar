import * as stylex from "@stylexjs/stylex";
import type { View } from "effect/ui";
import type { Html as EffectHtml } from "effect/ui/html";
import type { Attrs } from "@effect-datastar/datastar/Attrs.ts";
import { sxAttrs, type HtmlChildren, type StyleInput } from "./Html.ts";
import { Icon, type IconName } from "./icons.ts";
import { shared } from "./shared.ts";
import { color, font, motion, radius, shadow, size, space } from "./theme/tokens.stylex.ts";

export interface ButtonProps<Msg = never> {
  readonly children?: HtmlChildren<Msg> | undefined;
  readonly variant?: "primary" | "secondary" | "ghost" | "danger" | undefined;
  readonly size?: "sm" | "md" | undefined;
  readonly icon?: IconName | undefined;
  readonly busy?: boolean | undefined;
  readonly block?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly type?: "button" | "submit" | "reset" | undefined;
  readonly id?: string | undefined;
  readonly title?: string | undefined;
  readonly ariaLabel?: string | undefined;
  readonly attrs?: Attrs | undefined;
  readonly xstyle?: StyleInput | undefined;
}

export const Button = <Msg = never>(
  h: EffectHtml.H<Msg>,
  props: ButtonProps<Msg>,
): View.Content<Msg> => {
  const variant = props.variant ?? "secondary";
  const buttonSize = props.size ?? "md";
  let btn = h.button
    .attrs(
      sxAttrs(
        stylex.defaultMarker(),
        styles.base,
        shared.focusRing,
        styles[variant],
        buttonSize === "sm" && styles.sm,
        props.block && styles.block,
        props.xstyle,
      ),
    )
    .attr("type", props.type ?? "button");
  if (props.id) btn = btn.id(props.id);
  if (props.title) btn = btn.attr("title", props.title);
  if (props.ariaLabel) btn = btn.attr("aria-label", props.ariaLabel);
  if (props.disabled || props.busy) btn = btn.attr("disabled", "");
  if (props.busy) btn = btn.attr("aria-busy", "true").attr("data-busy", "");
  if (props.attrs) btn = btn.attrs(props.attrs);
  return btn.children(
    props.icon
      ? Icon(h, {
          name: props.icon,
          size: buttonSize === "sm" ? 14 : 16,
          xstyle: styles.idle,
        })
      : undefined,
    Spinner(h, { xstyle: styles.pendingOnly }),
    props.children,
  );
};

export interface IconButtonProps {
  readonly icon: IconName;
  readonly label: string;
  readonly type?: "button" | "submit" | "reset" | undefined;
  readonly disabled?: boolean | undefined;
  readonly id?: string | undefined;
  readonly attrs?: Attrs | undefined;
  readonly xstyle?: StyleInput | undefined;
}

/** A square icon-only button. `label` is its accessible name. */
export const IconButton = <Msg = never>(
  h: EffectHtml.H<Msg>,
  props: IconButtonProps,
): View.Content<Msg> => {
  let btn = h.button
    .attrs(sxAttrs(styles.base, shared.focusRing, styles.ghost, styles.iconOnly, props.xstyle))
    .attr("type", props.type ?? "button")
    .attr("aria-label", props.label)
    .attr("title", props.label);
  if (props.id) btn = btn.id(props.id);
  if (props.disabled) btn = btn.attr("disabled", "");
  if (props.attrs) btn = btn.attrs(props.attrs);
  return btn.children(Icon(h, { name: props.icon }));
};

export const Spinner = <Msg = never>(
  h: EffectHtml.H<Msg>,
  props: { readonly label?: string | undefined; readonly xstyle?: StyleInput | undefined } = {},
): View.Content<Msg> => {
  let el = h.span.attrs(sxAttrs(styles.spinner, props.xstyle));
  if (props.label) {
    el = el.attr("role", "status").attr("aria-label", props.label);
  } else {
    el = el.attr("aria-hidden", "true");
  }
  return el;
};

const spin = stylex.keyframes({ to: { transform: "rotate(360deg)" } });

const styles = stylex.create({
  base: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    gap: space["--dw-space-2"],
    flexShrink: 0,
    height: size["--dw-control-md"],
    paddingInline: "14px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: "transparent",
    borderRadius: radius["--dw-radius-md"],
    fontFamily: "inherit",
    fontSize: font["--dw-text-md"],
    fontWeight: font["--dw-weight-medium"],
    lineHeight: 1,
    whiteSpace: "nowrap",
    textDecoration: "none",
    cursor: { default: "pointer", ":disabled": "not-allowed", "[data-pending]": "progress" },
    opacity: { default: 1, ":disabled": 0.55, "[data-busy]": 1, "[data-pending]": 1 },
    userSelect: "none",
    transitionProperty: "background-color, border-color, color, box-shadow",
    transitionDuration: motion["--dw-duration-fast"],
  },
  primary: {
    backgroundColor: {
      default: color["--dw-accent"],
      ":hover": color["--dw-accent-hover"],
    },
    color: color["--dw-on-accent"],
    boxShadow: "inset 0 1px 0 rgb(255 255 255 / 0.12), 0 1px 2px rgb(16 16 24 / 0.12)",
  },
  secondary: {
    backgroundColor: {
      default: color["--dw-surface"],
      ":hover": color["--dw-surface-muted"],
    },
    borderColor: { default: color["--dw-border-strong"], ":hover": color["--dw-text-subtle"] },
    color: color["--dw-text"],
    boxShadow: shadow["--dw-shadow-sm"],
  },
  ghost: {
    backgroundColor: { default: "transparent", ":hover": color["--dw-neutral-soft"] },
    color: { default: color["--dw-text-muted"], ":hover": color["--dw-text"] },
  },
  danger: {
    backgroundColor: { default: color["--dw-danger"], ":hover": color["--dw-danger-hover"] },
    color: color["--dw-on-danger"],
  },
  sm: {
    height: size["--dw-control-sm"],
    paddingInline: "10px",
    fontSize: font["--dw-text-sm"],
    gap: "6px",
  },
  block: { width: "100%" },
  iconOnly: { width: size["--dw-control-sm"], height: size["--dw-control-sm"], paddingInline: 0 },
  idle: {
    display: {
      default: "block",
      [stylex.when.ancestor("[data-busy]")]: "none",
      [stylex.when.ancestor("[data-pending]")]: "none",
    },
  },
  pendingOnly: {
    display: {
      default: "none",
      [stylex.when.ancestor("[data-busy]")]: "inline-block",
      [stylex.when.ancestor("[data-pending]")]: "inline-block",
    },
  },
  spinner: {
    display: "inline-block",
    width: "14px",
    height: "14px",
    flexShrink: 0,
    borderRadius: radius["--dw-radius-full"],
    borderWidth: "2px",
    borderStyle: "solid",
    borderColor: "currentColor",
    borderRightColor: "transparent",
    opacity: 0.8,
    animationName: spin,
    animationDuration: "0.7s",
    animationTimingFunction: "linear",
    animationIterationCount: "infinite",
  },
});
