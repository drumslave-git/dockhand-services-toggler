import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type ErrorRequestHandler, type Request, type RequestHandler, type Response } from 'express';
import { ZodError } from 'zod';
import type { GroupAction, Snapshot } from '../shared/types.js';
import { throttle } from './coalesce.js';
import type { DockhandClient } from './dockhand.js';
import { runGroupAction } from './groups.js';
import type { LiveState } from './state.js';
import { GroupNameTakenError, groupInputSchema, type GroupStore } from './store.js';

const STREAM_HEARTBEAT_MS = 25_000;
const BROADCAST_THROTTLE_MS = 150;
const GROUP_ACTIONS: readonly GroupAction[] = ['start', 'stop'];

export interface AppDeps {
  client: DockhandClient;
  state: LiveState;
  store: GroupStore;
  /** Built web client to serve; skipped when it has no index.html (dev runs Vite instead). */
  webDir: string | null;
}

interface Reply {
  status: number;
  body?: unknown;
}

export interface App {
  app: express.Express;
  /** Ends every open /api/stream connection, e.g. before shutting down. */
  closeStreams: () => void;
}

export function createApp({ client, state, store, webDir }: AppDeps): App {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  const streams = new Set<Response>();

  const snapshot = (): Snapshot => ({
    environments: state.list(),
    groups: store.list(),
    live: state.live,
    dockhandError: state.dockhandError,
    updatedAt: new Date().toISOString(),
  });

  const broadcast = throttle(() => {
    const payload = `event: snapshot\ndata: ${JSON.stringify(snapshot())}\n\n`;
    for (const res of streams) res.write(payload);
  }, BROADCAST_THROTTLE_MS);
  state.onChange(broadcast);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/snapshot', (_req, res) => {
    res.json(snapshot());
  });

  app.get('/api/stream', (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`event: snapshot\ndata: ${JSON.stringify(snapshot())}\n\n`);
    streams.add(res);
    const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), STREAM_HEARTBEAT_MS);
    req.on('close', () => {
      clearInterval(heartbeat);
      streams.delete(res);
    });
  });

  app.get('/api/groups', (_req, res) => {
    res.json(store.list());
  });

  /**
   * Wraps a handler that changes state: the new snapshot is pushed to every
   * stream before the HTTP response goes out, so a client never shows the
   * result of its request next to the state from before it.
   */
  const mutation =
    (handler: (req: Request) => Promise<Reply>): RequestHandler =>
    async (req, res) => {
      const reply = await handler(req);
      broadcast.flush();
      if (reply.body === undefined) res.status(reply.status).end();
      else res.status(reply.status).json(reply.body);
    };

  const groupNotFound: Reply = { status: 404, body: { error: 'Group not found' } };

  app.post(
    '/api/groups',
    mutation(async (req) => ({ status: 201, body: await store.create(groupInputSchema.parse(req.body)) })),
  );

  app.put(
    '/api/groups/:id',
    mutation(async (req) => {
      const group = await store.update(String(req.params.id), groupInputSchema.parse(req.body));
      return group ? { status: 200, body: group } : groupNotFound;
    }),
  );

  app.delete(
    '/api/groups/:id',
    mutation(async (req) => ((await store.remove(String(req.params.id))) ? { status: 204 } : groupNotFound)),
  );

  app.post(
    '/api/groups/:id/:action',
    mutation(async (req) => {
      const action = GROUP_ACTIONS.find((a) => a === req.params.action);
      if (!action) return { status: 404, body: { error: `Unknown action: ${req.params.action}` } };
      const group = store.get(String(req.params.id));
      if (!group) return groupNotFound;
      return { status: 200, body: await runGroupAction(client, state, group, action) };
    }),
  );

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  const indexHtml = webDir && path.join(webDir, 'index.html');
  if (webDir && indexHtml && existsSync(indexHtml)) {
    app.use(express.static(webDir, { index: false }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      res.sendFile(indexHtml);
    });
  }

  const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof ZodError) {
      res.status(400).json({ error: error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ') });
      return;
    }
    if (error instanceof GroupNameTakenError) {
      res.status(409).json({ error: error.message });
      return;
    }
    if (error instanceof SyntaxError) {
      res.status(400).json({ error: 'Request body is not valid JSON' });
      return;
    }
    console.error(error);
    res.status(500).json({ error: 'Internal server error' });
  };
  app.use(errorHandler);

  return {
    app,
    closeStreams: () => {
      for (const res of streams) res.end();
      streams.clear();
    },
  };
}
