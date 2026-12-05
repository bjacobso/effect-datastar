import { Effect, Schema, Scope } from "effect";
import { HttpRouter } from "effect/http";
import { Head, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { afterEach, describe, expect, it } from "vitest";
import type { InitPayload, SnapshotPayload, WireFrame } from "../src/Protocol.ts";
import * as Session from "../src/Session.ts";
import * as WireHost from "../src/WireHost.ts";

const CounterMsg = UiSchema.TaggedEnum({
  Inc: {},
  SetLabel: { value: Schema.String },
});

const Counter = Html.component({
  name: "ReconnectCounter",
  model: Schema.Struct({ count: Schema.Number, label: Schema.String }),
  message: CounterMsg,
}).make({
  init: () => ({ count: 0, label: "Clicks" }),
  head: ({ model }) => [Head.title(`${model.label}: ${model.count}`)],
  update: {
    Inc: ($) => $.evolve({ count: (n) => n + 1 }),
    SetLabel: ($, { value }) => $.evolve({ label: value }),
  },
  view: (h, model) =>
    h.div
      .class("counter")
      .children(
        h.span.class("value").children(`${model.label}: ${model.count}`),
        h.button.class("inc").on("click", CounterMsg.Inc()).children("+"),
      ),
});

const extractInit = (html: string): InitPayload => {
  const match = html.match(
    /<script type="application\/json" id="__electric_init__">([\s\S]*?)<\/script>/,
  );
  if (!match) throw new Error("Missing __electric_init__ script");
  return JSON.parse(match[1]!) as InitPayload;
};

interface ParsedSseEvent {
  readonly id?: string;
  readonly event?: string;
  readonly data?: string;
  readonly comment?: string;
}

const createSseReader = (body: ReadableStream<Uint8Array>) => {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const queue: Array<ParsedSseEvent> = [];

  const parseBlock = (block: string): ParsedSseEvent | undefined => {
    const lines = block.split("\n").filter((l) => l.length > 0);
    if (lines.length === 0) return undefined;
    let id: string | undefined;
    let event: string | undefined;
    const dataLines: Array<string> = [];
    let comment: string | undefined;
    for (const line of lines) {
      if (line.startsWith(":")) {
        comment = line.slice(1).trim();
      } else if (line.startsWith("id:")) {
        id = line.slice(3).trim();
      } else if (line.startsWith("event:")) {
        event = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }
    return {
      ...(id !== undefined ? { id } : {}),
      ...(event !== undefined ? { event } : {}),
      ...(dataLines.length > 0 ? { data: dataLines.join("\n") } : {}),
      ...(comment !== undefined ? { comment } : {}),
    };
  };

  const next = async (timeoutMs = 2000): Promise<ParsedSseEvent> => {
    const deadline = Date.now() + timeoutMs;
    while (queue.length === 0) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error("Timed out waiting for SSE event");
      const result = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("Timed out waiting for SSE chunk")), remaining),
        ),
      ]);
      if (result.done) throw new Error("SSE stream closed unexpectedly");
      buffer += decoder.decode(result.value, { stream: true });
      let idx = buffer.indexOf("\n\n");
      while (idx !== -1) {
        const block = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const parsed = parseBlock(block);
        if (parsed) queue.push(parsed);
        idx = buffer.indexOf("\n\n");
      }
    }
    return queue.shift()!;
  };

  const close = async () => {
    await reader.cancel().catch(() => {});
  };

  return { next, close };
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe("WireHost ring buffer & framesSince", () => {
  it("retains the last maxHistory frames and returns Delta or Snapshot accordingly", async () => {
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const { wire, root } = yield* WireHost.mount(Counter, {}, { maxHistory: 3 });
          const initialSeq = wire.seq();
          expect(initialSeq).toBeGreaterThanOrEqual(1);

          // Commit 5 incremental updates so the 3-frame ring buffer overflows
          for (let i = 0; i < 5; i++) {
            root.send(CounterMsg.Inc());
            yield* Effect.sleep("10 millis");
          }

          const latestSeq = wire.seq();
          expect(latestSeq).toBe(initialSeq + 5);
          expect(wire.history().length).toBe(3);
          expect(wire.history().map((f) => f.seq)).toEqual([
            latestSeq - 2,
            latestSeq - 1,
            latestSeq,
          ]);

          // Up-to-date client gets empty Delta
          const upToDate = wire.framesSince(latestSeq);
          expect(upToDate).toEqual({ _tag: "Delta", frames: [] });

          // Client within buffer window gets exact missed frames
          const delta = wire.framesSince(latestSeq - 2);
          expect(delta._tag).toBe("Delta");
          if (delta._tag === "Delta") {
            expect(delta.frames.map((f) => f.seq)).toEqual([latestSeq - 1, latestSeq]);
          }

          // Client behind buffer window gets full Snapshot
          const snap = wire.framesSince(initialSeq, {
            sessionId: "s1",
            streamUrl: "/_electric/stream/s1",
            eventUrl: "/_electric/event",
          });
          expect(snap._tag).toBe("Snapshot");
          if (snap._tag === "Snapshot") {
            expect(snap.seq).toBe(latestSeq);
            expect(snap.html).toContain("Clicks: 5");
            expect(snap.init.sessionId).toBe("s1");
            expect(snap.init.seq).toBe(latestSeq);
          }
        }),
      ),
    );
  });
});

describe("Session reconnect, frame replay & idle eviction", () => {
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

  it("replays missed WireFrames cleanly on reconnect via ?since= and Last-Event-ID without losing session state", async () => {
    const app = HttpRouter.toWebHandler(
      Session.serve(Counter, {
        props: {},
        gracePeriod: "500 millis",
        keepaliveInterval: "10 seconds",
        onManager: (m) => {
          manager = m;
        },
      }),
    );
    dispose = app.dispose;

    // 1. Load page & extract initial session metadata
    const pageRes = await app.handler(new Request("http://localhost/"));
    expect(pageRes.status).toBe(200);
    const init = extractInit(await pageRes.text());
    expect(init.seq).toBeGreaterThanOrEqual(1);

    // 2. Connect SSE stream
    const ctrl1 = new AbortController();
    const sse1 = await app.handler(
      new Request(`http://localhost/_electric/stream/${init.sessionId}?since=${init.seq}`, {
        signal: ctrl1.signal,
      }),
    );
    expect(sse1.status).toBe(200);
    const reader1 = createSseReader(sse1.body!);
    const connected1 = await reader1.next();
    expect(connected1.comment).toContain(`connected ${init.sessionId}`);

    // 3. Mutate once while connected, observe frame with `id: <seq>`
    await app.handler(
      new Request(`http://localhost/_electric/dispatch/${init.sessionId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ _tag: "Inc" }),
      }),
    );
    const liveEvent1 = await reader1.next();
    expect(liveEvent1.event).toBe("frame");
    const liveFrame1 = JSON.parse(liveEvent1.data!) as WireFrame;
    expect(liveEvent1.id).toBe(String(liveFrame1.seq));
    expect(liveEvent1.data).toContain("Clicks: 1");
    const lastSeq = liveFrame1.seq;

    // 4. Disconnect SSE
    ctrl1.abort();
    await reader1.close();
    await sleep(20);

    // Session MUST remain alive during grace window
    expect(manager?.size()).toBe(1);
    expect(manager?.get(init.sessionId)).toBeDefined();

    // 5. Mutate twice while disconnected (count: 1 -> 2 -> 3)
    await app.handler(
      new Request(`http://localhost/_electric/dispatch/${init.sessionId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ _tag: "Inc" }),
      }),
    );
    await sleep(15);
    await app.handler(
      new Request(`http://localhost/_electric/dispatch/${init.sessionId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ _tag: "Inc" }),
      }),
    );
    await sleep(15);

    // 6. Reconnect with ?since=<lastSeq> before gracePeriod expires
    const ctrl2 = new AbortController();
    const sse2 = await app.handler(
      new Request(`http://localhost/_electric/stream/${init.sessionId}?since=${lastSeq}`, {
        signal: ctrl2.signal,
      }),
    );
    expect(sse2.status).toBe(200);
    const reader2 = createSseReader(sse2.body!);
    expect((await reader2.next()).comment).toContain(`connected ${init.sessionId}`);

    // Missed frames replay in order with monotonic seq & id
    const replayed1 = await reader2.next();
    expect(replayed1.event).toBe("frame");
    const rf1 = JSON.parse(replayed1.data!) as WireFrame;
    expect(rf1.seq).toBe(lastSeq + 1);
    expect(replayed1.id).toBe(String(rf1.seq));
    expect(replayed1.data).toContain("Clicks: 2");

    const replayed2 = await reader2.next();
    expect(replayed2.event).toBe("frame");
    const rf2 = JSON.parse(replayed2.data!) as WireFrame;
    expect(rf2.seq).toBe(lastSeq + 2);
    expect(replayed2.id).toBe(String(rf2.seq));
    expect(replayed2.data).toContain("Clicks: 3");

    // Live streaming resumes seamlessly after replay
    await app.handler(
      new Request(`http://localhost/_electric/dispatch/${init.sessionId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ _tag: "Inc" }),
      }),
    );
    const liveAfterReplay = await reader2.next();
    expect(liveAfterReplay.event).toBe("frame");
    expect(liveAfterReplay.data).toContain("Clicks: 4");
    const lastSeq2 = (JSON.parse(liveAfterReplay.data!) as WireFrame).seq;

    // 7. Disconnect again and reconnect using standard Last-Event-ID header
    ctrl2.abort();
    await reader2.close();
    await sleep(15);

    await app.handler(
      new Request(`http://localhost/_electric/dispatch/${init.sessionId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ _tag: "Inc" }),
      }),
    );
    await sleep(15);

    const ctrl3 = new AbortController();
    const sse3 = await app.handler(
      new Request(`http://localhost/_electric/stream/${init.sessionId}`, {
        headers: { "last-event-id": String(lastSeq2) },
        signal: ctrl3.signal,
      }),
    );
    expect(sse3.status).toBe(200);
    const reader3 = createSseReader(sse3.body!);
    expect((await reader3.next()).comment).toContain(`connected ${init.sessionId}`);
    const headerReplay = await reader3.next();
    expect(headerReplay.event).toBe("frame");
    expect(headerReplay.data).toContain("Clicks: 5");

    ctrl3.abort();
    await reader3.close();
  });

  it("sends event: snapshot when the ring buffer overflows while disconnected", async () => {
    const app = HttpRouter.toWebHandler(
      Session.serve(Counter, {
        props: {},
        maxHistory: 3,
        gracePeriod: "500 millis",
        keepaliveInterval: "10 seconds",
        onManager: (m) => {
          manager = m;
        },
      }),
    );
    dispose = app.dispose;

    const pageRes = await app.handler(new Request("http://localhost/"));
    const init = extractInit(await pageRes.text());

    // Connect then immediately disconnect
    const ctrl1 = new AbortController();
    const sse1 = await app.handler(
      new Request(`http://localhost/_electric/stream/${init.sessionId}?since=${init.seq}`, {
        signal: ctrl1.signal,
      }),
    );
    const reader1 = createSseReader(sse1.body!);
    await reader1.next();
    ctrl1.abort();
    await reader1.close();
    await sleep(15);

    // Overflow the 3-frame ring buffer with 5 distinct mutations
    for (let i = 0; i < 5; i++) {
      await app.handler(
        new Request(`http://localhost/_electric/dispatch/${init.sessionId}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ _tag: "Inc" }),
        }),
      );
      await sleep(15);
    }

    // Reconnect with stale seq -> server sends `event: snapshot`
    const ctrl2 = new AbortController();
    const sse2 = await app.handler(
      new Request(`http://localhost/_electric/stream/${init.sessionId}?since=${init.seq}`, {
        signal: ctrl2.signal,
      }),
    );
    expect(sse2.status).toBe(200);
    const reader2 = createSseReader(sse2.body!);
    expect((await reader2.next()).comment).toContain(`connected ${init.sessionId}`);

    const snapEvent = await reader2.next();
    expect(snapEvent.event).toBe("snapshot");
    const snap = JSON.parse(snapEvent.data!) as SnapshotPayload;
    expect(snapEvent.id).toBe(String(snap.seq));
    expect(snap.seq).toBe(init.seq + 5);
    expect(snap.html).toContain("Clicks: 5");
    expect(snap.init.sessionId).toBe(init.sessionId);
    expect(snap.init.seq).toBe(snap.seq);
    expect(Object.keys(snap.init.events).length).toBeGreaterThan(0);

    // Live updates still stream after snapshot recovery
    await app.handler(
      new Request(`http://localhost/_electric/dispatch/${init.sessionId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ _tag: "Inc" }),
      }),
    );
    const nextLive = await reader2.next();
    expect(nextLive.event).toBe("frame");
    expect(nextLive.data).toContain("Clicks: 6");

    ctrl2.abort();
    await reader2.close();
  });

  it("closes the session Scope and removes it from SessionManager after gracePeriod expires", async () => {
    const app = HttpRouter.toWebHandler(
      Session.serve(Counter, {
        props: {},
        gracePeriod: "80 millis",
        keepaliveInterval: "10 seconds",
        onManager: (m) => {
          manager = m;
        },
      }),
    );
    dispose = app.dispose;

    const pageRes = await app.handler(new Request("http://localhost/"));
    const init = extractInit(await pageRes.text());

    const session = manager?.get(init.sessionId);
    expect(session).toBeDefined();

    let scopeClosed = false;
    await Effect.runPromise(
      Scope.addFinalizer(
        session!.scope,
        Effect.sync(() => {
          scopeClosed = true;
        }),
      ),
    );

    // Connect SSE, then disconnect
    const ctrl = new AbortController();
    const sse = await app.handler(
      new Request(`http://localhost/_electric/stream/${init.sessionId}?since=${init.seq}`, {
        signal: ctrl.signal,
      }),
    );
    const reader = createSseReader(sse.body!);
    await reader.next();
    ctrl.abort();
    await reader.close();

    // Immediately after disconnect, session is still alive in grace window
    await sleep(20);
    expect(scopeClosed).toBe(false);
    expect(manager?.size()).toBe(1);

    // After gracePeriod elapses with no subscriber, Scope closes and session is evicted
    await sleep(120);
    expect(scopeClosed).toBe(true);
    expect(manager?.size()).toBe(0);
    expect(manager?.get(init.sessionId)).toBeUndefined();

    // Reconnecting to an evicted session returns 404
    const afterEvict = await app.handler(
      new Request(`http://localhost/_electric/stream/${init.sessionId}?since=${init.seq}`),
    );
    expect(afterEvict.status).toBe(404);
  });

  it("emits periodic SSE keepalive comments", async () => {
    const app = HttpRouter.toWebHandler(
      Session.serve(Counter, {
        props: {},
        gracePeriod: "500 millis",
        keepaliveInterval: "40 millis",
        onManager: (m) => {
          manager = m;
        },
      }),
    );
    dispose = app.dispose;

    const pageRes = await app.handler(new Request("http://localhost/"));
    const init = extractInit(await pageRes.text());

    const ctrl = new AbortController();
    const sse = await app.handler(
      new Request(`http://localhost/_electric/stream/${init.sessionId}`, {
        signal: ctrl.signal,
      }),
    );
    const reader = createSseReader(sse.body!);
    expect((await reader.next()).comment).toContain(`connected ${init.sessionId}`);

    const keepalive = await reader.next();
    expect(keepalive.comment).toBe("keepalive");

    ctrl.abort();
    await reader.close();
  });
});
