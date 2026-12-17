import { setTimeout as sleep } from 'node:timers/promises';
import type { EnvironmentInfo } from '../shared/types.js';
import { coalesce } from './coalesce.js';
import { errorMessage, type DockhandClient } from './dockhand.js';

export interface LiveStateOptions {
  /** Poll interval for environments without live events (or all of them while the stream is down). */
  pollIntervalMs: number;
  /** Interval of the full refresh that also picks up added or removed environments. */
  fullRefreshIntervalMs: number;
  /** The event stream is restarted when nothing (not even a heartbeat) arrives for this long. */
  streamIdleTimeoutMs: number;
  maxReconnectDelayMs: number;
}

export const DEFAULT_LIVE_STATE_OPTIONS: LiveStateOptions = {
  pollIntervalMs: 5_000,
  fullRefreshIntervalMs: 60_000,
  streamIdleTimeoutMs: 20_000,
  maxReconnectDelayMs: 30_000,
};

const UNREACHABLE_MESSAGE = 'Docker host is unreachable';

/**
 * Cache of Dockhand environments and their containers, kept current by
 * Dockhand's /api/container-events stream, with polling where the stream
 * gives no events and while it is down.
 */
export class LiveState {
  private environments = new Map<number, EnvironmentInfo>();
  private envRefreshers = new Map<number, () => Promise<void>>();
  private pollEnvIds = new Set<number>();
  private listeners = new Set<() => void>();
  private timers: NodeJS.Timeout[] = [];
  private stopController = new AbortController();
  private streamController: AbortController | null = null;
  private eventLoop: Promise<void> | null = null;

  live = false;
  dockhandError: string | null = null;

  readonly refreshAll = coalesce(() => this.doRefreshAll());

  constructor(
    private readonly client: DockhandClient,
    private readonly options: LiveStateOptions = DEFAULT_LIVE_STATE_OPTIONS,
  ) {}

  /** Loads the first snapshot, then keeps it current until stop(). */
  async start(): Promise<void> {
    await this.refreshAll();
    this.eventLoop = this.runEventStream();
    this.timers.push(
      setInterval(() => void this.pollStaleEnvironments(), this.options.pollIntervalMs),
      setInterval(() => void this.refreshAll(), this.options.fullRefreshIntervalMs),
    );
  }

  async stop(): Promise<void> {
    this.stopController.abort();
    this.streamController?.abort();
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
    await this.eventLoop;
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  list(): EnvironmentInfo[] {
    return [...this.environments.values()].map(cloneEnvironment);
  }

  environment(id: number): EnvironmentInfo | undefined {
    const env = this.environments.get(id);
    return env && cloneEnvironment(env);
  }

  /** Re-reads one environment's containers. Unknown environment ids are ignored. */
  refreshEnvironment(id: number): Promise<void> {
    let refresher = this.envRefreshers.get(id);
    if (!refresher) {
      refresher = coalesce(() => this.doRefreshEnvironment(id));
      this.envRefreshers.set(id, refresher);
    }
    return refresher();
  }

  private async doRefreshAll(): Promise<void> {
    let envs;
    try {
      envs = await this.client.listEnvironments();
      this.dockhandError = null;
    } catch (error) {
      this.dockhandError = errorMessage(error);
      this.notify();
      return;
    }
    const next = new Map<number, EnvironmentInfo>();
    for (const env of envs) {
      const previous = this.environments.get(env.id);
      next.set(env.id, {
        id: env.id,
        name: env.name,
        error: previous?.error ?? null,
        containers: previous?.containers ?? [],
      });
    }
    this.environments = next;
    for (const id of this.envRefreshers.keys()) {
      if (!next.has(id)) this.envRefreshers.delete(id);
    }
    this.notify();
    await Promise.all(envs.map((env) => this.refreshEnvironment(env.id)));
  }

  private async doRefreshEnvironment(id: number): Promise<void> {
    if (!this.environments.has(id)) return;
    let containers: EnvironmentInfo['containers'] = [];
    let error: string | null = null;
    try {
      const result = await this.client.listContainers(id);
      containers = result.containers.sort((a, b) => a.name.localeCompare(b.name));
      if (result.unreachable) error = UNREACHABLE_MESSAGE;
    } catch (caught) {
      // Stale states would show containers as running when nobody knows; show none.
      error = errorMessage(caught);
    }
    const env = this.environments.get(id);
    if (!env) return;
    this.environments.set(id, { ...env, containers, error });
    this.notify();
  }

  private pollStaleEnvironments(): void {
    const ids = this.live ? [...this.pollEnvIds] : [...this.environments.keys()];
    for (const id of ids) void this.refreshEnvironment(id);
  }

  private async runEventStream(): Promise<void> {
    const stopSignal = this.stopController.signal;
    let delay = 1_000;
    while (!stopSignal.aborted) {
      const controller = new AbortController();
      this.streamController = controller;
      let lastActivity = Date.now();
      const watchdog = setInterval(() => {
        if (Date.now() - lastActivity > this.options.streamIdleTimeoutMs) controller.abort();
      }, 1_000);
      try {
        await this.client.streamContainerEvents(
          {
            onActivity: () => {
              lastActivity = Date.now();
            },
            onConnected: (pollEnvIds) => {
              delay = 1_000;
              this.pollEnvIds = new Set(pollEnvIds);
              this.setLive(true);
              // Changes made while disconnected produced no events: catch up.
              void this.refreshAll();
            },
            onChange: (change) => {
              if (change.envId === null) void this.refreshAll();
              else void this.refreshEnvironment(change.envId);
            },
          },
          controller.signal,
        );
      } catch (error) {
        if (!stopSignal.aborted && !controller.signal.aborted) {
          console.warn(`Dockhand event stream failed: ${errorMessage(error)}`);
        }
      } finally {
        clearInterval(watchdog);
      }
      this.setLive(false);
      if (stopSignal.aborted) break;
      try {
        await sleep(delay, undefined, { signal: stopSignal });
      } catch {
        break;
      }
      delay = Math.min(delay * 2, this.options.maxReconnectDelayMs);
    }
  }

  private setLive(live: boolean): void {
    if (this.live === live) return;
    this.live = live;
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

function cloneEnvironment(env: EnvironmentInfo): EnvironmentInfo {
  return { ...env, containers: env.containers.map((c) => ({ ...c })) };
}
