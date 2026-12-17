import { describe, expect, it } from 'vitest';
import { coalesce, throttle } from '../src/server/coalesce.js';

describe('throttle', () => {
  it('flush runs at once and cancels the pending call', async () => {
    let calls = 0;
    const throttled = throttle(() => (calls += 1), 20);
    throttled();
    throttled.flush();
    expect(calls).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(calls).toBe(1);
  });
});

describe('coalesce', () => {
  it('runs once more after overlapping calls, not once per call', async () => {
    let runs = 0;
    let release: () => void = () => undefined;
    const task = coalesce(async () => {
      runs += 1;
      if (runs === 1) await new Promise<void>((resolve) => (release = resolve));
    });

    const first = task();
    const second = task();
    const third = task();
    expect(second).toBe(third);
    release();
    await Promise.all([first, second, third]);
    expect(runs).toBe(2);
  });

  it('still runs the follow-up when the current run fails', async () => {
    let runs = 0;
    const task = coalesce(async () => {
      runs += 1;
      if (runs === 1) throw new Error('boom');
    });
    const first = task();
    const second = task();
    await expect(first).rejects.toThrow('boom');
    await second;
    expect(runs).toBe(2);
  });
});
