/**
 * The Node.js side of `Metrics`: times every `node:sqlite` statement, samples the event
 * loop, and adds memory, CPU and the process id to the snapshot.
 *
 * Kept out of the core barrel so that `effect-datastar` itself imports nothing from Node.
 * `install()` is what an app calls (only with `METRICS=1`, when it adds an unauthenticated
 * `GET /_metrics` route: never in production).
 */
import { monitorEventLoopDelay } from "node:perf_hooks";
import { StatementSync } from "node:sqlite";
import * as Metrics from "./Metrics.ts";

let installed = false;
let eld: ReturnType<typeof monitorEventLoopDelay> | undefined;

/** Turns on `Metrics`' timers, times every `node:sqlite` statement and samples the event loop. Idempotent. */
export const install = () => {
  if (installed) return;
  installed = true;
  Metrics.enableTiming();
  eld = monitorEventLoopDelay({ resolution: 10 });
  eld.enable();
  type Exec = (this: StatementSync, ...params: Array<never>) => unknown;
  for (const method of ["all", "run", "get", "iterate"] as const) {
    const original = StatementSync.prototype[method] as Exec;
    (StatementSync.prototype as unknown as Record<string, Exec>)[method] = function (
      this: StatementSync,
      ...params
    ) {
      const start = performance.now();
      try {
        return original.apply(this, params);
      } finally {
        Metrics.counters.sqlStatements++;
        Metrics.counters.sqlMs += performance.now() - start;
      }
    };
  }
};

const ms = (ns: number) => Math.round(ns / 1e4) / 100;

/**
 * `Metrics.snapshot()` plus memory, cumulative CPU (µs), and the event-loop delay since
 * the previous snapshot (the histogram is reset).
 */
export const snapshot = () => {
  const memory = process.memoryUsage();
  const cpu = process.cpuUsage();
  const delay =
    eld === undefined
      ? undefined
      : {
          p50: ms(eld.percentile(50)),
          p99: ms(eld.percentile(99)),
          max: ms(eld.max),
          mean: ms(eld.mean),
        };
  eld?.reset();
  const { time, counters } = Metrics.snapshot();
  return {
    time,
    pid: process.pid,
    memory: {
      rss: memory.rss,
      heapUsed: memory.heapUsed,
      heapTotal: memory.heapTotal,
      external: memory.external,
      arrayBuffers: memory.arrayBuffers,
    },
    cpu: { user: cpu.user, system: cpu.system },
    eventLoopDelay: delay,
    counters,
  };
};
