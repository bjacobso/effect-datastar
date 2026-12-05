/**
 * Electric Effect — thin browser DOM applier (~3 KB).
 *
 * Adopts the server-rendered `WireHost` tree, streams batched `WireFrame`
 * diffs over SSE, and forwards DOM events back to the server as plain
 * `effect/ui/html` payloads. Zero framework runtime on the client.
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const DELEGATED_EVENTS = ["click", "input", "change", "submit", "keydown", "focusin", "focusout"];

const initEl = document.getElementById("__electric_init__");
const rootEl = document.getElementById("electric-root");

if (initEl && rootEl) {
  const init = JSON.parse(initEl.textContent || "{}");
  const { sessionId, streamUrl, eventUrl } = init;

  /** @type {Map<number, Node>} */
  const nodes = new Map([[0, rootEl]]);

  /** @type {Map<number, Map<string, "none" | "true" | "always">>} */
  const eventMap = new Map();

  const setEventsFor = (id, specs) => {
    if (!specs || specs.length === 0) {
      eventMap.delete(id);
      return;
    }
    const map = new Map();
    for (const s of specs) map.set(s.name, s.preventDefault);
    eventMap.set(id, map);
  };

  // 1. Adopt server-rendered elements (`data-e-id`) and text markers (`<!--t:ID-->...<!--/t-->`)
  const adoptTree = (container) => {
    for (const el of container.querySelectorAll("[data-e-id]")) {
      const id = Number(el.getAttribute("data-e-id"));
      if (!Number.isNaN(id)) nodes.set(id, el);
    }

    const walker = document.createTreeWalker(container, NodeFilter.SHOW_COMMENT);
    /** @type {Array<{ open: Comment, id: number }>} */
    const textMarkers = [];
    let comment = walker.nextNode();
    while (comment) {
      const text = comment.nodeValue || "";
      if (text.startsWith("t:")) {
        const id = Number(text.slice(2));
        if (!Number.isNaN(id)) textMarkers.push({ open: /** @type {Comment} */ (comment), id });
      }
      comment = walker.nextNode();
    }

    for (const { open, id } of textMarkers) {
      const parent = open.parentNode;
      if (!parent) continue;
      const next = open.nextSibling;
      if (next && next.nodeType === Node.TEXT_NODE) {
        nodes.set(id, next);
        const close = next.nextSibling;
        if (close && close.nodeType === Node.COMMENT_NODE && close.nodeValue === "/t") {
          parent.removeChild(close);
        }
      } else {
        const empty = document.createTextNode("");
        parent.insertBefore(empty, next);
        nodes.set(id, empty);
        if (next && next.nodeType === Node.COMMENT_NODE && next.nodeValue === "/t") {
          parent.removeChild(next);
        }
      }
      parent.removeChild(open);
    }
  };

  const hydrateInit = (payload) => {
    for (const [idStr, specs] of Object.entries(payload.events || {})) {
      setEventsFor(Number(idStr), specs);
    }
    for (const [idStr, props] of Object.entries(payload.props || {})) {
      const el = nodes.get(Number(idStr));
      if (!el) continue;
      for (const [k, v] of Object.entries(props)) {
        if (k in el) el[k] = v;
      }
    }
  };

  adoptTree(rootEl);
  hydrateInit(init);

  // 2. Apply batched `WireFrame` ops from the server
  const applyOp = (op) => {
    switch (op._tag) {
      case "CreateElement": {
        const el = op.svg
          ? document.createElementNS(SVG_NS, op.tag)
          : document.createElement(op.tag);
        el.setAttribute("data-e-id", String(op.id));
        nodes.set(op.id, el);
        break;
      }
      case "CreateText": {
        nodes.set(op.id, document.createTextNode(op.text));
        break;
      }
      case "SetText": {
        const n = nodes.get(op.id);
        if (n) n.nodeValue = op.text;
        break;
      }
      case "SetAttr": {
        const el = nodes.get(op.id);
        if (!el || el.nodeType !== Node.ELEMENT_NODE) break;
        if (op.value === null) el.removeAttribute(op.name);
        else el.setAttribute(op.name, op.value);
        break;
      }
      case "SetProp": {
        const el = nodes.get(op.id);
        if (!el) break;
        if (
          op.name === "value" &&
          el === document.activeElement &&
          el.value === String(op.value ?? "")
        ) {
          break;
        }
        el[op.name] = op.value;
        break;
      }
      case "InsertBefore": {
        const parent = nodes.get(op.parentId);
        const child = nodes.get(op.nodeId);
        const ref = op.refId !== null ? (nodes.get(op.refId) ?? null) : null;
        if (parent && child) parent.insertBefore(child, ref);
        break;
      }
      case "Remove": {
        const n = nodes.get(op.id);
        if (n && n.parentNode) n.parentNode.removeChild(n);
        nodes.delete(op.id);
        eventMap.delete(op.id);
        break;
      }
      case "RemoveChildren": {
        const parent = nodes.get(op.parentId);
        if (parent) parent.textContent = "";
        break;
      }
      case "SetEvents": {
        setEventsFor(op.id, op.events);
        break;
      }
      case "SetTitle": {
        document.title = op.title;
        break;
      }
      case "Focus": {
        const el = nodes.get(op.id);
        if (el && typeof el.focus === "function") el.focus();
        break;
      }
      case "Blur": {
        const el = nodes.get(op.id);
        if (el && typeof el.blur === "function") el.blur();
        break;
      }
      case "ScrollIntoView": {
        const el = nodes.get(op.id);
        if (el && typeof el.scrollIntoView === "function") el.scrollIntoView();
        break;
      }
    }
  };

  // 3. Connect SSE stream for live diffs with automatic reconnect & snapshot recovery
  let lastSeq = typeof init.seq === "number" ? init.seq : 0;
  /** @type {EventSource | null} */
  let source = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let reconnectTimer = null;
  let retryDelay = 250;
  const MAX_RETRY_DELAY = 5000;

  /** @param {"connected" | "reconnecting"} state */
  const setState = (state) => {
    rootEl.setAttribute("data-electric-state", state);
    rootEl.dataset.electricConnected = state === "connected" ? "true" : "false";
  };

  const buildStreamUrl = () => {
    const sep = streamUrl.includes("?") ? "&" : "?";
    return `${streamUrl}${sep}since=${lastSeq}`;
  };

  const scheduleReconnect = () => {
    if (reconnectTimer !== null) return;
    setState("reconnecting");
    const delay = retryDelay;
    retryDelay = Math.min(retryDelay * 2, MAX_RETRY_DELAY);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  };

  const connect = () => {
    if (source) {
      source.close();
      source = null;
    }
    const es = new EventSource(buildStreamUrl());
    source = es;

    es.addEventListener("open", () => {
      if (source !== es) return;
      retryDelay = 250;
      setState("connected");
    });

    es.addEventListener("error", () => {
      if (source !== es) return;
      es.close();
      source = null;
      scheduleReconnect();
    });

    es.addEventListener("frame", (evt) => {
      const frame = JSON.parse(evt.data);
      if (typeof frame.seq === "number") {
        if (frame.seq <= lastSeq) return;
        lastSeq = frame.seq;
      }
      for (const op of frame.ops) applyOp(op);
    });

    es.addEventListener("snapshot", (evt) => {
      const snapshot = JSON.parse(evt.data);
      rootEl.innerHTML = snapshot.html;
      nodes.clear();
      nodes.set(0, rootEl);
      eventMap.clear();
      adoptTree(rootEl);
      hydrateInit(snapshot.init || {});
      if (typeof snapshot.seq === "number") {
        lastSeq = snapshot.seq;
      } else if (snapshot.init && typeof snapshot.init.seq === "number") {
        lastSeq = snapshot.init.seq;
      }
    });
  };

  setState("reconnecting");
  connect();

  // 4. Build `effect/ui/html`-compatible plain payloads for DOM events
  const buildPayload = (type, target, evt) => {
    switch (type) {
      case "input":
      case "change":
        return {
          value: target.value ?? "",
          checked: Boolean(target.checked),
        };
      case "submit": {
        const form = target.tagName === "FORM" ? target : target.form;
        const fields = {};
        if (form) {
          const data = new FormData(form);
          for (const [k, v] of data.entries()) {
            fields[k] = typeof v === "string" ? v : v.name;
          }
        }
        return { fields };
      }
      case "keydown":
        return {
          key: evt.key,
          code: evt.code,
          shift: evt.shiftKey,
          ctrl: evt.ctrlKey,
          alt: evt.altKey,
          meta: evt.metaKey,
          repeat: evt.repeat,
          composing: evt.isComposing,
        };
      default:
        return {};
    }
  };

  const findHandler = (startEl, eventName) => {
    let el = startEl;
    while (el && el !== rootEl.parentNode) {
      if (el.nodeType === Node.ELEMENT_NODE) {
        const idAttr = el.getAttribute("data-e-id");
        if (idAttr !== null) {
          const id = Number(idAttr);
          const specs = eventMap.get(id);
          if (specs && specs.has(eventName)) {
            return { id, el, preventDefault: specs.get(eventName) };
          }
        }
      }
      el = el.parentNode;
    }
    return null;
  };

  let eventQueue = Promise.resolve();
  const sendEvent = (nodeId, event, payload) => {
    eventQueue = eventQueue.then(() =>
      fetch(eventUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionId, nodeId, event, payload }),
        keepalive: true,
      }).catch(() => {}),
    );
  };

  for (const eventName of DELEGATED_EVENTS) {
    rootEl.addEventListener(eventName, (evt) => {
      const target = evt.target;
      if (!target || target.nodeType !== Node.ELEMENT_NODE) return;
      const match = findHandler(target, eventName);
      if (!match) return;
      if (
        eventName === "submit" ||
        match.preventDefault === "always" ||
        match.preventDefault === "true"
      ) {
        evt.preventDefault();
      }
      const payload = buildPayload(eventName, match.el, evt);
      sendEvent(match.id, eventName, payload);
    });
  }
}
