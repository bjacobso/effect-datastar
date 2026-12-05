/**
 * The browser entry (`public/build/islands.js`): defines `<ds-island>` and applies the
 * saved color scheme. Everything else on the page is server-rendered and driven by Datastar.
 *
 * Each `<ds-island>` lazily loads `mount.ts` (`BrowserHost.mountEffect`) and its island
 * module (`loaders.ts`) when it connects, so a page downloads only the islands it uses.
 */
import { syncTheme } from "../theme/themes.ts";
import { type Host, type IslandEnvelope, READY, TAG } from "./host.ts";
import type { Island } from "./Island.ts";
import { loaders } from "./loaders.ts";
import type { Mounted } from "./mount.ts";

let runtime: Promise<typeof import("./mount.ts")> | undefined;
const loadRuntime = () => (runtime ??= import("./mount.ts"));

class IslandElement extends HTMLElement {
  #value: unknown = "";
  #mounted: Mounted | undefined;
  #island: Island<never> | undefined;
  #loading = false;
  #observer: MutationObserver | undefined;
  #content: Element | null = null;

  /** Bound by Datastar's `data-bind`. Setting it from outside re-renders without events. */
  get value(): unknown {
    return this.#value;
  }
  set value(next: unknown) {
    if (Object.is(next, this.#value)) return;
    this.#value = next;
    this.#render();
  }

  connectedCallback() {
    if (this.#mounted || this.#loading) return;
    let container = this.querySelector<HTMLElement>(":scope > [data-island-root]");
    if (!container) {
      container = document.createElement("div");
      container.setAttribute("data-island-root", "");
      container.setAttribute("data-ignore-morph", "");
      this.prepend(container);
    }
    // Kit parts may keep hidden form inputs and fire their own input/change events. Only
    // the host's `change` (from `setValue`) is for Datastar, so stop theirs at the root.
    for (const type of ["input", "change"]) {
      container.addEventListener(type, (e) => e.stopPropagation());
    }
    this.#observer = new MutationObserver((records) => {
      if (records.every((r) => r.attributeName === READY)) return;
      this.#render();
    });
    this.#observer.observe(this, { attributes: true });

    const name = this.getAttribute("name") ?? "";
    const load = loaders[name];
    if (!load) {
      console.error(`Unknown island "${name}"`, this);
      return;
    }
    this.#loading = true;
    const target = container;
    Promise.all([loadRuntime(), load()]).then(
      ([{ mount }, island]) => {
        this.#loading = false;
        if (!this.isConnected) {
          this.#observer?.disconnect();
          return;
        }
        this.#island = island;
        this.#content ??= this.querySelector(":scope > [data-island-content]");
        this.#mounted = mount(target);
        this.#render();
      },
      (error: unknown) => {
        this.#loading = false;
        console.error(`Could not load island "${name}"`, error);
      },
    );
  }

  disconnectedCallback() {
    queueMicrotask(() => {
      if (this.isConnected) return;
      this.#observer?.disconnect();
      this.#mounted?.unmount();
      this.#mounted = undefined;
    });
  }

  #host(): Host {
    return {
      value: this.#value,
      setValue: (next) => {
        if (Object.is(next, this.#value)) return;
        this.#value = next;
        this.#render();
        this.dispatchEvent(new Event("change", { bubbles: true }));
      },
      attr: (name) => this.getAttribute(name),
      emit: (type) => this.dispatchEvent(new Event(type)),
      content: this.#content,
    };
  }

  #attrs(): Readonly<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const attr of this.attributes) {
      if (attr.name !== "props" && attr.name !== "name" && attr.name !== READY) {
        out[attr.name] = attr.value;
      }
    }
    return out;
  }

  #render() {
    if (!this.#mounted || !this.#island) return;
    let props: unknown;
    try {
      props = JSON.parse(this.getAttribute("props") ?? "{}");
    } catch (error) {
      console.error(`Invalid props for island "${this.#island.name}"`, error);
      return;
    }
    const envelope: IslandEnvelope = {
      props,
      value: this.#value,
      attrs: this.#attrs(),
    };
    void this.#mounted.render(this.#island, envelope, this.#host()).then(() => {
      if (this.isConnected && !this.hasAttribute(READY)) {
        this.setAttribute(READY, "");
      }
    });
  }
}

syncTheme();
customElements.define(TAG, IslandElement);
