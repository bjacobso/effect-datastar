/**
 * Counters for load tests (`examples/demo/scripts/load/`): open SSE streams, bytes
 * and events sent, SQL statements and the time spent in them, renders and their time.
 *
 * The counters are plain numbers, always updated (an increment is cheaper
 * than checking a flag). Timing costs something, so it is off until `enableTiming()`.
 *
 * This module is platform-neutral. What needs Node (timing every `node:sqlite`
 * statement, sampling the event loop, memory and CPU) is in `NodeMetrics`, whose
 * `install()` also switches the timers here on.
 */

export const counters = {
  /** SSE responses currently open (live views; one-shot actions open and close at once). */
  streamsOpen: 0,
  streamsOpened: 0,
  /** Bytes and Datastar events written to SSE responses. */
  sseBytes: 0,
  sseEvents: 0,
  /** SQL statements run, and milliseconds spent running them (counted by `NodeMetrics.install`). */
  sqlStatements: 0,
  sqlMs: 0,
  /** `Html.render` calls (patches; whole pages are `document`) and their milliseconds. */
  renders: 0,
  renderMs: 0,
  /** Live list work: page re-queries and row re-fetches. */
  requeries: 0,
  refetches: 0,
  /** Shared live views running (see `Datastar/Shared.ts`): one per distinct view, however many tabs show it. */
  sharedViews: 0,
};

/** Whether `enableTiming` ran: renders are timed. */
export let installed = false;

/** Switches on the timers (`timeRender`). Idempotent. */
export const enableTiming = () => {
  installed = true;
};

/** Runs `f`, counted in `renders` (and timed into `renderMs` once timing is enabled). */
export const timeRender = <A>(f: () => A): A => {
  counters.renders++;
  if (!installed) return f();
  const start = performance.now();
  try {
    return f();
  } finally {
    counters.renderMs += performance.now() - start;
  }
};

/** A snapshot of the cumulative counters. */
export const snapshot = () => ({ time: Date.now(), counters: { ...counters } });
