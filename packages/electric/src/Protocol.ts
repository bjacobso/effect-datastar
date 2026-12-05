/**
 * Typed wire protocol between a server-hosted `effect/ui` `WireHost` and the
 * thin browser applier (`client/electric.js`).
 *
 * Every mutation the `effect/ui` `Renderer` makes to its virtual host tree is
 * encoded as a compact `PatchOp`, batched per `commit()` into a `WireFrame`,
 * and streamed over SSE. Browser events flow back as plain `ClientEvent` data
 * matching `effect/ui/html` event payload shapes.
 */
import { Schema } from "effect";

export const PreventDefaultMode = Schema.Literals(["none", "true", "always"]);
export type PreventDefaultMode = typeof PreventDefaultMode.Type;

export const EventSpec = Schema.Struct({
  name: Schema.String,
  preventDefault: PreventDefaultMode,
});
export type EventSpec = typeof EventSpec.Type;

export const PatchOp = Schema.Union([
  Schema.Struct({
    _tag: Schema.Literal("CreateElement"),
    id: Schema.Number,
    tag: Schema.String,
    svg: Schema.Boolean,
  }),
  Schema.Struct({
    _tag: Schema.Literal("CreateText"),
    id: Schema.Number,
    text: Schema.String,
  }),
  Schema.Struct({
    _tag: Schema.Literal("SetText"),
    id: Schema.Number,
    text: Schema.String,
  }),
  Schema.Struct({
    _tag: Schema.Literal("SetAttr"),
    id: Schema.Number,
    name: Schema.String,
    value: Schema.NullOr(Schema.String),
  }),
  Schema.Struct({
    _tag: Schema.Literal("SetProp"),
    id: Schema.Number,
    name: Schema.String,
    value: Schema.Unknown,
  }),
  Schema.Struct({
    _tag: Schema.Literal("InsertBefore"),
    parentId: Schema.Number,
    nodeId: Schema.Number,
    refId: Schema.NullOr(Schema.Number),
  }),
  Schema.Struct({
    _tag: Schema.Literal("Remove"),
    id: Schema.Number,
  }),
  Schema.Struct({
    _tag: Schema.Literal("RemoveChildren"),
    parentId: Schema.Number,
  }),
  Schema.Struct({
    _tag: Schema.Literal("SetEvents"),
    id: Schema.Number,
    events: Schema.Array(EventSpec),
  }),
  Schema.Struct({
    _tag: Schema.Literal("SetTitle"),
    title: Schema.String,
  }),
  Schema.Struct({
    _tag: Schema.Literal("Focus"),
    id: Schema.Number,
  }),
  Schema.Struct({
    _tag: Schema.Literal("Blur"),
    id: Schema.Number,
  }),
  Schema.Struct({
    _tag: Schema.Literal("ScrollIntoView"),
    id: Schema.Number,
  }),
]);
export type PatchOp = typeof PatchOp.Type;

export const WireFrame = Schema.Struct({
  seq: Schema.Number,
  ops: Schema.Array(PatchOp),
});
export type WireFrame = typeof WireFrame.Type;

export const ClientEvent = Schema.Struct({
  sessionId: Schema.String,
  nodeId: Schema.Number,
  event: Schema.String,
  payload: Schema.Unknown,
});
export type ClientEvent = typeof ClientEvent.Type;

/**
 * Initial hydration metadata embedded alongside server-rendered HTML so
 * `electric.js` adopts the exact server `WireNode` IDs and event registrations
 * with zero flash and zero re-render.
 */
export interface InitPayload {
  readonly sessionId: string;
  readonly seq: number;
  readonly events: Record<string, ReadonlyArray<EventSpec>>;
  readonly props: Record<string, Record<string, unknown>>;
  readonly streamUrl: string;
  readonly eventUrl: string;
}

/**
 * Full-tree recovery snapshot emitted as `event: snapshot` when a reconnecting
 * client's `since` sequence fell behind the server's bounded frame ring buffer.
 */
export interface SnapshotPayload {
  readonly seq: number;
  readonly html: string;
  readonly init: InitPayload;
}

export type FrameReplay =
  | { readonly _tag: "Delta"; readonly frames: ReadonlyArray<WireFrame> }
  | {
      readonly _tag: "Snapshot";
      readonly seq: number;
      readonly html: string;
      readonly init: InitPayload;
    };
