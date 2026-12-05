/**
 * Bulk actions on a table's selected rows: the selection checkboxes, the bar
 * ("N selected", Delete, "Set role…"), and the toasts that report the outcome.
 */
import * as stylex from "@stylexjs/stylex";
import { Schema } from "effect";
import * as ds from "@effect-datastar/datastar/Attrs.ts";
import type { SignalPath } from "@effect-datastar/datastar/Attrs.ts";
import { Action, E, el, raw, type Signal, Signals } from "@effect-datastar/datastar/Expr.ts";
import { Button } from "@effect-datastar/ui/Button.ts";
import { styles as form } from "@effect-datastar/ui/form.ts";
import { h, sxAttrs, type HtmlNode } from "@effect-datastar/ui/Html.ts";
import { shared } from "@effect-datastar/ui/shared.ts";
import { color, font, radius, space } from "@effect-datastar/ui/theme/tokens.stylex.ts";
import type { Option } from "./Lookup.ts";
import { NULL } from "./Query.ts";

const arraySignal = (path: SignalPath): Signal<ReadonlyArray<unknown>> =>
  (
    Signals.from(Schema.Struct({ [path]: Schema.Array(Schema.Unknown) })) as Record<
      string,
      Signal<ReadonlyArray<unknown>>
    >
  )[path]!;

const stringSignal = (path: SignalPath): Signal<string> =>
  (Signals.from(Schema.Struct({ [path]: Schema.String })) as Record<string, Signal<string>>)[path]!;

/** The signal paths of one table's bulk state. */
export interface Paths {
  /** Selected ids (sent with bulk actions). */
  readonly selection: SignalPath;
  /** Ids on the current page (local). */
  readonly page: SignalPath;
  /** The bulk update to apply: `{ field, value }` (sent with the update). */
  readonly field: SignalPath;
  readonly value: SignalPath;
}

/** Drops selected ids that are no longer on the page. For `data-effect` on the table's section. */
export const prune = (p: Paths): ds.Expr => {
  const sel = arraySignal(p.selection);
  const page = arraySignal(p.page);
  return Action.when(
    sel.some((id) => page.includes(id).not()),
    sel.set(sel.filter((id) => page.includes(id))),
  ).toExpr();
};

/** The header checkbox: selects every row on this page, or none. */
export const SelectAll = (props: { readonly paths: Paths }): HtmlNode => {
  const sel = arraySignal(props.paths.selection);
  const page = arraySignal(props.paths.page);
  return h.input
    .attr("type", "checkbox")
    .attr("aria-label", "Select all on this page")
    .attrs(sxAttrs(form.checkbox, shared.focusRing))
    .attrs(
      ds.merge(
        ds.effect(
          Action.seq(
            el.checked.set(page.nonEmpty().and(page.every((id) => sel.includes(id)))),
            el.indeterminate.set(el.checked.not().and(sel.nonEmpty())),
          ).toExpr(),
        ),
        ds.on(
          "change",
          sel
            .set(el.checked.ternary(raw<ReadonlyArray<unknown>>(`[...${page.toExpr()}]`), []))
            .toExpr(),
        ),
      ),
    );
};

/** A row's checkbox. `id` is the row's id as it appears in the selection signal. */
export const SelectRow = (props: {
  readonly paths: Paths;
  readonly id: unknown;
  readonly label: string;
}): HtmlNode => {
  const sel = arraySignal(props.paths.selection);
  return h.input
    .attr("type", "checkbox")
    .attr("aria-label", `Select ${props.label}`)
    .attrs(sxAttrs(form.checkbox, shared.focusRing))
    .attrs(
      ds.merge(
        ds.effect(el.checked.set(sel.includes(props.id)).toExpr()),
        ds.on("change", sel.toggle(props.id, el.checked).toExpr()),
      ),
    );
};

/** A "Set <field>…" control of the bulk bar. */
export interface Setter {
  readonly key: string;
  readonly label: string;
  readonly options: ReadonlyArray<Option>;
  /** Offers "No <label>" (sent as `null`). */
  readonly nullable: boolean;
}

/**
 * Shown while anything is selected: the count, a "Set <field>…" select per
 * setter (choosing a value applies it), Delete and Clear.
 */
export const Bar = (props: {
  readonly id: string;
  readonly paths: Paths;
  /** The plural noun for the confirm ("users"). */
  readonly plural: string;
  readonly setters: ReadonlyArray<Setter>;
  /** The bulk update action (sends the selection and `field`/`value`). */
  readonly update: ds.Expr;
  /** The bulk delete action (sends the selection). */
  readonly remove: ds.Expr;
}): HtmlNode => {
  const sel = arraySignal(props.paths.selection);
  const field = stringSignal(props.paths.field);
  const value = stringSignal(props.paths.value);
  return h.div
    .id(props.id)
    .attr("role", "toolbar")
    .attr("aria-label", "Bulk actions")
    .attrs(sxAttrs(styles.bar))
    .attr("style", "display:none")
    .attrs(ds.show(sel.nonEmpty().toExpr()))
    .children(
      h.span.attrs(sxAttrs(styles.count)).attrs(ds.text(E`${sel.length} selected`.toExpr())),
      ...props.setters.map((s) =>
        h.select
          .attr("aria-label", `Set ${s.label.toLowerCase()}`)
          .attrs(sxAttrs(shared.control, styles.select))
          .attrs(
            ds.on(
              "change",
              Action.seq(
                Action.when(
                  el.value.neq(""),
                  Action.seq(field.set(s.key), value.set(el.value), props.update),
                ),
                el.value.set(""),
              ).toExpr(),
            ),
          )
          .children(
            h.option.attr("value", "").children(`Set ${s.label.toLowerCase()}…`),
            s.nullable
              ? h.option.attr("value", NULL).children(`No ${s.label.toLowerCase()}`)
              : undefined,
            ...s.options.map((o) => h.option.attr("value", o.value).children(o.label)),
          ),
      ),
      h.span.attrs(sxAttrs(styles.spacer)),
      Button(h, {
        variant: "ghost",
        size: "sm",
        attrs: ds.on("click", sel.clear().toExpr()),
        children: "Clear",
      }),
      Button(h, {
        variant: "danger",
        size: "sm",
        icon: "trash",
        attrs: ds.on(
          "click",
          Action.confirm(E`Delete ${sel.length} selected ${props.plural}?`, props.remove).toExpr(),
        ),
        children: "Delete",
      }),
    );
};

// ---------------------------------------------------------------------------
// Toasts
// ---------------------------------------------------------------------------

export interface Outcome {
  readonly done: number;
  readonly missing: number;
  readonly restricted: number;
}

const gone = (n: number) => `${n} no longer ${n === 1 ? "exists" : "exist"}`;

/**
 * "3 deleted", or with what didn't: "2 deleted, 1 has members" (`restricted`
 * phrases the rows the database kept), "2 deleted, 1 no longer exists".
 */
export const summary = (
  verb: "deleted" | "updated",
  outcome: Outcome,
  restricted: (n: number) => string,
) => {
  const parts = [`${outcome.done} ${verb}`];
  if (outcome.restricted > 0) parts.push(restricted(outcome.restricted));
  if (outcome.missing > 0) parts.push(gone(outcome.missing));
  return {
    message: parts.join(", "),
    kind: outcome.done === 0 ? ("error" as const) : ("ok" as const),
  };
};

const styles = stylex.create({
  bar: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: space["--dw-space-2"],
    paddingBlock: space["--dw-space-2"],
    paddingInline: space["--dw-space-4"],
    backgroundColor: color["--dw-accent-soft"],
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: color["--dw-border"],
    borderTopLeftRadius: radius["--dw-radius-lg"],
    borderTopRightRadius: radius["--dw-radius-lg"],
  },
  count: {
    fontWeight: font["--dw-weight-medium"],
    fontSize: font["--dw-text-sm"],
    marginInlineEnd: space["--dw-space-2"],
  },
  select: { width: "auto", minHeight: "30px", paddingBlock: "4px" },
  spacer: { flexGrow: 1 },
});
