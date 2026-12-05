import * as stylex from "@stylexjs/stylex";
import { Effect } from "effect";
import * as ds from "@effect-datastar/datastar/Attrs.ts";
import { Action } from "@effect-datastar/datastar/Expr.ts";
import { Button } from "@effect-datastar/ui/Button.ts";
import { Badge, type Tone } from "@effect-datastar/ui/display.ts";
import { document, h, sxAttrs, type HtmlChildren } from "@effect-datastar/ui/Html.ts";
import { Logo } from "@effect-datastar/ui/icons.ts";
import * as Island from "@effect-datastar/ui/islands/Island.ts";
import { Theme } from "@effect-datastar/ui/islands/islands.ts";
import { themeScript } from "@effect-datastar/ui/theme/themes.ts";
import { color, font, radius, size, space } from "@effect-datastar/ui/theme/tokens.stylex.ts";
import { type AccountRole, CurrentOrg, CurrentUser } from "../auth/Auth.ts";

const links = [
  ["/users", "Users"],
  ["/teams", "Teams"],
  ["/tags", "Tags"],
] as const;
const signOut = Action.raw("@post('/logout')");

const roleTone: Readonly<Record<AccountRole, Tone>> = {
  admin: "accent",
  member: "success",
  viewer: "neutral",
};

export interface ShellProps {
  readonly title: string;
  readonly active: string;
  readonly account?:
    | {
        readonly name: string;
        readonly email: string;
        readonly org: string;
        readonly role: AccountRole;
      }
    | undefined;
  readonly children: HtmlChildren;
}

/**
 * The page shell for the resources, with the signed-in account in the header.
 */
export const Layout = (props: {
  readonly title: string;
  readonly active: string;
  readonly children: HtmlChildren;
}) =>
  Effect.gen(function* () {
    const user = yield* CurrentUser;
    const org = yield* CurrentOrg;
    return Shell({
      ...props,
      account: { name: user.name, email: user.email, org: org.name, role: user.role },
    });
  });

/** The HTML document, header and page container (the sign-in page uses it without an account). */
export const Shell = (props: ShellProps): string =>
  document({
    title: props.title,
    lang: "en",
    head: [
      `<script>${themeScript()}</script>`,
      `<link rel="stylesheet" href="/build/app.css">`,
      // Islands first: <ds-island> must be defined before Datastar binds it (see islands/client.ts).
      `<script type="module" src="/build/islands.js"></script>`,
      `<script type="module" src="/datastar.js"></script>`,
    ],
    body: [
      h.header.attrs(sxAttrs(styles.header)).children(
        h.div.attrs(sxAttrs(styles.bar)).children(
          h.a.attr("href", "/").attrs(sxAttrs(styles.brand)).children(Logo(h), "effect-datastar"),
          props.account
            ? h.nav
                .attr("aria-label", "Main")
                .attrs(sxAttrs(styles.nav))
                .children(
                  ...links.map(([href, label]) => {
                    let link = h.a
                      .attr("href", href)
                      .attrs(sxAttrs(styles.link, props.active === href && styles.linkActive));
                    if (props.active === href) link = link.attr("aria-current", "page");
                    return link.children(label);
                  }),
                )
            : undefined,
          h.span.attrs(sxAttrs(styles.spacer)),
          props.account
            ? h.div
                .id("account")
                .attrs(sxAttrs(styles.account))
                .children(
                  h.span
                    .attr("title", props.account.email)
                    .attrs(sxAttrs(styles.who))
                    .children(
                      h.span
                        .id("account-name")
                        .attrs(sxAttrs(styles.name))
                        .children(props.account.name),
                      h.span
                        .id("account-org")
                        .attrs(sxAttrs(styles.org))
                        .children(props.account.org),
                    ),
                  h.span.id("account-role").children(
                    Badge(h, {
                      tone: roleTone[props.account.role],
                      children: props.account.role,
                    }),
                  ),
                  Button(h, {
                    size: "sm",
                    icon: "logout",
                    attrs: ds.on("click", signOut.toExpr()),
                    children: "Sign out",
                  }),
                )
            : undefined,
          Island.Mount(h, { island: Theme, props: {} }),
        ),
      ),
      h.div.attrs(sxAttrs(styles.page)).children(props.children),
    ],
  });

const styles = stylex.create({
  header: {
    position: "sticky",
    top: 0,
    zIndex: 5,
    backgroundColor: color["--dw-surface"],
    borderBottomWidth: "1px",
    borderBottomStyle: "solid",
    borderBottomColor: color["--dw-border"],
  },
  bar: {
    display: "flex",
    alignItems: "center",
    gap: space["--dw-space-6"],
    maxWidth: size["--dw-page-width"],
    height: size["--dw-header-height"],
    marginInline: "auto",
    paddingInline: space["--dw-space-4"],
  },
  brand: {
    display: "inline-flex",
    alignItems: "center",
    gap: space["--dw-space-2"],
    color: color["--dw-text"],
    fontWeight: font["--dw-weight-semibold"],
    textDecoration: "none",
    letterSpacing: "-0.01em",
  },
  nav: { display: "flex", alignItems: "center", gap: space["--dw-space-1"] },
  link: {
    paddingBlock: "6px",
    paddingInline: "10px",
    borderRadius: radius["--dw-radius-md"],
    color: { default: color["--dw-text-muted"], ":hover": color["--dw-text"] },
    backgroundColor: { default: "transparent", ":hover": color["--dw-neutral-soft"] },
    fontSize: font["--dw-text-md"],
    fontWeight: font["--dw-weight-medium"],
    textDecoration: "none",
  },
  linkActive: { color: color["--dw-text"], backgroundColor: color["--dw-neutral-soft"] },
  spacer: { flexGrow: 1 },
  account: { display: "flex", alignItems: "center", gap: space["--dw-space-3"] },
  who: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-end",
    lineHeight: font["--dw-leading-tight"],
  },
  name: {
    fontSize: font["--dw-text-sm"],
    fontWeight: font["--dw-weight-medium"],
    color: color["--dw-text"],
  },
  org: { fontSize: font["--dw-text-xs"], color: color["--dw-text-muted"] },
  page: {
    maxWidth: size["--dw-page-width"],
    marginInline: "auto",
    paddingBlock: space["--dw-space-8"],
    paddingInline: space["--dw-space-4"],
  },
});
