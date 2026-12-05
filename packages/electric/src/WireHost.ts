/**
 * `WireHost`: a server-side `Renderer.Host` for `effect/ui`.
 *
 * Mounts any standard `Html.component` on the server inside an Effect `Scope`.
 * Every DOM mutation the `effect/ui` `Renderer` makes is recorded on an
 * in-memory `WireNode` tree and flushed on `commit()` as a batched `WireFrame`
 * of minimal `PatchOp`s. Browser events arrive as plain `ClientEvent` payloads
 * and are dispatched straight back into the component's `effect/ui` runtime.
 */
import { Effect, Layer, Queue, Stream } from "effect";
import type * as Scope from "effect/Scope";
import { type Component, Renderer, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import type { EventSpec, FrameReplay, InitPayload, PatchOp, WireFrame } from "./Protocol.ts";

const DEFAULT_MAX_HISTORY = 64;

const VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "source",
  "track",
  "wbr",
]);

const SVG_TAGS = new Set([
  "svg",
  "g",
  "path",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "rect",
  "text",
  "tspan",
  "textPath",
  "defs",
  "use",
  "symbol",
  "clipPath",
  "mask",
  "pattern",
  "marker",
  "linearGradient",
  "radialGradient",
  "stop",
  "filter",
  "image",
  "foreignObject",
]);

const CONTROLLED_PROPS: ReadonlySet<string> = new Set(["value", "checked", "selected", "open"]);

const escapeText = (text: string): string =>
  text.replace(/[&<>]/g, (ch) => (ch === "&" ? "&amp;" : ch === "<" ? "&lt;" : "&gt;"));

const escapeAttr = (value: string): string =>
  value.replace(/[&"<>]/g, (ch) =>
    ch === "&" ? "&amp;" : ch === '"' ? "&quot;" : ch === "<" ? "&lt;" : "&gt;",
  );

export interface WireRoot {
  readonly _tag: "Root";
  readonly id: 0;
  readonly children: Array<WireChild>;
}

export interface WireElement {
  readonly _tag: "Element";
  readonly id: number;
  readonly tag: string;
  readonly svg: boolean;
  readonly attrs: Map<string, string>;
  readonly props: Map<string, unknown>;
  events: Renderer.Events | undefined;
  eventSpecs: ReadonlyArray<EventSpec>;
  parent: WireParent | undefined;
  readonly children: Array<WireChild>;
}

export interface WireText {
  readonly _tag: "Text";
  readonly id: number;
  text: string;
  parent: WireParent | undefined;
}

export type WireChild = WireElement | WireText;
export type WireParent = WireRoot | WireElement;
export type WireNode = WireRoot | WireElement | WireText;

export interface InitPayloadOptions {
  readonly sessionId: string;
  readonly streamUrl: string;
  readonly eventUrl: string;
}

export interface WireHostInstance {
  readonly root: WireRoot;
  readonly host: Renderer.Host<WireNode>;
  readonly htmlHostLayer: Layer.Layer<Html.Host>;
  readonly rendererLayer: Layer.Layer<Renderer.Renderer | Html.Host>;
  /** Current document title set by component `head`. */
  readonly title: () => string | undefined;
  /** Current monotonic frame sequence number (0 before first commit). */
  readonly seq: () => number;
  /** Subscribe to every committed `WireFrame` after subscription. */
  readonly frames: Stream.Stream<WireFrame>;
  /** Synchronous low-level subscription returning an unsubscribe function. */
  readonly subscribe: (listener: (frame: WireFrame) => void) => () => void;
  /** Bounded ring buffer of the last `maxHistory` committed frames. */
  readonly history: () => ReadonlyArray<WireFrame>;
  /**
   * Return missed frames since `sinceSeq` as a `Delta`, or a full `Snapshot`
   * if `sinceSeq` fell behind the bounded frame ring buffer.
   */
  readonly framesSince: (sinceSeq: number, initOptions?: InitPayloadOptions) => FrameReplay;
  /** Dispatch a browser event into the mounted `effect/ui` tree. */
  readonly dispatchEvent: (nodeId: number, event: string, payload: unknown) => boolean;
  /** Serialize the current tree to SSR HTML with adoption markers. */
  readonly toHtml: () => string;
  /** Build initial hydration metadata for `electric.js`. */
  readonly initPayload: (options: InitPayloadOptions) => InitPayload;
}

const preventDefaultMode = (
  options: View.EventOptions | undefined,
): EventSpec["preventDefault"] => {
  if (options?.preventDefault === "always") return "always";
  if (options?.preventDefault === true) return "true";
  return "none";
};

export const make = (options?: {
  readonly recordHistory?: boolean | undefined;
  readonly maxHistory?: number | undefined;
}): WireHostInstance => {
  let nextId = 1;
  let seq = 0;
  let evictedUpTo = 0;
  let currentTitle: string | undefined = undefined;
  let pendingOps: Array<PatchOp> = [];
  const maxHistory = Math.max(0, options?.maxHistory ?? DEFAULT_MAX_HISTORY);
  const ringBuffer: Array<WireFrame> = [];

  const root: WireRoot = {
    _tag: "Root",
    id: 0,
    children: [],
  };

  const nodesById = new Map<number, WireNode>([[0, root]]);
  const subscribers = new Set<(frame: WireFrame) => void>();

  const pushOp = (op: PatchOp) => {
    pendingOps.push(op);
  };

  const detach = (node: WireChild) => {
    const parent = node.parent;
    if (!parent) return;
    const idx = parent.children.indexOf(node);
    if (idx !== -1) parent.children.splice(idx, 1);
    node.parent = undefined;
  };

  const deleteSubtree = (node: WireChild) => {
    nodesById.delete(node.id);
    if (node._tag === "Element") {
      for (const child of node.children) {
        deleteSubtree(child);
      }
    }
  };

  const flush = () => {
    if (pendingOps.length === 0) return;
    const frame: WireFrame = {
      seq: ++seq,
      ops: pendingOps,
    };
    pendingOps = [];
    if (maxHistory > 0) {
      ringBuffer.push(frame);
      if (ringBuffer.length > maxHistory) {
        const evicted = ringBuffer.shift()!;
        evictedUpTo = evicted.seq;
      }
    } else {
      evictedUpTo = frame.seq;
    }
    for (const sub of subscribers) {
      sub(frame);
    }
  };

  const host: Renderer.Host<WireNode> = {
    elements: "any",
    controlled: CONTROLLED_PROPS,
    runsMounts: false,

    createElement(tag, _props, parent) {
      const id = nextId++;
      const svg =
        tag === "svg" ||
        (parent !== undefined &&
          parent._tag === "Element" &&
          parent.svg &&
          parent.tag !== "foreignObject" &&
          SVG_TAGS.has(tag));
      const el: WireElement = {
        _tag: "Element",
        id,
        tag,
        svg,
        attrs: new Map(),
        props: new Map(),
        events: undefined,
        eventSpecs: [],
        parent: undefined,
        children: [],
      };
      nodesById.set(id, el);
      pushOp({ _tag: "CreateElement", id, tag, svg });
      return el;
    },

    createText(text) {
      const id = nextId++;
      const node: WireText = {
        _tag: "Text",
        id,
        text,
        parent: undefined,
      };
      nodesById.set(id, node);
      pushOp({ _tag: "CreateText", id, text });
      return node;
    },

    setText(node, text) {
      if (node._tag !== "Text") return;
      if (node.text === text) return;
      node.text = text;
      pushOp({ _tag: "SetText", id: node.id, text });
    },

    setAttr(node, name, value) {
      if (node._tag !== "Element") return;
      if (value === undefined) {
        if (!node.attrs.has(name)) return;
        node.attrs.delete(name);
        pushOp({ _tag: "SetAttr", id: node.id, name, value: null });
      } else {
        if (node.attrs.get(name) === value) return;
        node.attrs.set(name, value);
        pushOp({ _tag: "SetAttr", id: node.id, name, value });
      }
    },

    setProp(node, name, value) {
      if (node._tag !== "Element") return;
      const prev = node.props.get(name);
      if (Object.is(prev, value) && !CONTROLLED_PROPS.has(name)) return;
      node.props.set(name, value);
      pushOp({ _tag: "SetProp", id: node.id, name, value });
    },

    insertBefore(parent, node, ref) {
      if (parent._tag === "Text" || node._tag === "Root") return;
      detach(node);
      node.parent = parent;
      if (ref && ref._tag !== "Root") {
        const idx = parent.children.indexOf(ref);
        if (idx !== -1) {
          parent.children.splice(idx, 0, node);
        } else {
          parent.children.push(node);
        }
      } else {
        parent.children.push(node);
      }
      pushOp({
        _tag: "InsertBefore",
        parentId: parent.id,
        nodeId: node.id,
        refId: ref && ref._tag !== "Root" ? ref.id : null,
      });
    },

    remove(node) {
      if (node._tag === "Root") return;
      detach(node);
      deleteSubtree(node);
      pushOp({ _tag: "Remove", id: node.id });
    },

    removeChildren(parent, nodes) {
      if (parent._tag === "Text") return;
      for (const n of nodes) {
        if (n._tag !== "Root") {
          n.parent = undefined;
          deleteSubtree(n);
        }
      }
      parent.children.length = 0;
      pushOp({ _tag: "RemoveChildren", parentId: parent.id });
    },

    parentOf(node) {
      return node._tag === "Root" ? undefined : node.parent;
    },

    nextOf(node) {
      if (node._tag === "Root" || !node.parent) return undefined;
      const siblings = node.parent.children;
      const idx = siblings.indexOf(node);
      return idx >= 0 && idx + 1 < siblings.length ? siblings[idx + 1] : undefined;
    },

    setEvents(node, handlers, dispatch, eventOptions) {
      if (node._tag !== "Element") return;
      const specs: Array<EventSpec> = [];
      for (const name of Object.keys(handlers)) {
        specs.push({
          name,
          preventDefault: preventDefaultMode(eventOptions[name]),
        });
      }
      node.events = specs.length > 0 ? { handlers, dispatch, options: eventOptions } : undefined;
      node.eventSpecs = specs;
      pushOp({ _tag: "SetEvents", id: node.id, events: specs });
    },

    head(headValue) {
      const title =
        typeof headValue === "object" &&
        headValue !== null &&
        "title" in headValue &&
        typeof headValue.title === "string"
          ? headValue.title
          : undefined;
      if (title !== undefined && title !== currentTitle) {
        currentTitle = title;
        pushOp({ _tag: "SetTitle", title });
      }
    },

    commit() {
      flush();
    },
  };

  const htmlHostLayer = Layer.succeed(Html.Host, {
    focus: (element) => {
      const node = element as unknown as WireNode | undefined;
      if (node && node._tag === "Element") {
        pushOp({ _tag: "Focus", id: node.id });
        flush();
      }
    },
    blur: (element) => {
      const node = element as unknown as WireNode | undefined;
      if (node && node._tag === "Element") {
        pushOp({ _tag: "Blur", id: node.id });
        flush();
      }
    },
    scrollIntoView: (element) => {
      const node = element as unknown as WireNode | undefined;
      if (node && node._tag === "Element") {
        pushOp({ _tag: "ScrollIntoView", id: node.id });
        flush();
      }
    },
    measure: () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0 }),
    select: () => {},
    requestSubmit: () => false,
    showPicker: () => false,
  });

  const rendererLayer = Layer.merge(Renderer.layer(host), htmlHostLayer);

  const frames: Stream.Stream<WireFrame> = Stream.callback<WireFrame>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const listener = (frame: WireFrame) => {
          Queue.offerUnsafe(queue, frame);
        };
        subscribers.add(listener);
        return listener;
      }),
      (listener) =>
        Effect.sync(() => {
          subscribers.delete(listener);
        }),
    ),
  );

  const dispatchEvent = (nodeId: number, event: string, payload: unknown): boolean => {
    let cursor: WireNode | undefined = nodesById.get(nodeId);
    while (cursor && cursor._tag !== "Root") {
      if (cursor._tag === "Element" && cursor.events) {
        const handler = cursor.events.handlers[event];
        if (handler !== undefined) {
          return cursor.events.dispatch(event, handler, payload);
        }
      }
      cursor = cursor.parent;
    }
    return false;
  };

  const renderNode = (node: WireChild): string => {
    if (node._tag === "Text") {
      return `<!--t:${node.id}-->${escapeText(node.text)}<!--/t-->`;
    }
    let attrStr = ` data-e-id="${node.id}"`;
    const written = new Set<string>();
    for (const [name, value] of node.attrs) {
      written.add(name);
      attrStr += value === "" ? ` ${name}` : ` ${name}="${escapeAttr(value)}"`;
    }
    for (const [name, value] of node.props) {
      if (
        name === "value" &&
        node.tag === "input" &&
        value !== undefined &&
        !written.has("value")
      ) {
        attrStr += ` value="${escapeAttr(String(value))}"`;
      } else if (
        (name === "checked" || name === "selected" || name === "open") &&
        value === true &&
        !written.has(name)
      ) {
        attrStr += ` ${name}`;
      }
    }
    if (VOID_TAGS.has(node.tag)) {
      return `<${node.tag}${attrStr}>`;
    }
    if (node.tag === "textarea") {
      const textVal = node.props.get("value");
      const inner =
        typeof textVal === "string"
          ? escapeText(textVal)
          : node.children.map((c) => (c._tag === "Text" ? escapeText(c.text) : "")).join("");
      return `<${node.tag}${attrStr}>${inner}</${node.tag}>`;
    }
    const inner = node.children.map(renderNode).join("");
    return `<${node.tag}${attrStr}>${inner}</${node.tag}>`;
  };

  const toHtml = (): string => root.children.map(renderNode).join("");

  const collectInit = (
    node: WireChild,
    eventsOut: Record<string, ReadonlyArray<EventSpec>>,
    propsOut: Record<string, Record<string, unknown>>,
  ) => {
    if (node._tag !== "Element") return;
    if (node.eventSpecs.length > 0) {
      eventsOut[String(node.id)] = node.eventSpecs;
    }
    if (node.props.size > 0) {
      const p: Record<string, unknown> = {};
      for (const [k, v] of node.props) {
        if (CONTROLLED_PROPS.has(k)) p[k] = v;
      }
      if (Object.keys(p).length > 0) propsOut[String(node.id)] = p;
    }
    for (const child of node.children) {
      collectInit(child, eventsOut, propsOut);
    }
  };

  const initPayload = ({ sessionId, streamUrl, eventUrl }: InitPayloadOptions): InitPayload => {
    const events: Record<string, ReadonlyArray<EventSpec>> = {};
    const props: Record<string, Record<string, unknown>> = {};
    for (const child of root.children) {
      collectInit(child, events, props);
    }
    return { sessionId, seq, events, props, streamUrl, eventUrl };
  };

  const subscribe = (listener: (frame: WireFrame) => void): (() => void) => {
    subscribers.add(listener);
    return () => {
      subscribers.delete(listener);
    };
  };

  const framesSince = (sinceSeq: number, initOptions?: InitPayloadOptions): FrameReplay => {
    if (Number.isNaN(sinceSeq) || sinceSeq < evictedUpTo) {
      return {
        _tag: "Snapshot",
        seq,
        html: toHtml(),
        init: initPayload(initOptions ?? { sessionId: "", streamUrl: "", eventUrl: "" }),
      };
    }
    if (sinceSeq >= seq) {
      return { _tag: "Delta", frames: [] };
    }
    return {
      _tag: "Delta",
      frames: ringBuffer.filter((f) => f.seq > sinceSeq),
    };
  };

  return {
    root,
    host,
    htmlHostLayer,
    rendererLayer,
    title: () => currentTitle,
    seq: () => seq,
    frames,
    subscribe,
    history: () => ringBuffer.slice(),
    framesSince,
    dispatchEvent,
    toHtml,
    initPayload,
  };
};

export interface MountedWire<Model, Msg, Props> {
  readonly wire: WireHostInstance;
  readonly root: Renderer.Root<Model, Msg, Props>;
}

/**
 * Mounts an `effect/ui` `Html.component` on a fresh server-side `WireHost` for
 * the lifetime of the current `Scope`.
 */
export const mount = <
  Name extends string,
  Props,
  Model,
  Msg,
  Events,
  R,
  V extends View.Elements,
  RP = never,
>(
  component: Component.Members<Name, Props, Model, Msg, Events, R, V, any>,
  props: Component.PropsInput<Props, never, RP>,
  options?: {
    readonly recordHistory?: boolean | undefined;
    readonly maxHistory?: number | undefined;
    readonly key?: string | undefined;
  },
): Effect.Effect<
  MountedWire<Model, Msg, Props>,
  never,
  Exclude<R | RP, Renderer.Renderer | Html.Host> | Scope.Scope
> =>
  Effect.gen(function* () {
    const wire = make({
      recordHistory: options?.recordHistory,
      maxHistory: options?.maxHistory,
    });
    const root = yield* Renderer.mount(component, props, wire.root, {
      key: options?.key,
    }).pipe(Effect.provide(wire.rendererLayer)) as Effect.Effect<
      Renderer.Root<Model, Msg, Props>,
      never,
      Exclude<R | RP, Renderer.Renderer | Html.Host> | Scope.Scope
    >;
    return { wire, root };
  });
