/**
 * The host side of an island: the custom element's tag, event contract, and what an
 * island sees of its `<ds-island>` host element.
 */
import { Schema } from "effect";
import { UiSchema } from "effect/ui";

export const TAG = "ds-island";

/** Set on the host once the island has mounted in the browser (until then it is the server's placeholder). */
export const READY = "data-island-ready";

/** What a placeholder or host adapter sees of its `<ds-island>` element. */
export interface Host {
  /** The value Datastar binds with `data-bind` on the host. */
  readonly value: unknown;
  /** Sets the value and tells Datastar (a `change` event on the host). */
  readonly setValue: (value: unknown) => void;
  /** An attribute of the host, e.g. one Datastar sets with `data-attr:*`. */
  readonly attr: (name: string) => string | null;
  /** Dispatches an event on the host, for `data-on:*`. */
  readonly emit: (type: string) => void;
  /** The hidden holder of the host's server-rendered content (`Island.Mount`'s `content`). */
  readonly content: Element | null;
}

/** Snapshot of host state passed as props to an `effect/ui/html` island component. */
export const IslandEnvelopeSchema = Schema.Struct({
  props: Schema.Unknown,
  value: Schema.Unknown,
  attrs: Schema.Record(Schema.String, Schema.String),
});

export interface IslandEnvelope<P = unknown> {
  readonly props: P;
  readonly value: unknown;
  readonly attrs: Readonly<Record<string, string>>;
}

/** Events emitted by an `effect/ui/html` island component back to `<ds-island>`. */
export const IslandEvent = UiSchema.TaggedEnum({
  SetValue: { value: Schema.Unknown },
  Emit: { type: Schema.String },
});
export type IslandEvent = typeof IslandEvent.Type;
