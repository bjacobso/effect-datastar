/**
 * `ClientLeaf`: typed server-side helper for mounting client-only `effect/ui`
 * components inside a server-hosted `WireHost` view.
 *
 * A `ClientLeaf` renders an `<electric-client data-leaf="..." data-props="...">`
 * custom element via `Html.customElement`.
 * - Server re-renders that change `props` emit a single `SetAttr("data-props", ...)`
 *   patch op, which updates the mounted `BrowserHost` root via `root.setProps(...)`
 *   without remounting.
 * - Events emitted by the client `effect/ui` component (`onEmit`) are forwarded
 *   back to the server parent's `.on(eventName, handler)` with Schema-decoded
 *   `detail`.
 */
import { Schema } from "effect";
import type { View } from "effect/ui";
import { Html } from "effect/ui/html";

export const CLIENT_LEAF_TAG = "electric-client" as const;

type EventTypesOf<E> = {
  readonly [K in keyof E]: E[K] extends Schema.Decoder<infer A> ? A : never;
};

export interface ClientLeafConfig<
  Name extends string,
  Props extends Schema.Top,
  Events extends Readonly<Record<string, Schema.Decoder<unknown>>>,
> {
  readonly name: Name;
  readonly props: Props;
  readonly events: Events;
}

export interface ClientLeafBinding<
  Name extends string,
  Props,
  Events extends Readonly<Record<string, Schema.Decoder<unknown>>>,
> {
  <Msg>(
    h: Html.H<Msg>,
    props: Props,
  ): View.Shorthand<
    Html.CustomElement<Msg, never, {}, EventTypesOf<Events>, typeof CLIENT_LEAF_TAG>
  >;
  readonly tag: typeof CLIENT_LEAF_TAG;
  readonly name: Name;
  readonly props: Schema.Codec<Props, unknown>;
  readonly events: Events;
}

/**
 * Defines a typed client leaf contract shared between a server-hosted
 * `WireHost` parent and the browser `registerClientLeaves` registry.
 */
export const define = <
  const Name extends string,
  Props extends Schema.Codec<any, any, never, never>,
  const Events extends Readonly<Record<string, Schema.Decoder<unknown>>> = {},
>(
  config: ClientLeafConfig<Name, Props, Events>,
): ClientLeafBinding<Name, Props["Type"], Events> => {
  const custom = Html.customElement({
    tag: CLIENT_LEAF_TAG,
    events: config.events,
  });
  const encodeProps = Schema.encodeUnknownSync(config.props);

  const render = <Msg>(
    h: Html.H<Msg>,
    props: Props["Type"],
  ): View.Shorthand<
    Html.CustomElement<Msg, never, {}, EventTypesOf<Events>, typeof CLIENT_LEAF_TAG>
  > => {
    const encoded = encodeProps(props);
    return custom(h)
      .attr("data-leaf", config.name)
      .attr("data-props", JSON.stringify(encoded)) as View.Shorthand<
      Html.CustomElement<Msg, never, {}, EventTypesOf<Events>, typeof CLIENT_LEAF_TAG>
    >;
  };

  Object.defineProperty(render, "name", {
    value: config.name,
    enumerable: true,
    configurable: true,
  });

  return Object.assign(render, {
    tag: CLIENT_LEAF_TAG,
    props: config.props as Schema.Codec<Props["Type"], unknown>,
    events: config.events,
  }) as ClientLeafBinding<Name, Props["Type"], Events>;
};
