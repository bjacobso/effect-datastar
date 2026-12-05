/**
 * Sign-in and sign-out (public routes, not behind `RequireSession`).
 */
import * as stylex from "@stylexjs/stylex";
import { Effect, Layer, Option, Schema } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import * as ds from "@effect-datastar/datastar/Attrs.ts";
import * as Datastar from "@effect-datastar/datastar/Datastar.ts";
import { Action, Signals } from "@effect-datastar/datastar/Expr.ts";
import { Button } from "@effect-datastar/ui/Button.ts";
import { Card } from "@effect-datastar/ui/display.ts";
import { styles as form } from "@effect-datastar/ui/form.ts";
import { h, sxAttrs, type HtmlNode } from "@effect-datastar/ui/Html.ts";
import { shared } from "@effect-datastar/ui/shared.ts";
import { color, font, space } from "@effect-datastar/ui/theme/tokens.stylex.ts";
import { COOKIE, Sessions } from "../auth/Auth.ts";
import { safeNext } from "../auth/Middleware.ts";
import { demoAccounts } from "./Db.ts";
import { Shell } from "./Layout.ts";

const LoginSignals = Schema.Struct({
  login: Schema.Struct({
    email: Schema.String,
    password: Schema.String,
    next: Schema.String,
    error: Schema.String,
  }),
});
const $ = Signals.from(LoginSignals);
const submitLogin = Action.raw("@post('/login')");

const LoginPage = (props: { readonly next: string }): HtmlNode =>
  h.main.attrs(sxAttrs(styles.main)).children(
    Card(h, {
      title: "Sign in",
      description: "Use your organization account.",
      children: h.form
        .id("login-form")
        .attrs(sxAttrs(styles.form))
        .attrs(
          ds.merge(
            $.init({ login: { email: "", password: "", next: props.next, error: "" } }),
            ds.on("submit", submitLogin.toExpr(), { prevent: true }),
          ),
        )
        .children(
          h.label
            .attrs(sxAttrs(form.field))
            .children(
              h.span.attrs(sxAttrs(form.label)).children("Email"),
              h.input
                .id("login-email")
                .attr("name", "email")
                .attr("type", "email")
                .attr("autocomplete", "username")
                .attr("required", "")
                .attrs(sxAttrs(shared.control))
                .attrs(ds.bind($.login.email.path)),
            ),
          h.label
            .attrs(sxAttrs(form.field))
            .children(
              h.span.attrs(sxAttrs(form.label)).children("Password"),
              h.input
                .id("login-password")
                .attr("name", "password")
                .attr("type", "password")
                .attr("autocomplete", "current-password")
                .attr("required", "")
                .attrs(sxAttrs(shared.control))
                .attrs(ds.bind($.login.password.path)),
            ),
          h.p
            .id("login-error")
            .attr("role", "alert")
            .attrs(sxAttrs(form.error))
            .attrs(
              ds.merge(ds.show($.login.error.nonEmpty().toExpr()), ds.text($.login.error.toExpr())),
            ),
          Button(h, {
            variant: "primary",
            type: "submit",
            block: true,
            children: "Sign in",
          }),
        ),
    }),
    h.p
      .attrs(sxAttrs(styles.hint))
      .children(
        `Demo accounts (password "${demoAccounts[0].password}"): `,
        demoAccounts.map((a) => `${a.email} (${a.org}, ${a.role})`).join(", "),
      ),
  );

const page = HttpRouter.route(
  "GET",
  "/login",
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const sessions = yield* Sessions;
    const next = safeNext(new URL(request.url, "http://localhost").searchParams.get("next"));
    if (Option.isSome(yield* sessions.resolve(request.cookies[COOKIE]))) {
      return HttpServerResponse.redirect(next);
    }
    return HttpServerResponse.html(
      Shell({ title: "Sign in", active: "/login", children: LoginPage({ next }) }),
    );
  }),
);

const failed = (error: string) => Datastar.patchSignals({ login: { error, password: "" } });

const signIn = HttpRouter.route(
  "POST",
  "/login",
  Effect.gen(function* () {
    const sessions = yield* Sessions;
    const formSignals = yield* Datastar.signals(LoginSignals).pipe(Effect.option);
    if (Option.isNone(formSignals)) {
      return yield* Datastar.respond(Effect.succeed(failed("Enter your email and password")));
    }
    const { email, next, password } = formSignals.value.login;
    const signedIn = yield* sessions.signIn(email, password);
    if (Option.isNone(signedIn)) {
      return yield* Datastar.respond(Effect.succeed(failed("Wrong email or password")));
    }
    const response = yield* Datastar.respond(Effect.succeed(Datastar.redirect(safeNext(next))));
    return HttpServerResponse.setCookieUnsafe(
      response,
      COOKIE,
      signedIn.value.token,
      sessions.cookie,
    );
  }),
);

const signOut = HttpRouter.route(
  "POST",
  "/logout",
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const sessions = yield* Sessions;
    yield* sessions.signOut(request.cookies[COOKIE]);
    const response = yield* Datastar.respond(Effect.succeed(Datastar.redirect("/login")));
    return HttpServerResponse.expireCookieUnsafe(response, COOKIE, { path: "/" });
  }),
);

/** The public sign-in routes. Requires `Sessions`. */
export const LoginRoutes = HttpRouter.addAll([page, signIn, signOut]) as Layer.Layer<
  never,
  never,
  HttpRouter.HttpRouter | HttpRouter.Request.From<"Requires", Sessions>
>;

const styles = stylex.create({
  main: {
    display: "flex",
    flexDirection: "column",
    gap: space["--dw-space-4"],
    maxWidth: "400px",
    marginInline: "auto",
    marginTop: space["--dw-space-10"],
  },
  form: { display: "flex", flexDirection: "column", gap: space["--dw-space-4"] },
  hint: { fontSize: font["--dw-text-sm"], color: color["--dw-text-muted"] },
});
