import { describe, expect, it } from "vitest";
import { Effect, Schema } from "effect";
import { Html as EffectHtml } from "effect/ui/html";
import * as ds from "@effect-datastar/datastar/Attrs.ts";
import * as Html from "../src/Html.ts";
import { keyedSlot, uiSlot } from "../src/Slot.ts";

const { h } = Html;

describe("Html (effect/ui/html)", () => {
  it("renders elements, attributes, text escaping, and void tags", () => {
    const out = Html.render(
      h.div
        .id("app")
        .class("box")
        .attrs({ "data-on:click": `@get("/items?a=1&b=2")` })
        .children(
          h.span.children("Hello <world> & friends"),
          h.input.attr("type", "text").attr("value", 'a"b'),
          h.br,
        ),
    );
    expect(out).toBe(
      `<div id="app" class="box" data-on:click="@get(&quot;/items?a=1&amp;b=2&quot;)"><span>Hello &lt;world&gt; &amp; friends</span><input type="text" value="a&quot;b"><br></div>`,
    );
  });

  it("renders Datastar attribute helpers directly via .attrs()", () => {
    const Signals = ds.make(Schema.Struct({ q: Schema.String }));
    const out = Html.render(
      h.input
        .attr("type", "search")
        .attrs(
          ds.merge(
            ds.bind(Signals.path("q")),
            ds.on("input", "@get('/search')", { debounce: "250ms" }),
          ),
        ),
    );
    expect(out).toContain(`data-bind="q"`);
    expect(out).toContain(`data-on:input__debounce.250ms="@get('/search')"`);
  });

  it("renders <ds-island> via EffectHtml.customElement", () => {
    const out = Html.render(
      Html.DsIsland(h)
        .attr("name", "select")
        .attr("props", JSON.stringify({ label: "Role" }))
        .children(h.div.attr("data-island-root", "").children("Choose…")),
    );
    expect(out).toContain(`<ds-island name="select" props="{&quot;label&quot;:&quot;Role&quot;}">`);
    expect(out).toContain(`<div data-island-root>Choose…</div></ds-island>`);
  });

  it("renders a full document with <!doctype html>", () => {
    const doc = Html.document({
      title: "Users & Teams",
      lang: "en",
      head: [`<link rel="stylesheet" href="/build/app.css">`],
      bodyAttrs: { "data-signals": "{}" },
      body: h.main.children(h.h1.children("Hi")),
    });
    expect(doc).toBe(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Users &amp; Teams</title><link rel="stylesheet" href="/build/app.css"></head><body data-signals="{}"><main><h1>Hi</h1></main></body></html>`,
    );
  });

  it("supports HtmlServer.renderToHtml via Html.renderComponent", async () => {
    const Greeting = EffectHtml.component({
      name: "Greeting",
      model: Schema.Struct({}),
      message: Schema.Never,
    }).make({
      init: () => ({}),
      update: ($) => $.model,
      view: (v) => v.p.children("Hello from HtmlServer"),
    });
    const rendered = await Effect.runPromise(Html.renderComponent(Greeting, {}, { budget: 0 }));
    expect(rendered.html).toContain("<p>Hello from HtmlServer</p>");
  });
});

describe("Slot (effect/ui/html)", () => {
  it("attaches id to root element without adding a wrapper", () => {
    const Counter = uiSlot("counter", ({ n }: { readonly n: number }) =>
      h.span.class("count").children(String(n)),
    );
    expect(Counter.id).toBe("counter");
    expect(Counter.selector).toBe("#counter");
    expect(Counter.render({ n: 42 })).toBe(`<span class="count" id="counter">42</span>`);
    const patch = Counter.morph({ n: 42 });
    expect(patch).toEqual({
      _tag: "PatchElements",
      elements: `<span class="count" id="counter">42</span>`,
      selector: "#counter",
      mode: "outer",
    });
  });

  it("supports keyed slots for list items", () => {
    const Row = keyedSlot(
      "user",
      (u: { readonly id: number; readonly name: string }) => u.id,
      (u) => h.tr.children(h.td.children(u.name)),
    );
    expect(Row.idForKey(7)).toBe("user-7");
    expect(Row.selectorForKey(7)).toBe("#user-7");
    expect(Row.render({ id: 7, name: "Ada" })).toBe(`<tr id="user-7"><td>Ada</td></tr>`);
    expect(Row.remove(7)).toEqual({
      _tag: "PatchElements",
      elements: "",
      selector: "#user-7",
      mode: "remove",
    });
  });
});
