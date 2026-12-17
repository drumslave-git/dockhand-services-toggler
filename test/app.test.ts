import { mkdtemp, rm } from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GroupActionResult, Snapshot } from '../src/shared/types.js';
import { createApp } from '../src/server/app.js';
import { DockhandClient } from '../src/server/dockhand.js';
import { LiveState } from '../src/server/state.js';
import { GroupStore } from '../src/server/store.js';
import { MockDockhand, mockContainer, type MockOptions } from './mock-dockhand.js';
import { SseParser } from '../src/server/sse.js';

const TOKEN = 'dh_test_token';

interface Harness {
  mock: MockDockhand;
  state: LiveState;
  base: string;
  dir: string;
  close: () => Promise<void>;
}

let harness: Harness;

async function startHarness(clientToken: string | null = TOKEN, mockOptions: MockOptions = { token: TOKEN }) {
  const mock = new MockDockhand(
    [
      {
        id: 1,
        name: 'home',
        containers: [
          mockContainer('web', 'exited', 'shop'),
          mockContainer('db', 'running', 'shop'),
          mockContainer('cache', 'exited'),
        ],
      },
      { id: 2, name: 'nas', noEvents: true, containers: [mockContainer('worker', 'exited')] },
      { id: 3, name: 'offline', unreachable: true, containers: [] },
    ],
    { heartbeatMs: 200, ...mockOptions },
  );
  await mock.start();
  const dir = await mkdtemp(path.join(os.tmpdir(), 'toggler-app-'));
  const client = new DockhandClient(mock.url, clientToken);
  const store = new GroupStore(dir);
  await store.load();
  const state = new LiveState(client, {
    pollIntervalMs: 100,
    fullRefreshIntervalMs: 1_000,
    streamIdleTimeoutMs: 1_000,
    maxReconnectDelayMs: 200,
  });
  await state.start();
  const { app, closeStreams } = createApp({ client, state, store, webDir: null });
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    mock,
    state,
    base,
    dir,
    close: async () => {
      closeStreams();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await state.stop();
      await mock.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}

async function call<T>(method: string, url: string, body?: unknown): Promise<{ status: number; body: T }> {
  const res = await fetch(`${harness.base}${url}`, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : undefined) as T };
}

async function waitFor<T>(read: () => Promise<T> | T, check: (value: T) => boolean, timeoutMs = 3_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (check(value)) return value;
    if (Date.now() > deadline) throw new Error(`Timed out; last value: ${JSON.stringify(value)}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

const snapshot = async () => (await call<Snapshot>('GET', '/api/snapshot')).body;
const stateOf = (snap: Snapshot, envId: number, name: string) =>
  snap.environments.find((e) => e.id === envId)?.containers.find((c) => c.name === name)?.state;

afterEach(async () => {
  await harness?.close();
});

describe('with a reachable Dockhand', () => {
  beforeEach(async () => {
    harness = await startHarness();
  });

  it('lists environments, containers, compose projects and unreachable hosts', async () => {
    const snap = await waitFor(snapshot, (s) => s.live);
    expect(snap.dockhandError).toBeNull();
    expect(snap.environments.map((e) => e.name)).toEqual(['home', 'nas', 'offline']);
    const home = snap.environments[0]!;
    expect(home.containers.map((c) => [c.name, c.state, c.project])).toEqual([
      ['cache', 'exited', null],
      ['db', 'running', 'shop'],
      ['web', 'exited', 'shop'],
    ]);
    expect(snap.environments[2]!.error).toMatch(/unreachable/);
  });

  it('creates, updates and deletes groups with validation', async () => {
    const created = await call<{ id: string }>('POST', '/api/groups', {
      name: 'Shop',
      members: [{ envId: 1, name: 'web' }],
    });
    expect(created.status).toBe(201);

    expect((await call('POST', '/api/groups', { name: '  ', members: [] })).status).toBe(400);
    expect((await call('POST', '/api/groups', { name: 'shop', members: [] })).status).toBe(409);
    expect((await call('PUT', '/api/groups/nope', { name: 'X', members: [] })).status).toBe(404);

    const updated = await call<{ name: string }>('PUT', `/api/groups/${created.body.id}`, {
      name: 'Shop 2',
      members: [],
    });
    expect(updated.body.name).toBe('Shop 2');
    expect((await snapshot()).groups.map((g) => g.name)).toEqual(['Shop 2']);

    expect((await call('DELETE', `/api/groups/${created.body.id}`)).status).toBe(204);
    expect((await call('DELETE', `/api/groups/${created.body.id}`)).status).toBe(404);
  });

  it('starts and stops a group across environments by container name', async () => {
    const { body: group } = await call<{ id: string }>('POST', '/api/groups', {
      name: 'All',
      members: [
        { envId: 1, name: 'web' },
        { envId: 1, name: 'db' },
        { envId: 2, name: 'worker' },
        { envId: 1, name: 'ghost' },
        { envId: 3, name: 'far' },
      ],
    });

    const start = await call<GroupActionResult>('POST', `/api/groups/${group.id}/start`);
    expect(start.status).toBe(200);
    expect(start.body.results.map((r) => [r.name, r.outcome])).toEqual([
      ['web', 'done'],
      ['db', 'skipped'],
      ['worker', 'done'],
      ['ghost', 'missing'],
      ['far', 'failed'],
    ]);
    expect(harness.mock.container(1, 'web')?.state).toBe('running');
    expect(harness.mock.container(2, 'worker')?.state).toBe('running');

    let snap = await snapshot();
    expect(stateOf(snap, 1, 'web')).toBe('running');
    expect(stateOf(snap, 2, 'worker')).toBe('running');

    // A redeploy gives `web` a new id; the group still finds it by name.
    harness.mock.recreate(1, 'web');
    const stop = await call<GroupActionResult>('POST', `/api/groups/${group.id}/stop`);
    expect(stop.body.results.filter((r) => r.outcome === 'done').map((r) => r.name)).toEqual([
      'web',
      'db',
      'worker',
    ]);
    snap = await snapshot();
    expect(['web', 'db'].map((name) => stateOf(snap, 1, name))).toEqual(['exited', 'exited']);

    expect((await call('POST', `/api/groups/${group.id}/restart`)).status).toBe(404);
    expect((await call('POST', '/api/groups/nope/start')).status).toBe(404);
  });

  it('pushes changes made outside the app to /api/stream: live events and polled environments', async () => {
    await waitFor(snapshot, (s) => s.live);
    const controller = new AbortController();
    const snapshots: Snapshot[] = [];
    const res = await fetch(`${harness.base}/api/stream`, { signal: controller.signal });
    const parser = new SseParser((e) => {
      if (e.event === 'snapshot') snapshots.push(JSON.parse(e.data) as Snapshot);
    });
    const reading = (async () => {
      const decoder = new TextDecoder();
      try {
        for await (const chunk of res.body!) parser.push(decoder.decode(chunk, { stream: true }));
      } catch {
        // Aborted at the end of the test.
      }
    })();

    await waitFor(() => snapshots.length, (n) => n >= 1);
    harness.mock.setState(1, 'cache', 'running'); // env 1 sends events
    harness.mock.setState(2, 'worker', 'running'); // env 2 is polled (pollEnvIds)
    await waitFor(
      () => snapshots.at(-1)!,
      (s) => stateOf(s, 1, 'cache') === 'running' && stateOf(s, 2, 'worker') === 'running',
    );

    controller.abort();
    await reading;
  });

  it('reconnects to the event stream after Dockhand drops it', async () => {
    await waitFor(snapshot, (s) => s.live);
    harness.mock.dropStreams();
    await waitFor(() => harness.state.live, (live) => !live);
    await waitFor(snapshot, (s) => s.live);
    harness.mock.setState(1, 'cache', 'running');
    await waitFor(snapshot, (s) => stateOf(s, 1, 'cache') === 'running');
  });
});

describe('with a wrong token', () => {
  beforeEach(async () => {
    harness = await startHarness('dh_wrong');
  });

  it('reports the Dockhand error instead of an empty list', async () => {
    const snap = await snapshot();
    expect(snap.dockhandError).toMatch(/401.*DOCKHAND_TOKEN/);
    expect(snap.live).toBe(false);
  });
});
