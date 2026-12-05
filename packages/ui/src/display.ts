import * as stylex from "@stylexjs/stylex";
import type { View } from "effect/ui";
import type { Html as EffectHtml } from "effect/ui/html";
import { sxAttrs, type HtmlChildren, type HtmlNode, type StyleInput } from "./Html.ts";
import { Icon, type IconName } from "./icons.ts";
import { color, font, radius, shadow, space } from "./theme/tokens.stylex.ts";

/** The color families a status badge, alert or timeline marker can take. */
export type Tone = "neutral" | "accent" | "success" | "warning" | "danger" | "violet";

export const toneStyles = stylex.create({
  neutral: { backgroundColor: color["--dw-neutral-soft"], color: color["--dw-text-muted"] },
  accent: { backgroundColor: color["--dw-accent-soft"], color: color["--dw-accent-text"] },
  success: { backgroundColor: color["--dw-success-soft"], color: color["--dw-success"] },
  warning: { backgroundColor: color["--dw-warning-soft"], color: color["--dw-warning"] },
  danger: { backgroundColor: color["--dw-danger-soft"], color: color["--dw-danger"] },
  violet: { backgroundColor: color["--dw-violet-soft"], color: color["--dw-violet"] },
});

export const Badge = <Msg = never>(
  h: EffectHtml.H<Msg>,
  props: { readonly tone?: Tone | undefined; readonly children: HtmlNode<Msg> },
): View.Content<Msg> =>
  h.span
    .attrs(sxAttrs(styles.badge, toneStyles[props.tone ?? "neutral"]))
    .children(h.span.attr("aria-hidden", "true").attrs(sxAttrs(styles.badgeDot)), props.children);

let cardCounter = 0;

export const Card = <Msg = never>(
  h: EffectHtml.H<Msg>,
  props: {
    readonly title?: HtmlNode<Msg> | undefined;
    readonly description?: HtmlNode<Msg> | undefined;
    readonly actions?: HtmlNode<Msg> | undefined;
    readonly children: HtmlChildren<Msg>;
    readonly flush?: boolean | undefined;
    readonly as?: "section" | "div" | undefined;
    readonly headingLevel?: 2 | 3 | undefined;
    readonly headingId?: string | undefined;
    readonly xstyle?: StyleInput | undefined;
  },
): View.Content<Msg> => {
  const tag = props.as ?? "section";
  const id = props.headingId ?? `card-heading-${++cardCounter}`;
  const Heading = props.headingLevel === 3 ? h.h3 : h.h2;
  let root = (tag === "div" ? h.div : h.section).attrs(sxAttrs(styles.card, props.xstyle));
  if (props.title && tag === "section") root = root.attr("aria-labelledby", id);
  return root.children(
    props.title || props.actions
      ? h.header
          .attrs(sxAttrs(styles.cardHeader))
          .children(
            h.div
              .attrs(sxAttrs(styles.cardHeading))
              .children(
                props.title
                  ? Heading.id(id).attrs(sxAttrs(styles.cardTitle)).children(props.title)
                  : undefined,
                props.description
                  ? h.p.attrs(sxAttrs(styles.cardDescription)).children(props.description)
                  : undefined,
              ),
            props.actions
              ? h.div.attrs(sxAttrs(styles.cardActions)).children(props.actions)
              : undefined,
          )
      : undefined,
    h.div
      .attrs(sxAttrs(props.flush ? styles.cardBodyFlush : styles.cardBody))
      .children(props.children),
  );
};

const alertTone = {
  danger: "danger",
  success: "success",
  warning: "warning",
  info: "accent",
} as const;

export const Alert = <Msg = never>(
  h: EffectHtml.H<Msg>,
  props: {
    readonly tone?: "danger" | "success" | "warning" | "info" | undefined;
    readonly title?: HtmlNode<Msg> | undefined;
    readonly children?: HtmlNode<Msg> | undefined;
  },
): View.Content<Msg> => {
  const tone = props.tone ?? "danger";
  const icon: IconName = tone === "success" ? "check" : tone === "info" ? "sparkle" : "alert";
  return h.div
    .attr("role", tone === "danger" ? "alert" : "status")
    .attrs(sxAttrs(styles.alert, toneStyles[alertTone[tone]], styles[`alert_${tone}`]))
    .children(
      Icon(h, { name: icon, size: 18, xstyle: styles.alertIcon }),
      h.div
        .attrs(sxAttrs(styles.alertBody))
        .children(
          props.title
            ? h.strong.attrs(sxAttrs(styles.alertTitle)).children(props.title)
            : undefined,
          props.children ? h.div.children(props.children) : undefined,
        ),
    );
};

export const EmptyState = <Msg = never>(
  h: EffectHtml.H<Msg>,
  props: {
    readonly icon?: IconName | undefined;
    readonly title: string;
    readonly children?: HtmlNode<Msg> | undefined;
    readonly action?: HtmlNode<Msg> | undefined;
  },
): View.Content<Msg> =>
  h.div
    .attrs(sxAttrs(styles.empty))
    .children(
      h.span
        .attrs(sxAttrs(styles.emptyIcon))
        .children(Icon(h, { name: props.icon ?? "inbox", size: 22 })),
      h.h3.attrs(sxAttrs(styles.emptyTitle)).children(props.title),
      props.children ? h.p.attrs(sxAttrs(styles.emptyText)).children(props.children) : undefined,
      props.action,
    );

const widths = ["90%", "73%", "56%", "39%", "22%", "15%"] as const;

export const Skeleton = <Msg = never>(
  h: EffectHtml.H<Msg>,
  props: { readonly lines?: number | undefined } = {},
): View.Content<Msg> => {
  const lines = props.lines ?? 3;
  return h.div
    .attr("role", "status")
    .attr("aria-label", "Loading")
    .attrs(sxAttrs(styles.skeleton))
    .children(
      ...Array.from({ length: lines }, (_, index) =>
        h.span.attrs(sxAttrs(styles.skeletonLine, styles.width(widths[index % widths.length]!))),
      ),
    );
};

export const PageHeader = <Msg = never>(
  h: EffectHtml.H<Msg>,
  props: {
    readonly title: HtmlNode<Msg>;
    readonly eyebrow?: HtmlNode<Msg> | undefined;
    readonly description?: HtmlNode<Msg> | undefined;
    readonly actions?: HtmlNode<Msg> | undefined;
  },
): View.Content<Msg> =>
  h.header
    .attrs(sxAttrs(styles.pageHeader))
    .children(
      h.div
        .attrs(sxAttrs(styles.pageHeading))
        .children(
          props.eyebrow ? h.div.children(props.eyebrow) : undefined,
          h.h1.attrs(sxAttrs(styles.pageTitle)).children(props.title),
          props.description
            ? h.div.attrs(sxAttrs(styles.pageDescription)).children(props.description)
            : undefined,
        ),
      props.actions ? h.div.attrs(sxAttrs(styles.pageActions)).children(props.actions) : undefined,
    );

export const DescriptionList = <Msg = never>(
  h: EffectHtml.H<Msg>,
  props: {
    readonly items: ReadonlyArray<readonly [HtmlNode<Msg>, HtmlNode<Msg>]>;
    readonly variant?: "side" | "review" | "nested" | undefined;
  },
): View.Content<Msg> => {
  const variant = props.variant ?? "side";
  return h.dl
    .attrs(sxAttrs(styles.dl, variant === "nested" && styles.dlNested))
    .children(
      ...props.items.map(([term, value]) =>
        h.div
          .attrs(
            sxAttrs(
              styles.dlRow,
              variant === "review" && styles.dlRowReview,
              variant === "nested" && styles.dlRowNested,
            ),
          )
          .children(
            h.dt.attrs(sxAttrs(styles.dt)).children(term),
            h.dd.attrs(sxAttrs(styles.dd)).children(value),
          ),
      ),
    );
};

/** A small rounded label, for IDs and references. */
export const Chip = <Msg = never>(
  h: EffectHtml.H<Msg>,
  props: { readonly children: HtmlNode<Msg>; readonly mono?: boolean | undefined },
): View.Content<Msg> =>
  h.span.attrs(sxAttrs(styles.chip, props.mono && styles.chipMono)).children(props.children);

const shimmer = stylex.keyframes({
  "0%": { opacity: 0.55 },
  "50%": { opacity: 1 },
  "100%": { opacity: 0.55 },
});

const MOBILE = "@media (max-width: 640px)";

const styles = stylex.create({
  badge: {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    height: "22px",
    paddingInline: "8px",
    borderRadius: radius["--dw-radius-full"],
    fontSize: font["--dw-text-xs"],
    fontWeight: font["--dw-weight-medium"],
    whiteSpace: "nowrap",
  },
  badgeDot: {
    width: "6px",
    height: "6px",
    borderRadius: radius["--dw-radius-full"],
    backgroundColor: "currentColor",
  },
  card: {
    backgroundColor: color["--dw-surface"],
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: color["--dw-border"],
    borderRadius: radius["--dw-radius-lg"],
    boxShadow: shadow["--dw-shadow-md"],
    minWidth: 0,
  },
  cardHeader: {
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: space["--dw-space-3"],
    paddingTop: space["--dw-space-5"],
    paddingInline: space["--dw-space-5"],
  },
  cardHeading: { display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 },
  cardTitle: {
    fontSize: font["--dw-text-md"],
    fontWeight: font["--dw-weight-semibold"],
    lineHeight: font["--dw-leading-tight"],
    letterSpacing: "-0.006em",
  },
  cardDescription: { fontSize: font["--dw-text-sm"], color: color["--dw-text-muted"] },
  cardActions: { display: "flex", gap: space["--dw-space-2"], flexShrink: 0 },
  cardBody: {
    padding: space["--dw-space-5"],
    display: "flex",
    flexDirection: "column",
    gap: space["--dw-space-4"],
  },
  cardBodyFlush: { paddingBlock: space["--dw-space-3"], paddingInline: space["--dw-space-5"] },
  alert: {
    display: "flex",
    alignItems: "flex-start",
    gap: space["--dw-space-3"],
    paddingBlock: space["--dw-space-3"],
    paddingInline: space["--dw-space-4"],
    borderRadius: radius["--dw-radius-md"],
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: "color-mix(in srgb, currentColor 22%, transparent)",
    fontSize: font["--dw-text-sm"],
  },
  alert_danger: {},
  alert_success: {},
  alert_warning: {},
  alert_info: {},
  alertIcon: { marginTop: "1px" },
  alertBody: {
    flexGrow: 1,
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    gap: "2px",
    color: color["--dw-text"],
  },
  alertTitle: { fontWeight: font["--dw-weight-semibold"] },
  empty: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    textAlign: "center",
    gap: space["--dw-space-2"],
    paddingBlock: space["--dw-space-10"],
    paddingInline: space["--dw-space-6"],
  },
  emptyIcon: {
    display: "grid",
    placeItems: "center",
    width: "44px",
    height: "44px",
    marginBottom: space["--dw-space-1"],
    borderRadius: radius["--dw-radius-lg"],
    backgroundColor: color["--dw-neutral-soft"],
    color: color["--dw-text-muted"],
  },
  emptyTitle: { fontSize: font["--dw-text-lg"], fontWeight: font["--dw-weight-semibold"] },
  emptyText: { color: color["--dw-text-muted"], maxWidth: "42ch" },
  skeleton: { display: "flex", flexDirection: "column", gap: space["--dw-space-3"] },
  skeletonLine: {
    display: "block",
    height: "12px",
    borderRadius: radius["--dw-radius-sm"],
    backgroundColor: color["--dw-neutral-soft"],
    animationName: shimmer,
    animationDuration: "1.4s",
    animationIterationCount: "infinite",
  },
  width: (width: string) => ({ width }),
  pageHeader: {
    display: "flex",
    alignItems: "flex-end",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: space["--dw-space-4"],
    marginBottom: space["--dw-space-6"],
  },
  pageHeading: {
    display: "flex",
    flexDirection: "column",
    gap: space["--dw-space-2"],
    minWidth: 0,
  },
  pageTitle: {
    fontSize: font["--dw-text-xl"],
    fontWeight: font["--dw-weight-semibold"],
    letterSpacing: "-0.02em",
    lineHeight: font["--dw-leading-tight"],
  },
  pageDescription: { color: color["--dw-text-muted"] },
  pageActions: { display: "flex", flexWrap: "wrap", gap: space["--dw-space-2"] },
  dl: { display: "flex", flexDirection: "column", gap: space["--dw-space-3"] },
  dlNested: { gap: space["--dw-space-1"] },
  dlRow: {
    display: "grid",
    gridTemplateColumns: { default: "minmax(96px, 2fr) 3fr", [MOBILE]: "minmax(0, 1fr)" },
    gap: { default: space["--dw-space-3"], [MOBILE]: "2px" },
    alignItems: "baseline",
  },
  dlRowReview: {
    gridTemplateColumns: { default: "minmax(160px, 1fr) 1.4fr", [MOBILE]: "minmax(0, 1fr)" },
    paddingBottom: { default: space["--dw-space-3"], ":last-child": 0 },
    borderBottomWidth: { default: "1px", ":last-child": 0 },
    borderBottomStyle: "solid",
    borderBottomColor: color["--dw-border"],
  },
  dlRowNested: { gridTemplateColumns: "minmax(80px, 1fr) 2fr", gap: space["--dw-space-2"] },
  dt: { color: color["--dw-text-muted"], fontSize: font["--dw-text-sm"] },
  dd: { minWidth: 0, overflowWrap: "anywhere" },
  chip: {
    display: "inline-flex",
    alignItems: "center",
    height: "22px",
    paddingInline: "6px",
    borderRadius: radius["--dw-radius-sm"],
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: color["--dw-border"],
    backgroundColor: color["--dw-surface"],
    color: color["--dw-text-muted"],
    fontSize: font["--dw-text-xs"],
    whiteSpace: "nowrap",
  },
  chipMono: {
    fontFamily: font["--dw-font-mono"],
    backgroundColor: color["--dw-surface-sunken"],
    borderColor: "transparent",
    maxWidth: "100%",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },
});
