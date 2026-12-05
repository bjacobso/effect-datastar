/**
 * Browser-side custom element host for Electric Effect `ClientLeaf` mounts.
 *
 * Registers `<electric-client>`, which mounts any registered `effect/ui`
 * `Html.component` inside a shadow-free inner container via `BrowserHost.mountEffect`:
 * - `connectedCallback`: looks up `data-leaf`, decodes `data-props`, mounts with
 *   `head: false` and `onEmit` forwarding events to the server `WireHost`.
 * - `attributeChangedCallback("data-props", ...)`: calls `root.setProps(nextProps)`
 *   so server-driven prop updates flow into the live client component without
 *   remounting.
 * - `disconnectedCallback`: closes the mounted `Scope`.
 */
import { Effect, Exit, Schema, Scope } from "effect";
import type { Component, Renderer } from "effect/ui";
import { BrowserHost } from "effect/ui/html";
import { CLIENT_LEAF_TAG } from "./ClientLeaf.ts";

export interface ClientLeafEvent {
  readonly name: string;
  readonly detail: unknown;
}

export interface ClientLeafEntry<Props = any, Model = any, Msg = any, Events = any> {
  readonly component: Component.Members<any, Props, Model, Msg, Events, any, any, any>;
  readonly propsSchema?: Schema.Decoder<Props> | undefined;
  readonly mapEvent?: ((event: Events) => ClientLeafEvent | undefined) | undefined;
}

export type ClientLeafRegistryEntry =
  | ClientLeafEntry
  | Component.Members<any, any, any, any, any, any, any, any>;

export type ClientLeafRegistry = Readonly<Record<string, ClientLeafRegistryEntry>>;

export interface RegisterClientLeavesOptions {
  /**
   * Optional custom dispatcher for forwarding leaf events to the server.
   * Defaults to `window.__electricDispatch` if present, otherwise POSTs to
   * `eventUrl` from `#__electric_init__`.
   */
  readonly dispatch?:
    | ((nodeId: number, event: string, payload: { readonly detail: unknown }) => void)
    | undefined;
  /** Optional custom tag name (defaults to `"electric-client"`). */
  readonly tag?: string | undefined;
}

interface ElectricInitMeta {
  readonly sessionId?: string | undefined;
  readonly eventUrl?: string | undefined;
}

declare global {
  interface Window {
    __electricDispatch?: (nodeId: number, event: string, payload: unknown) => void;
  }
}

const isLeafEntry = (value: ClientLeafRegistryEntry): value is ClientLeafEntry =>
  typeof value === "object" && value !== null && "component" in value;

const normalizeEntry = (value: ClientLeafRegistryEntry): ClientLeafEntry =>
  isLeafEntry(value) ? value : { component: value };

const defaultMapEvent = (event: unknown): ClientLeafEvent | undefined => {
  if (
    typeof event === "object" &&
    event !== null &&
    "_tag" in event &&
    typeof event._tag === "string"
  ) {
    return {
      name: event._tag.toLowerCase(),
      detail: event,
    };
  }
  return undefined;
};

const readInitMeta = (doc: Document): ElectricInitMeta => {
  const el = doc.getElementById("__electric_init__");
  if (!el?.textContent) return {};
  try {
    return JSON.parse(el.textContent) as ElectricInitMeta;
  } catch {
    return {};
  }
};

let eventQueue: Promise<unknown> = Promise.resolve();

const defaultDispatchToServer = (
  doc: Document,
  nodeId: number,
  event: string,
  payload: { readonly detail: unknown },
): void => {
  if (typeof window !== "undefined" && typeof window.__electricDispatch === "function") {
    window.__electricDispatch(nodeId, event, payload);
    return;
  }
  const { sessionId, eventUrl } = readInitMeta(doc);
  if (!sessionId || !eventUrl) return;
  eventQueue = eventQueue.then(() =>
    fetch(eventUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId, nodeId, event, payload }),
      keepalive: true,
    }).catch(() => {}),
  );
};

const decodeProps = (raw: string | null, entry: ClientLeafEntry): unknown => {
  let parsed: unknown = {};
  if (raw !== null && raw.length > 0) {
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      console.error("[electric] Failed to parse data-props JSON:", err);
      return {};
    }
  }
  const schema =
    entry.propsSchema ?? (entry.component.props as Schema.Decoder<unknown> | undefined);
  if (!schema) return parsed;
  const exit = Schema.decodeUnknownExit(schema)(parsed);
  if (exit._tag === "Success") return exit.value;
  console.error("[electric] Failed to decode data-props:", exit.cause);
  return parsed;
};

const activeRegistry = new Map<string, ClientLeafEntry>();
let activeDispatch: RegisterClientLeavesOptions["dispatch"] = undefined;
let instanceCounter = 0;

/**
 * Registers the `<electric-client>` custom element and binds `registry` so any
 * server-rendered `ClientLeaf` mounts its corresponding `effect/ui` component
 * via `BrowserHost.mountEffect`.
 */
export const registerClientLeaves = (
  registry: ClientLeafRegistry,
  options?: RegisterClientLeavesOptions,
): void => {
  for (const [name, entry] of Object.entries(registry)) {
    activeRegistry.set(name, normalizeEntry(entry));
  }
  if (options?.dispatch !== undefined) {
    activeDispatch = options.dispatch;
  }

  const tag = options?.tag ?? CLIENT_LEAF_TAG;
  if (typeof customElements === "undefined") return;
  if (customElements.get(tag)) return;

  class ElectricClientElement extends HTMLElement {
    static observedAttributes = ["data-props", "data-leaf"];

    #scope: Scope.Closeable | undefined = undefined;
    #root: Renderer.Root<any, any, any> | undefined = undefined;
    #entry: ClientLeafEntry | undefined = undefined;
    #mountTarget: HTMLDivElement | undefined = undefined;
    #generation = 0;
    #pendingProps: string | null | undefined = undefined;

    connectedCallback(): void {
      this.#mount();
    }

    disconnectedCallback(): void {
      this.#unmount();
    }

    attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void {
      if (oldValue === newValue) return;
      if (name === "data-leaf") {
        if (this.isConnected) {
          this.#unmount();
          this.#mount();
        }
        return;
      }
      if (name === "data-props") {
        if (this.#root && this.#entry) {
          const nextProps = decodeProps(newValue, this.#entry);
          this.#root.setProps(nextProps);
        } else {
          this.#pendingProps = newValue;
        }
      }
    }

    #mount(): void {
      const leafName = this.getAttribute("data-leaf");
      if (!leafName) return;
      const entry = activeRegistry.get(leafName);
      if (!entry) {
        console.error(`[electric] Unknown client leaf "${leafName}"`);
        return;
      }

      const gen = ++this.#generation;
      this.#entry = entry;
      this.#pendingProps = undefined;

      const target = document.createElement("div");
      target.setAttribute("data-electric-leaf-root", leafName);
      this.replaceChildren(target);
      this.#mountTarget = target;

      const initialProps = decodeProps(this.getAttribute("data-props"), entry);
      const scope = Effect.runSync(Scope.make());
      this.#scope = scope;

      const leafKey = this.getAttribute("data-e-id") ?? `leaf-${++instanceCounter}`;

      const onEmit = (emitted: unknown) => {
        const mapped = entry.mapEvent ? entry.mapEvent(emitted) : defaultMapEvent(emitted);
        if (!mapped) return;

        this.dispatchEvent(
          new CustomEvent(mapped.name, {
            detail: mapped.detail,
            bubbles: true,
            composed: true,
          }),
        );

        const idAttr = this.getAttribute("data-e-id");
        if (idAttr !== null) {
          const nodeId = Number(idAttr);
          if (!Number.isNaN(nodeId)) {
            const payload = { detail: mapped.detail };
            if (activeDispatch) {
              activeDispatch(nodeId, mapped.name, payload);
            } else {
              defaultDispatchToServer(this.ownerDocument, nodeId, mapped.name, payload);
            }
          }
        }
      };

      const mountProgram = BrowserHost.mountEffect(
        entry.component as any,
        initialProps as any,
        target,
        {
          head: false,
          key: leafKey,
          onEmit,
        },
      ).pipe(Scope.provide(scope));

      void Effect.runPromise(mountProgram as Effect.Effect<Renderer.Root<any, any, any>>).then(
        (root) => {
          if (gen !== this.#generation || !this.isConnected) {
            void Effect.runPromise(Scope.close(scope, Exit.void));
            return;
          }
          this.#root = root;
          this.dataset.leafMounted = "true";
          if (this.#pendingProps !== undefined) {
            const latest = this.#pendingProps;
            this.#pendingProps = undefined;
            root.setProps(decodeProps(latest, entry));
          }
        },
        (err) => {
          console.error(`[electric] Failed to mount client leaf "${leafName}":`, err);
        },
      );
    }

    #unmount(): void {
      this.#generation++;
      const scope = this.#scope;
      this.#scope = undefined;
      this.#root = undefined;
      this.#entry = undefined;
      this.#pendingProps = undefined;
      delete this.dataset.leafMounted;
      if (this.#mountTarget && this.#mountTarget.parentNode === this) {
        this.removeChild(this.#mountTarget);
      }
      this.#mountTarget = undefined;
      if (scope) {
        void Effect.runPromise(Scope.close(scope, Exit.void));
      }
    }
  }

  customElements.define(tag, ElectricClientElement);
};
