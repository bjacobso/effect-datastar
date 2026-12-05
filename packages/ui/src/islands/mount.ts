/**
 * Browser only, loaded on demand by `client.ts`: mounts an `effect/ui/html` island
 * component into `<div data-island-root>` via `BrowserHost.mountEffect`.
 */
import { Effect, Exit, Scope } from "effect";
import type { Renderer } from "effect/ui";
import { BrowserHost } from "effect/ui/html";
import type { Host, IslandEnvelope, IslandEvent } from "./host.ts";
import type { Island } from "./Island.ts";

export interface Mounted {
  readonly render: (island: Island<never>, envelope: IslandEnvelope, host: Host) => Promise<void>;
  readonly unmount: () => void;
}

let instanceCounter = 0;

export const mount = (container: HTMLElement): Mounted => {
  let scope: Scope.Closeable | undefined;
  let root: Renderer.Root<unknown, unknown, IslandEnvelope> | undefined;
  let currentHost: Host | undefined;
  let mounting: Promise<void> | undefined;
  let pendingEnvelope: IslandEnvelope | undefined;
  let disposed = false;

  const handleEmit = (event: IslandEvent) => {
    if (!currentHost) return;
    if (event._tag === "SetValue") currentHost.setValue(event.value);
    else if (event._tag === "Emit") currentHost.emit(event.type);
  };

  const placeContent = (host: Host) => {
    if (!host.content?.firstChild) return;
    const target = container.querySelector("[data-dialog-content]");
    if (target) target.append(...host.content.childNodes);
  };

  return {
    render: async (island, envelope, host) => {
      if (disposed) return;
      currentHost = host;
      if (root) {
        root.setProps(envelope);
        placeContent(host);
        return;
      }
      pendingEnvelope = envelope;
      if (mounting) {
        await mounting;
        return;
      }
      const key = `${island.name}-${++instanceCounter}`;
      mounting = (async () => {
        const nextScope = Effect.runSync(Scope.make());
        scope = nextScope;
        // Clear the server-rendered placeholder before BrowserHost mounts the live tree.
        container.replaceChildren();
        const mountProg = BrowserHost.mountEffect(island.Component as any, envelope, container, {
          head: false,
          key,
          onEmit: handleEmit as any,
        }).pipe(Effect.provideService(Scope.Scope, nextScope)) as Effect.Effect<
          Renderer.Root<unknown, unknown, IslandEnvelope>,
          never,
          never
        >;
        const mounted = await Effect.runPromise(mountProg);
        if (disposed) {
          await Effect.runPromise(Scope.close(nextScope, Exit.void));
          return;
        }
        root = mounted;
        if (pendingEnvelope && pendingEnvelope !== envelope) {
          root.setProps(pendingEnvelope);
        }
        placeContent(host);
      })();
      await mounting;
    },
    unmount: () => {
      disposed = true;
      root = undefined;
      currentHost = undefined;
      const s = scope;
      scope = undefined;
      if (s) {
        void Effect.runPromise(Scope.close(s, Exit.void));
      }
    },
  };
};
