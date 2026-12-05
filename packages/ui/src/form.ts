import * as stylex from "@stylexjs/stylex";
import type { View } from "effect/ui";
import type { Html as EffectHtml } from "effect/ui/html";
import type { Attrs } from "@effect-datastar/datastar/Attrs.ts";
import { sxAttrs, type StyleInput } from "./sx.ts";
import { shared } from "./shared.ts";
import { color, font, motion, radius, shadow, space } from "./theme/tokens.stylex.ts";

export interface Option {
  readonly value: string;
  readonly label: string;
}

export interface ColorOption extends Option {
  readonly color?: string | undefined;
}

export interface TextInputProps {
  readonly id?: string | undefined;
  readonly name?: string | undefined;
  readonly type?: string | undefined;
  readonly value?: string | undefined;
  readonly placeholder?: string | undefined;
  readonly required?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly readOnly?: boolean | undefined;
  readonly autoComplete?: string | undefined;
  readonly attrs?: Attrs | undefined;
  readonly xstyle?: StyleInput | undefined;
}

export const TextInput = <Msg = never>(
  h: EffectHtml.H<Msg>,
  props: TextInputProps,
): View.Content<Msg> => {
  let el = h.input.attrs(sxAttrs(shared.control, props.xstyle)).attr("type", props.type ?? "text");
  if (props.id) el = el.id(props.id);
  if (props.name) el = el.attr("name", props.name);
  if (props.value !== undefined) el = el.attr("value", props.value);
  if (props.placeholder) el = el.attr("placeholder", props.placeholder);
  if (props.required) el = el.attr("required", "");
  if (props.disabled) el = el.attr("disabled", "");
  if (props.readOnly) el = el.attr("readonly", "");
  if (props.autoComplete) el = el.attr("autocomplete", props.autoComplete);
  if (props.attrs) el = el.attrs(props.attrs);
  return el;
};

export interface TextAreaProps {
  readonly id?: string | undefined;
  readonly name?: string | undefined;
  readonly value?: string | undefined;
  readonly placeholder?: string | undefined;
  readonly rows?: number | undefined;
  readonly required?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  readonly readOnly?: boolean | undefined;
  readonly attrs?: Attrs | undefined;
  readonly xstyle?: StyleInput | undefined;
}

export const TextArea = <Msg = never>(
  h: EffectHtml.H<Msg>,
  props: TextAreaProps,
): View.Content<Msg> => {
  let el = h.textarea.attrs(sxAttrs(shared.control, styles.textarea, props.xstyle));
  if (props.id) el = el.id(props.id);
  if (props.name) el = el.attr("name", props.name);
  if (props.placeholder) el = el.attr("placeholder", props.placeholder);
  if (props.rows !== undefined) el = el.attr("rows", String(props.rows));
  if (props.required) el = el.attr("required", "");
  if (props.disabled) el = el.attr("disabled", "");
  if (props.readOnly) el = el.attr("readonly", "");
  if (props.attrs) el = el.attrs(props.attrs);
  return props.value !== undefined ? el.value(props.value) : el;
};

const popIn = stylex.keyframes({
  from: { opacity: 0, transform: "translateY(-4px) scale(0.98)" },
  to: { opacity: 1, transform: "none" },
});

export const styles = stylex.create({
  field: { display: "flex", flexDirection: "column", gap: "6px", minWidth: 0 },
  label: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: "6px",
    fontSize: font["--dw-text-md"],
    fontWeight: font["--dw-weight-medium"],
    color: { default: color["--dw-text"], "[data-invalid]": color["--dw-danger"] },
  },
  tag: {
    display: "inline-flex",
    alignItems: "center",
    gap: "3px",
    height: "18px",
    paddingInline: "6px",
    borderRadius: radius["--dw-radius-full"],
    backgroundColor: color["--dw-neutral-soft"],
    color: color["--dw-text-muted"],
    fontSize: "11px",
    fontWeight: font["--dw-weight-medium"],
  },
  requiredTag: { backgroundColor: color["--dw-accent-soft"], color: color["--dw-accent-text"] },
  hint: {
    display: "block",
    fontSize: font["--dw-text-sm"],
    color: color["--dw-text-muted"],
    fontWeight: 400,
  },
  error: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    fontSize: font["--dw-text-sm"],
    fontWeight: font["--dw-weight-medium"],
    color: color["--dw-danger"],
  },
  textarea: { minHeight: "84px", maxHeight: "320px", resize: "vertical", fieldSizing: "content" },
  check: {
    display: "flex",
    alignItems: "flex-start",
    gap: space["--dw-space-3"],
    cursor: { default: "pointer", ":has(:disabled)": "not-allowed" },
    opacity: { default: 1, ":has(:disabled)": 0.6 },
  },
  checkText: { display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 },
  checkbox: {
    appearance: "none",
    display: "grid",
    placeItems: "center",
    flexShrink: 0,
    width: "18px",
    height: "18px",
    margin: 0,
    marginTop: "1px",
    padding: 0,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: { default: color["--dw-border-strong"], ":checked": color["--dw-accent"] },
    borderRadius: "5px",
    backgroundColor: { default: color["--dw-surface"], ":checked": color["--dw-accent"] },
    backgroundImage: {
      default: "none",
      ":checked":
        "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 6 9 17l-5-5'/%3E%3C/svg%3E\")",
    },
    backgroundSize: "12px",
    backgroundPosition: "center",
    backgroundRepeat: "no-repeat",
    cursor: "pointer",
    transitionProperty: "background-color, border-color",
    transitionDuration: motion["--dw-duration-fast"],
  },
  trigger: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space["--dw-space-2"],
    textAlign: "start",
    cursor: "pointer",
  },
  triggerValue: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: { default: "inherit", "[data-placeholder]": color["--dw-text-subtle"] },
  },
  triggerIcon: { color: color["--dw-text-subtle"] },
  positioner: {
    margin: 0,
    padding: 0,
    borderWidth: 0,
    backgroundColor: "transparent",
    overflow: "visible",
  },
  popup: {
    margin: 0,
    padding: space["--dw-space-1"],
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: color["--dw-border"],
    borderRadius: radius["--dw-radius-md"],
    backgroundColor: color["--dw-surface-raised"],
    color: color["--dw-text"],
    boxShadow: shadow["--dw-shadow-lg"],
    animationName: popIn,
    animationDuration: motion["--dw-duration-fast"],
    animationTimingFunction: motion["--dw-ease-out"],
    opacity: { default: 1, "[data-ending-style]": 0 },
    transitionProperty: "opacity",
    transitionDuration: motion["--dw-duration-fast"],
  },
  listPopup: {
    minWidth: "var(--anchor-width)",
    maxHeight: "min(320px, var(--available-height))",
    overflowY: "auto",
  },
  option: {
    display: "flex",
    alignItems: "center",
    gap: space["--dw-space-2"],
    minHeight: "32px",
    paddingInline: space["--dw-space-2"],
    borderRadius: radius["--dw-radius-sm"],
    fontSize: font["--dw-text-md"],
    cursor: "pointer",
    outline: "none",
    backgroundColor: { default: "transparent", "[data-highlighted]": color["--dw-neutral-soft"] },
    color: { default: color["--dw-text"], "[data-disabled]": color["--dw-text-subtle"] },
  },
  optionText: { flexGrow: 1, minWidth: 0 },
  optionMuted: { color: color["--dw-text-muted"] },
  optionCheck: { color: color["--dw-accent-text"] },
  empty: {
    display: "block",
    padding: { default: space["--dw-space-2"], ":empty": 0 },
    color: color["--dw-text-muted"],
  },
  inputWithButton: { position: "relative", display: "flex", alignItems: "center", width: "100%" },
  comboInput: { paddingInlineEnd: "40px" },
  inlineButton: {
    position: "absolute",
    insetInlineEnd: "4px",
    display: "grid",
    placeItems: "center",
    width: "28px",
    height: "28px",
    padding: 0,
    borderWidth: 0,
    borderRadius: radius["--dw-radius-sm"],
    backgroundColor: { default: "transparent", ":hover": color["--dw-neutral-soft"] },
    color: color["--dw-text-muted"],
    cursor: "pointer",
  },
  calendar: { padding: space["--dw-space-3"], width: "max-content" },
  calendarHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space["--dw-space-2"],
    marginBottom: space["--dw-space-2"],
  },
  calendarHeading: { fontWeight: font["--dw-weight-semibold"], fontSize: font["--dw-text-md"] },
  calendarNav: {
    display: "grid",
    placeItems: "center",
    width: "28px",
    height: "28px",
    padding: 0,
    borderWidth: 0,
    borderRadius: radius["--dw-radius-sm"],
    backgroundColor: { default: "transparent", ":hover": color["--dw-neutral-soft"] },
    color: { default: color["--dw-text-muted"], "[data-disabled]": color["--dw-border-strong"] },
    cursor: "pointer",
  },
  calendarGrid: { borderCollapse: "collapse" },
  weekday: {
    width: "36px",
    height: "28px",
    fontSize: font["--dw-text-xs"],
    fontWeight: font["--dw-weight-medium"],
    color: color["--dw-text-subtle"],
  },
  day: {
    width: "36px",
    height: "34px",
    padding: 0,
    borderWidth: 0,
    borderRadius: radius["--dw-radius-sm"],
    fontSize: font["--dw-text-sm"],
    fontVariantNumeric: "tabular-nums",
    cursor: { default: "pointer", "[data-disabled]": "not-allowed" },
    backgroundColor: {
      default: "transparent",
      ":hover": color["--dw-neutral-soft"],
      "[data-selected]": color["--dw-accent"],
    },
    color: {
      default: color["--dw-text"],
      "[data-outside]": color["--dw-text-subtle"],
      "[data-disabled]": color["--dw-border-strong"],
      "[data-today]": color["--dw-accent-text"],
      "[data-selected]": color["--dw-on-accent"],
    },
    fontWeight: { default: 400, "[data-today]": font["--dw-weight-semibold"] },
  },
  chips: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "4px",
    paddingBlock: "4px",
    paddingInlineStart: "6px",
    paddingInlineEnd: "40px",
    cursor: "text",
    borderColor: {
      default: color["--dw-border-strong"],
      ":hover": color["--dw-text-subtle"],
      ":focus-within": color["--dw-accent"],
      "[data-invalid]": color["--dw-danger"],
    },
    boxShadow: { default: "none", ":focus-within": `0 0 0 3px ${color["--dw-focus-ring"]}` },
  },
  chip: {
    display: "inline-flex",
    alignItems: "center",
    gap: "2px",
    height: "24px",
    paddingInlineStart: "8px",
    paddingInlineEnd: "2px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: color["--dw-border"],
    borderRadius: radius["--dw-radius-full"],
    backgroundColor: color["--dw-neutral-soft"],
    color: color["--dw-text"],
    fontSize: font["--dw-text-sm"],
    fontWeight: font["--dw-weight-medium"],
    outline: { default: "none", "[data-highlighted]": `2px solid ${color["--dw-accent"]}` },
  },
  chipRemove: {
    display: "grid",
    placeItems: "center",
    width: "18px",
    height: "18px",
    padding: 0,
    borderWidth: 0,
    borderRadius: radius["--dw-radius-full"],
    backgroundColor: { default: "transparent", ":hover": color["--dw-neutral-soft"] },
    color: color["--dw-text-muted"],
    cursor: "pointer",
  },
  chipsInput: {
    flexGrow: 1,
    minWidth: "80px",
    minHeight: "26px",
    padding: 0,
    paddingInlineStart: "4px",
    borderWidth: 0,
    outline: "none",
    backgroundColor: "transparent",
    color: "inherit",
    font: "inherit",
  },
  swatch: {
    flexShrink: 0,
    width: "10px",
    height: "10px",
    borderRadius: radius["--dw-radius-full"],
  },
  switchRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space["--dw-space-4"],
    cursor: "pointer",
  },
  switch: {
    appearance: "none",
    flexShrink: 0,
    width: "36px",
    height: "20px",
    margin: 0,
    borderWidth: 0,
    borderRadius: radius["--dw-radius-full"],
    backgroundColor: { default: color["--dw-border-strong"], ":checked": color["--dw-accent"] },
    backgroundImage:
      "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Ccircle cx='8' cy='8' r='8' fill='white'/%3E%3C/svg%3E\")",
    backgroundRepeat: "no-repeat",
    backgroundSize: "16px 16px",
    backgroundPosition: { default: "2px center", ":checked": "18px center" },
    boxShadow: "inset 0 1px 2px rgb(0 0 0 / 0.12)",
    cursor: { default: "pointer", ":disabled": "not-allowed" },
    opacity: { default: 1, ":disabled": 0.55 },
    transitionProperty: "background-color, background-position",
    transitionDuration: motion["--dw-duration-normal"],
    transitionTimingFunction: motion["--dw-ease-out"],
  },
});
