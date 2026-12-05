import type * as Session from "@effect-datastar/electric/Session.ts";
import { Effect } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { makeAppLayer } from "../src/App.ts";

const extractInit = (
  html: string,
): {
  readonly sessionId: string;
  readonly events: Record<string, ReadonlyArray<{ readonly name: string }>>;
} => {
  const match = html.match(
    /<script type="application\/json" id="__electric_init__">([\s\S]*?)<\/script>/,
  );
  if (!match) throw new Error("Missing __electric_init__ script");
  return JSON.parse(match[1]!);
};

describe("apps/electric-board", () => {
  let manager: Session.SessionManager | undefined = undefined;
  let dispose: (() => Promise<void>) | undefined = undefined;

  afterEach(async () => {
    if (manager) {
      await Effect.runPromise(manager.closeAll());
      manager = undefined;
    }
    if (dispose) {
      await dispose();
      dispose = undefined;
    }
  });

  it("renders SSR HTML, serves electric.js, and syncs mutations live across multiple sessions", async () => {
    const app = makeAppLayer({
      onManager: (m) => {
        manager = m;
      },
    });
    dispose = app.dispose;

    // 1. Browser tab A loads GET /
    const resA = await app.handler(new Request("http://localhost/"));
    expect(resA.status).toBe(200);
    const htmlA = await resA.text();
    expect(htmlA).toContain("Electric Effect Board");
    expect(htmlA).toContain("Build server-hosted effect/ui WireHost");
    expect(htmlA).toContain("/_electric/electric.js");
    expect(htmlA).toContain("/client-leaves.js");
    expect(htmlA).toContain("<electric-client");
    expect(htmlA).toContain('data-leaf="PriorityPicker"');

    const initA = extractInit(htmlA);
    expect(initA.sessionId).toBeTruthy();

    // 2. Serves the thin browser applier and the client leaves bundle
    const jsRes = await app.handler(new Request("http://localhost/_electric/electric.js"));
    expect(jsRes.status).toBe(200);
    expect(await jsRes.text()).toContain("EventSource");

    const leavesRes = await app.handler(new Request("http://localhost/client-leaves.js"));
    expect(leavesRes.status).toBe(200);
    expect(await leavesRes.text()).toContain("PriorityPicker");

    // 3. Browser tab B loads GET /
    const resB = await app.handler(new Request("http://localhost/"));
    const htmlB = await resB.text();
    const initB = extractInit(htmlB);
    expect(initB.sessionId).not.toBe(initA.sessionId);
    expect(manager?.size()).toBe(2);

    // 4. Open SSE stream on tab B and verify it receives live diffs when tab A creates a card
    const sseController = new AbortController();
    const sseRes = await app.handler(
      new Request(`http://localhost/_electric/stream/${initB.sessionId}`, {
        signal: sseController.signal,
      }),
    );
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get("content-type")).toContain("text/event-stream");
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();

    // Read initial connected comment
    const firstChunk = await reader.read();
    expect(decoder.decode(firstChunk.value)).toContain(`connected ${initB.sessionId}`);

    // 5. In tab A: find the title input (second input; first is filter) and form submit node
    const inputIds = Object.entries(initA.events)
      .filter(([, specs]) => specs.some((s) => s.name === "input"))
      .map(([id]) => Number(id));
    const formId = Number(
      Object.entries(initA.events).find(([, specs]) => specs.some((s) => s.name === "submit"))![0],
    );
    const titleInputId = inputIds[1]!;

    // Submit empty title -> validation error in Model
    const emptySubmit = await app.handler(
      new Request("http://localhost/_electric/event", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sessionId: initA.sessionId,
          nodeId: formId,
          event: "submit",
          payload: { fields: {} },
        }),
      }),
    );
    expect(emptySubmit.status).toBe(200);

    const inspectErr = await app.handler(
      new Request(`http://localhost/_electric/inspect/${initA.sessionId}`),
    );
    const errBody = (await inspectErr.json()) as { readonly model: { readonly error: string } };
    expect(errBody.model.error).toBe("Card title is required.");

    // Type a card title and submit
    await app.handler(
      new Request("http://localhost/_electric/event", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sessionId: initA.sessionId,
          nodeId: titleInputId,
          event: "input",
          payload: { value: "Ship Electric Effect" },
        }),
      }),
    );
    await app.handler(
      new Request("http://localhost/_electric/event", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          sessionId: initA.sessionId,
          nodeId: formId,
          event: "submit",
          payload: { fields: {} },
        }),
      }),
    );

    // Tab B's SSE stream receives the live WireFrame containing "Ship Electric Effect"!
    const frameChunk = await reader.read();
    const frameText = decoder.decode(frameChunk.value);
    expect(frameText).toContain("event: frame");
    expect(frameText).toContain("Ship Electric Effect");

    // Tab B's server-resident Model also has the new card!
    const inspectB = await app.handler(
      new Request(`http://localhost/_electric/inspect/${initB.sessionId}`),
    );
    const bodyB = (await inspectB.json()) as {
      readonly model: { readonly cards: ReadonlyArray<{ readonly title: string }> };
    };
    expect(bodyB.model.cards.some((c) => c.title === "Ship Electric Effect")).toBe(true);

    // 6. Agentic / DevTools direct typed Message dispatch on Tab A
    const dispatchRes = await app.handler(
      new Request(`http://localhost/_electric/dispatch/${initA.sessionId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ _tag: "SetFilter", value: "Electric" }),
      }),
    );
    expect(dispatchRes.status).toBe(200);
    const dispatched = (await dispatchRes.json()) as {
      readonly model: { readonly filter: string };
    };
    expect(dispatched.model.filter).toBe("Electric");

    sseController.abort();
    await reader.cancel().catch(() => {});
  });
});
