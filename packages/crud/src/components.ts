/**
 * Generic, schema-driven CRUD components (pure: props -> `effect/ui/html` views,
 * rendered to HTML on the server).
 */
import * as stylex from "@stylexjs/stylex";
import { DateTime, Schema } from "effect";
import * as ds from "@effect-datastar/datastar/Attrs.ts";
import type { SignalPath } from "@effect-datastar/datastar/Attrs.ts";
import {
  Action,
  type ActionLike,
  raw,
  type Signal,
  Signals,
} from "@effect-datastar/datastar/Expr.ts";
import { Button } from "@effect-datastar/ui/Button.ts";
import { Badge } from "@effect-datastar/ui/display.ts";
import { styles as form, TextArea } from "@effect-datastar/ui/form.ts";
import { h, sxAttrs, type HtmlChildren, type HtmlNode } from "@effect-datastar/ui/Html.ts";
import { Icon } from "@effect-datastar/ui/icons.ts";
import * as Island from "@effect-datastar/ui/islands/Island.ts";
import {
  DateInput,
  Dialog,
  MultiSelect,
  MultiSelectValue,
  Select,
} from "@effect-datastar/ui/islands/islands.ts";
import { styles as overlay } from "@effect-datastar/ui/overlay.ts";
import { shared } from "@effect-datastar/ui/shared.ts";
import {
  color,
  font,
  motion,
  radius,
  shadow,
  size,
  space,
} from "@effect-datastar/ui/theme/tokens.stylex.ts";
import type * as Field from "./Field.ts";
import type { Option } from "./Lookup.ts";
import { type FilterInfo, NULL, rangeKeys } from "./Query.ts";
import * as UrlState from "./UrlState.ts";

const at = (base: SignalPath, ...rest: Array<string>) => [base, ...rest].join(".") as SignalPath;

const stringSignal = (path: SignalPath): Signal<string> =>
  (Signals.from(Schema.Struct({ [path]: Schema.String })) as Record<string, Signal<string>>)[path]!;

const numberSignal = (path: SignalPath): Signal<number> =>
  (Signals.from(Schema.Struct({ [path]: Schema.Number })) as Record<string, Signal<number>>)[path]!;

const booleanSignal = (path: SignalPath): Signal<boolean> =>
  (Signals.from(Schema.Struct({ [path]: Schema.Boolean })) as Record<string, Signal<boolean>>)[
    path
  ]!;

const arraySignal = (path: SignalPath): Signal<ReadonlyArray<unknown>> =>
  (
    Signals.from(Schema.Struct({ [path]: Schema.Array(Schema.Unknown) })) as Record<
      string,
      Signal<ReadonlyArray<unknown>>
    >
  )[path]!;

const unknownSignal = (path: SignalPath): Signal<unknown> =>
  (Signals.from(Schema.Struct({ [path]: Schema.Unknown })) as Record<string, Signal<unknown>>)[
    path
  ]!;

/**
 * Options for a field: from a lookup (relations) when given, otherwise derived
 * from the schema (enum members / yes-no).
 */
export const fieldOptions = (
  field: Field.FieldInfo,
  lookup?: ReadonlyArray<Option>,
): ReadonlyArray<Option> =>
  lookup ??
  (field.kind === "boolean"
    ? [
        { value: "true", label: "Yes" },
        { value: "false", label: "No" },
      ]
    : field.options.map((o) => ({ value: o, label: o })));

/** Lookup options per field key, for relation fields. */
export type Lookups = Readonly<Record<string, ReadonlyArray<Option>>>;

/** Stable DOM ids, so live views can re-render selects whose options come from lookups. */
export const filterId = (prefix: string, key: string) => `${prefix}-filter-${key}`;
export const fieldId = (prefix: string, key: string) => `${prefix}-field-${key}`;

// ---------------------------------------------------------------------------
// Filters (native controls)
// ---------------------------------------------------------------------------

export const FilterSelect = (props: {
  readonly prefix: string;
  readonly filter: FilterInfo;
  readonly query: SignalPath;
  readonly lookup?: ReadonlyArray<Option> | undefined;
}): HtmlNode => {
  const f = props.filter;
  return h.select
    .id(filterId(props.prefix, f.key))
    .attrs(sxAttrs(shared.control, styles.select))
    .attrs(
      ds.merge(
        ds.bind(at(props.query, "filters", f.key)),
        ds.on("change", numberSignal(at(props.query, "page")).set(1).toExpr()),
      ),
    )
    .children(
      h.option.attr("value", "").children("All"),
      f.nullable ? h.option.attr("value", NULL).children("None") : undefined,
      ...fieldOptions(f, props.lookup).map((o) =>
        h.option.attr("value", o.value).children(o.label),
      ),
    );
};

export const FilterBar = (props: {
  readonly prefix: string;
  readonly filters: ReadonlyArray<FilterInfo>;
  readonly query: SignalPath;
  readonly lookups?: Lookups | undefined;
}): HtmlNode => {
  const page = numberSignal(at(props.query, "page"));
  const typing = UrlState.typing(props.prefix);
  return h.div.attrs(sxAttrs(styles.filters)).children(
    ...props.filters.map((f) =>
      f.operator === "range"
        ? RangeFilter({ prefix: props.prefix, filter: f, query: props.query })
        : h.label.attrs(sxAttrs(styles.filter)).children(
            h.span.attrs(sxAttrs(styles.filterLabel)).children(f.label),
            f.operator === "contains"
              ? h.span.attrs(sxAttrs(styles.search)).children(
                  Icon(h, { name: "search", size: 14, xstyle: styles.searchIcon }),
                  h.input
                    .attr("type", "search")
                    .attr("placeholder", `Search ${f.label.toLowerCase()}…`)
                    .attrs(sxAttrs(shared.control, styles.searchInput))
                    .attrs(
                      ds.merge(
                        ds.bind(at(props.query, "filters", f.key)),
                        ds.on("input", Action.seq(page.set(1), typing.input).toExpr()),
                        ds.on("blur", typing.blur.toExpr()),
                      ),
                    ),
                )
              : FilterSelect({
                  prefix: props.prefix,
                  filter: f,
                  query: props.query,
                  lookup: props.lookups?.[f.key],
                }),
          ),
    ),
  );
};

export const RangeFilter = (props: {
  readonly prefix: string;
  readonly filter: FilterInfo;
  readonly query: SignalPath;
}): HtmlNode => {
  const f = props.filter;
  const [from, to] = rangeKeys(f.key);
  const resetPage = numberSignal(at(props.query, "page")).set(1).toExpr();
  return h.div
    .attr("role", "group")
    .attr("aria-label", f.label)
    .attrs(sxAttrs(styles.filter, styles.range))
    .children(
      h.span.attrs(sxAttrs(styles.filterLabel)).children(f.label),
      h.span.attrs(sxAttrs(styles.rangeInputs)).children(
        Island.Mount(h, {
          island: DateInput,
          id: filterId(props.prefix, from),
          props: { label: `${f.label} from`, placeholder: "From" },
          attrs: ds.merge(ds.bind(at(props.query, "filters", from)), ds.on("change", resetPage)),
        }),
        Island.Mount(h, {
          island: DateInput,
          id: filterId(props.prefix, to),
          props: { label: `${f.label} to`, placeholder: "To" },
          attrs: ds.merge(ds.bind(at(props.query, "filters", to)), ds.on("change", resetPage)),
        }),
      ),
    );
};

// ---------------------------------------------------------------------------
// Table
// ---------------------------------------------------------------------------

const formatValue = (value: unknown): string => {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "✓" : "✗";
  if (DateTime.isDateTime(value)) return DateTime.formatIso(value).slice(0, 16).replace("T", " ");
  if (Array.isArray(value)) return value.join(", ");
  return String(value);
};

export const CellValue = (props: {
  readonly field: Field.FieldInfo;
  readonly value: unknown;
}): HtmlNode => {
  const { field, value } = props;
  if (value === null || value === undefined)
    return h.span.attrs(sxAttrs(shared.subtle)).children("—");
  if (typeof value === "boolean") {
    return Badge(h, { tone: value ? "success" : "neutral", children: value ? "Yes" : "No" });
  }
  if (field.kind === "enum") return Badge(h, { tone: "accent", children: String(value) });
  if (DateTime.isDateTime(value) || field.kind === "date") {
    return h.span.attrs(sxAttrs(styles.date)).children(formatValue(value));
  }
  if (field.widget === "color" && typeof value === "string") {
    return h.span
      .attrs(sxAttrs(styles.colorValue))
      .children(
        h.span
          .attr("aria-hidden", "true")
          .attrs(sxAttrs(styles.swatch))
          .attr("style", `background-color:${value}`),
        h.span.attrs(sxAttrs(shared.mono)).children(value),
      );
  }
  return h.span.children(formatValue(value));
};

export const Chips = (props: {
  readonly values: ReadonlyArray<unknown>;
  readonly options: ReadonlyArray<Option>;
}): HtmlNode => {
  if (props.values.length === 0) return h.span.attrs(sxAttrs(shared.subtle)).children("—");
  const byValue = new Map(props.options.map((o) => [o.value, o]));
  return h.span.attrs(sxAttrs(styles.chips)).children(
    ...props.values.map((v) => {
      const option = byValue.get(String(v));
      const tintStyle =
        option?.color === undefined
          ? undefined
          : `background-color:color-mix(in srgb, ${option.color} 16%, transparent);border-color:color-mix(in srgb, ${option.color} 50%, transparent)`;
      const dot =
        option?.color === undefined
          ? h.span.attr("aria-hidden", "true").attrs(sxAttrs(styles.chipDot))
          : h.span
              .attr("aria-hidden", "true")
              .attrs(sxAttrs(styles.chipDot))
              .attr("style", `background-color:${option.color}`);
      const label = option?.label ?? "?";
      if (option?.href) {
        let a = h.a
          .attr("href", option.href)
          .attr("data-chip", "")
          .attrs(sxAttrs(styles.chip, styles.chipLink));
        if (tintStyle) a = a.attr("style", tintStyle);
        return a.children(dot, label);
      }
      let span = h.span.attr("data-chip", "").attrs(sxAttrs(styles.chip));
      if (tintStyle) span = span.attr("style", tintStyle);
      return span.children(dot, label);
    }),
  );
};

export const SortHeader = (props: {
  readonly field: Field.FieldInfo;
  readonly query: SignalPath;
  readonly current: { readonly sort: string; readonly dir: "asc" | "desc" };
}): HtmlNode => {
  const sort = stringSignal(at(props.query, "sort"));
  const dir = stringSignal(at(props.query, "dir"));
  const active = props.current.sort === props.field.key;
  const clickExpr = `if (${sort.eq(props.field.key).toExpr()}) { ${dir.set(dir.eq("asc").ternary("desc", "asc")).toExpr()} } else { ${Action.seq(sort.set(props.field.key), dir.set("asc")).toExpr()} }`;
  return h.th
    .attr("aria-sort", active ? (props.current.dir === "asc" ? "ascending" : "descending") : "none")
    .attrs(sxAttrs(styles.th))
    .children(
      h.button
        .attr("type", "button")
        .attrs(sxAttrs(styles.sort, shared.focusRing, active && styles.sortActive))
        .attrs(ds.on("click", clickExpr))
        .children(
          props.field.label,
          Icon(h, {
            name: active ? (props.current.dir === "asc" ? "arrowUp" : "arrowDown") : "arrowUpDown",
            size: 13,
            xstyle: active ? styles.sortIconActive : styles.sortIcon,
          }),
        ),
    );
};

export interface Column<A> {
  readonly field: Field.FieldInfo;
  readonly sortable: boolean;
  readonly render?: ((row: A) => HtmlNode) | undefined;
}

export interface Select<A> {
  readonly header: HtmlNode;
  readonly cell: (row: A) => HtmlNode;
}

export const TableRow = <A extends object>(props: {
  readonly row: A;
  readonly columns: ReadonlyArray<Column<A>>;
  readonly rowId: (row: A) => string;
  readonly actions?: ((row: A) => HtmlNode) | undefined;
  readonly select?: Select<A> | undefined;
}): HtmlNode =>
  h.tr
    .id(props.rowId(props.row))
    .attrs(sxAttrs(styles.tr))
    .children(
      props.select
        ? h.td.attrs(sxAttrs(styles.td, styles.check)).children(props.select.cell(props.row))
        : undefined,
      ...props.columns.map((c) =>
        h.td.attrs(sxAttrs(styles.td)).children(
          c.render
            ? c.render(props.row)
            : CellValue({
                field: c.field,
                value: (props.row as Record<string, unknown>)[c.field.key],
              }),
        ),
      ),
      props.actions
        ? h.td.attrs(sxAttrs(styles.td, styles.actions)).children(props.actions(props.row))
        : undefined,
    );

export const Table = <A extends object>(props: {
  readonly id: string;
  readonly columns: ReadonlyArray<Column<A>>;
  readonly rows: ReadonlyArray<A>;
  readonly rowId: (row: A) => string;
  readonly query: SignalPath;
  readonly current: { readonly sort: string; readonly dir: "asc" | "desc" };
  readonly actions?: ((row: A) => HtmlNode) | undefined;
  readonly select?: Select<A> | undefined;
}): HtmlNode =>
  h.div.attrs(sxAttrs(styles.scroll)).children(
    h.table
      .id(props.id)
      .attrs(sxAttrs(styles.table))
      .children(
        h.thead.children(
          h.tr.children(
            props.select
              ? h.th.attrs(sxAttrs(styles.th, styles.check)).children(props.select.header)
              : undefined,
            ...props.columns.map((c) =>
              c.sortable
                ? SortHeader({ field: c.field, query: props.query, current: props.current })
                : h.th.attrs(sxAttrs(styles.th)).children(c.field.label),
            ),
            props.actions
              ? h.th
                  .attrs(sxAttrs(styles.th))
                  .children(h.span.attrs(sxAttrs(shared.visuallyHidden)).children("Actions"))
              : undefined,
          ),
        ),
        h.tbody.children(
          props.rows.length === 0
            ? h.tr.children(
                h.td
                  .attr("colspan", String(props.columns.length + 1 + (props.select ? 1 : 0)))
                  .attrs(sxAttrs(styles.td, styles.empty))
                  .children("Nothing matches these filters."),
              )
            : props.rows.map((row) =>
                TableRow({
                  row,
                  columns: props.columns,
                  rowId: props.rowId,
                  actions: props.actions,
                  select: props.select,
                }),
              ),
        ),
      ),
  );

export const RowActions = (props: {
  readonly edit: ActionLike | string;
  readonly remove: ActionLike | string;
}): HtmlNode =>
  h.span.attrs(sxAttrs(styles.rowActions)).children(
    Button(h, {
      variant: "ghost",
      size: "sm",
      icon: "edit",
      attrs: ds.on("click", Action.raw(props.edit).toExpr()),
      children: "Edit",
    }),
    Button(h, {
      variant: "ghost",
      size: "sm",
      icon: "trash",
      xstyle: styles.dangerText,
      attrs: ds.on("click", Action.raw(props.remove).toExpr()),
      children: "Delete",
    }),
  );

export const TablePanel = (props: {
  readonly id: string;
  readonly busy?: boolean | undefined;
  readonly children: HtmlChildren;
}): HtmlNode => {
  let el = h.section.id(props.id).attrs(sxAttrs(styles.panel));
  if (props.busy) el = el.attr("aria-busy", "true");
  return el.children(props.children);
};

// ---------------------------------------------------------------------------
// Pagination
// ---------------------------------------------------------------------------

export const Pagination = (props: {
  readonly id: string;
  readonly query: SignalPath;
  readonly page: number;
  readonly pages: number;
  readonly total: number;
  readonly pageSizes: ReadonlyArray<number>;
}): HtmlNode => {
  const page = numberSignal(at(props.query, "page"));
  const pageBtn = (p: {
    readonly to: number;
    readonly disabled: boolean;
    readonly label: string;
    readonly icon: "chevronsLeft" | "chevronLeft" | "chevronRight" | "chevronsRight";
  }): HtmlNode => {
    let btn = h.button
      .attr("type", "button")
      .attr("aria-label", p.label)
      .attr("title", p.label)
      .attrs(sxAttrs(styles.pageButton, shared.focusRing))
      .attrs(ds.on("click", page.set(p.to).toExpr()));
    if (p.disabled) btn = btn.attr("disabled", "");
    return btn.children(Icon(h, { name: p.icon, size: 15 }));
  };
  return h.nav
    .id(props.id)
    .attr("aria-label", "Pagination")
    .attrs(sxAttrs(styles.pagination))
    .children(
      h.span.attr("data-total", "").attrs(sxAttrs(styles.total)).children(`${props.total} total`),
      h.span.attrs(sxAttrs(styles.pages)).children(
        pageBtn({ to: 1, disabled: props.page <= 1, label: "First page", icon: "chevronsLeft" }),
        pageBtn({
          to: props.page - 1,
          disabled: props.page <= 1,
          label: "Previous page",
          icon: "chevronLeft",
        }),
        h.span
          .attr("data-page", "")
          .attrs(sxAttrs(styles.pageText))
          .children(`Page ${props.page} of ${props.pages}`),
        pageBtn({
          to: props.page + 1,
          disabled: props.page >= props.pages,
          label: "Next page",
          icon: "chevronRight",
        }),
        pageBtn({
          to: props.pages,
          disabled: props.page >= props.pages,
          label: "Last page",
          icon: "chevronsRight",
        }),
      ),
      h.label.attrs(sxAttrs(styles.perPage)).children(
        "Per page",
        h.select
          .attrs(sxAttrs(shared.control, styles.select, styles.perPageSelect))
          .attrs(
            ds.merge(ds.bind(at(props.query, "pageSize")), ds.on("change", page.set(1).toExpr())),
          )
          .children(
            ...props.pageSizes.map((n) => h.option.attr("value", String(n)).children(String(n))),
          ),
      ),
    );
};

// ---------------------------------------------------------------------------
// Form
// ---------------------------------------------------------------------------

interface FieldProps {
  readonly prefix: string;
  readonly field: Field.FieldInfo;
  readonly draft: SignalPath;
  readonly errors: SignalPath;
  readonly lookup?: ReadonlyArray<Option> | undefined;
}

const invalidExpr = (props: FieldProps): string =>
  `${stringSignal(at(props.errors, props.field.key)).toExpr()} ? 'true' : 'false'`;

export const FieldSelect = (props: FieldProps): HtmlNode => {
  const id = fieldId(props.prefix, props.field.key);
  const fieldPath = at(props.draft, props.field.key);
  const invalid = invalidExpr(props);
  if (props.field.kind === "ids") {
    const ids = arraySignal(fieldPath);
    return Island.Mount(h, {
      island: MultiSelect,
      id,
      props: {
        options: (props.lookup ?? []).map((o) =>
          o.color === undefined
            ? { value: o.value, label: o.label }
            : { value: o.value, label: o.label, color: o.color },
        ),
        label: props.field.label,
      },
      attrs: ds.merge(
        ds.attr(MultiSelectValue, `JSON.stringify(${ids.toExpr()})`),
        ds.attr("aria-invalid", invalid),
        ds.on("change", ids.set(raw<ReadonlyArray<unknown>>("[...evt.target.value]")).toExpr()),
      ),
    });
  }
  return Island.Mount(h, {
    island: Select,
    id,
    props: {
      options: fieldOptions(props.field, props.lookup).map((o) => ({
        value: o.value,
        label: o.label,
      })),
      label: props.field.label,
      emptyLabel: props.field.nullable ? `No ${props.field.label.toLowerCase()}` : undefined,
    },
    attrs: ds.merge(ds.bind(fieldPath), ds.attr("aria-invalid", invalid)),
  });
};

const FieldError = (props: { readonly error: SignalPath }): HtmlNode =>
  h.small
    .attr("aria-live", "polite")
    .attrs(sxAttrs(form.error, styles.fieldError))
    .attrs(ds.text(stringSignal(props.error).toExpr()));

const islandWidgets: ReadonlyArray<Field.FieldInfo["widget"]> = ["select", "multiselect", "date"];

export const FormField = (props: FieldProps): HtmlNode => {
  const f = props.field;
  const id = fieldId(props.prefix, f.key);
  const fieldPath = at(props.draft, f.key);
  const invalid = invalidExpr(props);
  const error = at(props.errors, f.key);
  if (f.widget === "checkbox" || f.widget === "switch") {
    const isSwitch = f.widget === "switch";
    return h.div
      .attrs(sxAttrs(form.field))
      .children(
        h.label
          .attrs(sxAttrs(isSwitch ? form.switchRow : form.check))
          .children(
            !isSwitch
              ? h.input
                  .id(id)
                  .attr("type", "checkbox")
                  .attrs(sxAttrs(form.checkbox, shared.focusRing))
                  .attrs(ds.bind(fieldPath))
              : undefined,
            h.span.attrs(sxAttrs(form.label)).children(f.label),
            isSwitch
              ? h.input
                  .id(id)
                  .attr("type", "checkbox")
                  .attr("role", "switch")
                  .attrs(sxAttrs(form.switch, shared.focusRing))
                  .attrs(ds.bind(fieldPath))
              : undefined,
          ),
        FieldError({ error }),
      );
  }
  const input: HtmlNode = (() => {
    switch (f.widget) {
      case "select":
      case "multiselect":
        return FieldSelect(props);
      case "date":
        return Island.Mount(h, {
          island: DateInput,
          id,
          props: { label: f.label, placeholder: "No date" },
          attrs: ds.merge(ds.bind(fieldPath), ds.attr("aria-invalid", invalid)),
        });
      case "textarea":
        return TextArea(h, {
          id,
          rows: 3,
          attrs: ds.merge(ds.bind(fieldPath), ds.attr("aria-invalid", invalid)),
        });
      case "color":
        return h.input
          .id(id)
          .attr("type", "color")
          .attrs(sxAttrs(shared.control, styles.color))
          .attrs(ds.merge(ds.bind(fieldPath), ds.attr("aria-invalid", invalid)));
      case "readonly":
        return h.input
          .id(id)
          .attr("disabled", "")
          .attrs(sxAttrs(shared.control))
          .attrs(ds.bind(fieldPath));
      default:
        return h.input
          .id(id)
          .attr("type", f.widget)
          .attrs(sxAttrs(shared.control))
          .attrs(ds.merge(ds.bind(fieldPath), ds.attr("aria-invalid", invalid)));
    }
  })();
  const wrapper = islandWidgets.includes(f.widget) ? h.div : h.label;
  return wrapper
    .attrs(sxAttrs(form.field))
    .children(h.span.attrs(sxAttrs(form.label)).children(f.label), input, FieldError({ error }));
};

// ---------------------------------------------------------------------------
// Dialog + toast
// ---------------------------------------------------------------------------

export const FormDialog = (props: {
  readonly prefix: string;
  readonly noun: string;
  readonly fields: ReadonlyArray<Field.FieldInfo>;
  readonly draft: SignalPath;
  readonly errors: SignalPath;
  readonly open: SignalPath;
  readonly submit: ActionLike | string;
  readonly lookups?: Lookups | undefined;
}): HtmlNode => {
  const open = booleanSignal(props.open);
  const draftId = unknownSignal(at(props.draft, "id"));
  const titleId = `${props.prefix}-dialog-title`;
  return Island.Mount(h, {
    island: Dialog,
    id: `${props.prefix}-dialog`,
    props: { labelledBy: titleId },
    attrs: ds.merge(ds.attr("open", open.toExpr()), ds.on("close", open.set(false).toExpr())),
    display: "contents",
    content: h.form
      .attr("novalidate", "")
      .attrs(sxAttrs(styles.form))
      .attrs(ds.on("submit", Action.raw(props.submit).toExpr(), { prevent: true }))
      .children(
        h.h2
          .id(titleId)
          .attrs(sxAttrs(overlay.dialogTitle))
          .attrs(
            ds.text(
              draftId
                .isNotNull()
                .and(draftId.neq(""))
                .ternary(`Edit ${props.noun}`, `New ${props.noun}`)
                .toExpr(),
            ),
          ),
        ...props.fields.map((field) =>
          FormField({
            prefix: props.prefix,
            field,
            draft: props.draft,
            errors: props.errors,
            lookup: props.lookups?.[field.key],
          }),
        ),
        h.footer.attrs(sxAttrs(styles.dialogActions)).children(
          Button(h, {
            variant: "ghost",
            attrs: ds.on("click", open.set(false).toExpr()),
            children: "Cancel",
          }),
          Button(h, {
            type: "submit",
            variant: "primary",
            children: "Save",
          }),
        ),
      ),
  });
};

export const Toast = (
  props: { readonly message?: string | undefined; readonly kind?: "ok" | "error" | undefined } = {},
): HtmlNode =>
  props.message === undefined
    ? h.div.id("toast")
    : h.div
        .id("toast")
        .attr("role", "status")
        .attrs(sxAttrs(styles.toast, props.kind === "error" && styles.toastError))
        .children(
          Icon(h, { name: props.kind === "error" ? "alert" : "check", size: 16 }),
          props.message,
        );

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const fade = stylex.keyframes({
  "0%": { opacity: 0, transform: "translateY(8px)" },
  "8%": { opacity: 1, transform: "none" },
  "80%": { opacity: 1, transform: "none" },
  "100%": { opacity: 0, visibility: "hidden" },
});

const chevron =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2380808b' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")";

const styles = stylex.create({
  filters: {
    display: "flex",
    flexWrap: "wrap",
    gap: space["--dw-space-3"],
    marginBottom: space["--dw-space-4"],
  },
  filter: {
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    minWidth: "170px",
    flexGrow: 1,
    flexBasis: "170px",
  },
  filterLabel: {
    fontSize: font["--dw-text-xs"],
    fontWeight: font["--dw-weight-medium"],
    color: color["--dw-text-muted"],
  },
  search: { position: "relative", display: "block" },
  searchIcon: {
    position: "absolute",
    insetInlineStart: "11px",
    top: "50%",
    transform: "translateY(-50%)",
    color: color["--dw-text-subtle"],
    pointerEvents: "none",
  },
  searchInput: { paddingInlineStart: "32px" },
  select: {
    appearance: "none",
    paddingInlineEnd: "32px",
    backgroundImage: chevron,
    backgroundRepeat: "no-repeat",
    backgroundPosition: "right 10px center",
    backgroundSize: "16px",
    cursor: "pointer",
  },
  panel: {
    backgroundColor: color["--dw-surface"],
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: color["--dw-border"],
    borderRadius: radius["--dw-radius-lg"],
    boxShadow: shadow["--dw-shadow-md"],
    overflow: "hidden",
  },
  scroll: { overflowX: "auto" },
  table: { width: "100%", borderCollapse: "collapse", fontSize: font["--dw-text-md"] },
  th: {
    textAlign: "start",
    paddingBlock: "10px",
    paddingInline: space["--dw-space-4"],
    backgroundColor: color["--dw-surface-muted"],
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: color["--dw-border"],
    fontSize: font["--dw-text-xs"],
    fontWeight: font["--dw-weight-medium"],
    color: color["--dw-text-muted"],
    whiteSpace: "nowrap",
  },
  sort: {
    display: "inline-flex",
    alignItems: "center",
    gap: space["--dw-space-1"],
    padding: 0,
    borderWidth: 0,
    borderRadius: radius["--dw-radius-sm"],
    backgroundColor: "transparent",
    color: { default: "inherit", ":hover": color["--dw-text"] },
    font: "inherit",
    cursor: "pointer",
  },
  sortActive: { color: color["--dw-text"] },
  sortIcon: { color: color["--dw-text-subtle"] },
  sortIconActive: { color: color["--dw-accent"] },
  tr: {
    backgroundColor: { default: "transparent", ":hover": color["--dw-surface-muted"] },
    transitionProperty: "background-color",
    transitionDuration: motion["--dw-duration-fast"],
  },
  td: {
    paddingBlock: "10px",
    paddingInline: space["--dw-space-4"],
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: color["--dw-border"],
    verticalAlign: "middle",
  },
  actions: { textAlign: "end", whiteSpace: "nowrap", paddingBlock: "6px" },
  check: { width: "1%", paddingInlineEnd: 0, lineHeight: 0 },
  rowActions: { display: "inline-flex", gap: space["--dw-space-1"] },
  dangerText: { color: { default: color["--dw-danger"], ":hover": color["--dw-danger"] } },
  empty: {
    textAlign: "center",
    color: color["--dw-text-muted"],
    paddingBlock: space["--dw-space-10"],
  },
  date: {
    fontVariantNumeric: "tabular-nums",
    color: color["--dw-text-muted"],
    whiteSpace: "nowrap",
  },
  range: { flexGrow: 2, flexBasis: "300px" },
  rangeInputs: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: space["--dw-space-2"] },
  color: { paddingBlock: "3px", paddingInline: "4px", width: "72px", cursor: "pointer" },
  colorValue: { display: "inline-flex", alignItems: "center", gap: space["--dw-space-2"] },
  swatch: {
    width: "14px",
    height: "14px",
    borderRadius: radius["--dw-radius-sm"],
    boxShadow: `inset 0 0 0 1px rgb(0 0 0 / 0.12)`,
  },
  chips: { display: "inline-flex", flexWrap: "wrap", gap: "4px" },
  chip: {
    display: "inline-flex",
    alignItems: "center",
    gap: "5px",
    height: "22px",
    paddingInline: "8px",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: color["--dw-border"],
    borderRadius: radius["--dw-radius-full"],
    backgroundColor: color["--dw-neutral-soft"],
    color: color["--dw-text"],
    fontSize: font["--dw-text-xs"],
    fontWeight: font["--dw-weight-medium"],
    whiteSpace: "nowrap",
    textDecoration: "none",
  },
  chipLink: { filter: { default: "none", ":hover": "brightness(0.96)" } },
  chipDot: {
    width: "7px",
    height: "7px",
    borderRadius: radius["--dw-radius-full"],
    backgroundColor: "currentColor",
  },
  pagination: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space["--dw-space-3"],
    paddingBlock: space["--dw-space-3"],
    paddingInline: space["--dw-space-4"],
    color: color["--dw-text-muted"],
    fontSize: font["--dw-text-sm"],
  },
  total: { fontVariantNumeric: "tabular-nums" },
  pages: { display: "flex", alignItems: "center", gap: space["--dw-space-1"] },
  pageText: {
    paddingInline: space["--dw-space-2"],
    fontVariantNumeric: "tabular-nums",
    color: color["--dw-text"],
  },
  pageButton: {
    display: "grid",
    placeItems: "center",
    width: size["--dw-control-sm"],
    height: size["--dw-control-sm"],
    padding: 0,
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: color["--dw-border-strong"],
    borderRadius: radius["--dw-radius-md"],
    backgroundColor: {
      default: color["--dw-surface"],
      ":hover": color["--dw-surface-muted"],
      ":disabled": "transparent",
    },
    color: color["--dw-text"],
    cursor: { default: "pointer", ":disabled": "not-allowed" },
    opacity: { default: 1, ":disabled": 0.45 },
  },
  perPage: { display: "flex", alignItems: "center", gap: space["--dw-space-2"] },
  perPageSelect: { width: "auto", minHeight: size["--dw-control-sm"], paddingBlock: "4px" },
  form: { display: "flex", flexDirection: "column", gap: space["--dw-space-4"] },
  fieldError: { display: { default: "flex", ":empty": "none" } },
  dialogActions: {
    display: "flex",
    justifyContent: "flex-end",
    flexDirection: { default: "row", "@media (max-width: 640px)": "column-reverse" },
    gap: space["--dw-space-2"],
    paddingTop: space["--dw-space-2"],
  },
  toast: {
    position: "fixed",
    insetInlineEnd: space["--dw-space-4"],
    bottom: space["--dw-space-4"],
    zIndex: 10,
    display: "flex",
    alignItems: "center",
    gap: space["--dw-space-2"],
    maxWidth: "min(420px, calc(100vw - 32px))",
    paddingBlock: "10px",
    paddingInline: space["--dw-space-4"],
    borderRadius: radius["--dw-radius-md"],
    backgroundColor: color["--dw-success"],
    color: color["--dw-on-accent"],
    boxShadow: shadow["--dw-shadow-lg"],
    fontWeight: font["--dw-weight-medium"],
    animationName: fade,
    animationDuration: "3s",
    animationFillMode: "forwards",
  },
  toastError: { backgroundColor: color["--dw-danger"], color: color["--dw-on-danger"] },
});
