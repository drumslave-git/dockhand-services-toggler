/**
 * Wraps an async task so overlapping calls share work: while a run is in
 * progress, every new call waits for one follow-up run that starts after the
 * current one ends. Each caller's promise settles after a run that began after
 * the call, so callers always see fresh results.
 */
export function coalesce(task: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | null = null;
  let queued: Promise<void> | null = null;

  const call = (): Promise<void> => {
    if (!running) {
      running = task().finally(() => {
        running = null;
      });
      return running;
    }
    if (!queued) {
      queued = running
        .catch(() => undefined)
        .then(() => {
          queued = null;
          return call();
        });
    }
    return queued;
  };

  return call;
}

export interface Throttled {
  (): void;
  /** Runs `fn` now and cancels the pending call. */
  flush: () => void;
}

/** Calls `fn` at most once per `waitMs`, always ending with a call after the last trigger. */
export function throttle(fn: () => void, waitMs: number): Throttled {
  let timer: NodeJS.Timeout | null = null;
  let lastRun = 0;
  const run = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    lastRun = Date.now();
    fn();
  };
  const throttled = () => {
    if (timer) return;
    timer = setTimeout(run, Math.max(0, lastRun + waitMs - Date.now()));
  };
  throttled.flush = run;
  return throttled;
}
