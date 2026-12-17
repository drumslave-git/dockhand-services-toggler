/**
 * In-process fake of the parts of the Dockhand API this app uses. Response
 * shapes follow Dockhand's source (src/routes/api/...): environments and
 * containers are top-level arrays, container actions answer {success:true},
 * and /api/container-events sends named SSE events `connected`, `heartbeat`
 * and `change` ({envId, containerId, action}).
 */
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface MockContainer {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
  labels: Record<string, string>;
}

export interface MockEnvironment {
  id: number;
  name: string;
  unreachable?: boolean;
  /** Dockhand lists these in `connected.pollEnvIds`: no live events for them. */
  noEvents?: boolean;
  containers: MockContainer[];
}

export interface MockOptions {
  token?: string | null;
  heartbeatMs?: number;
}

export function mockContainer(name: string, state: string, project?: string): MockContainer {
  return {
    id: randomBytes(32).toString('hex'),
    name,
    image: `example/${name}:latest`,
    state,
    status: state === 'running' ? 'Up 2 hours' : 'Exited (0) 1 hour ago',
    labels: project ? { 'com.docker.compose.project': project } : {},
  };
}

export class MockDockhand {
  readonly requests: string[] = [];
  private readonly server: http.Server;
  private readonly streams = new Set<http.ServerResponse>();
  private readonly timers = new Set<NodeJS.Timeout>();
  url = '';

  constructor(
    public environments: MockEnvironment[],
    private readonly options: MockOptions = {},
  ) {
    this.server = http.createServer((req, res) => this.handle(req, res));
  }

  async start(port = 0): Promise<string> {
    await new Promise<void>((resolve) => this.server.listen(port, '127.0.0.1', resolve));
    const { port: actual } = this.server.address() as AddressInfo;
    this.url = `http://127.0.0.1:${actual}`;
    return this.url;
  }

  async close(): Promise<void> {
    for (const timer of this.timers) clearInterval(timer);
    for (const res of this.streams) res.destroy();
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  /** Drops every open event stream, as a Dockhand restart would. */
  dropStreams(): void {
    for (const res of this.streams) res.destroy();
    this.streams.clear();
  }

  container(envId: number, name: string): MockContainer | undefined {
    return this.environments.find((e) => e.id === envId)?.containers.find((c) => c.name === name);
  }

  /** Changes a container's state the way Docker would and emits the change event. */
  setState(envId: number, name: string, state: string): void {
    const container = this.container(envId, name);
    if (!container) throw new Error(`No container ${name} in env ${envId}`);
    container.state = state;
    container.status = state === 'running' ? 'Up Less than a second' : 'Exited (0) Less than a second ago';
    this.emitChange(envId, container.id, state === 'running' ? 'start' : 'stop');
  }

  /** Replaces a container with a new id, like a compose redeploy. */
  recreate(envId: number, name: string): void {
    const container = this.container(envId, name);
    if (!container) throw new Error(`No container ${name} in env ${envId}`);
    container.id = randomBytes(32).toString('hex');
    this.emitChange(envId, container.id, 'create');
  }

  private emitChange(envId: number, containerId: string, action: string): void {
    const env = this.environments.find((e) => e.id === envId);
    if (env?.noEvents) return;
    this.send('change', { envId, containerId, action });
  }

  private send(event: string, data: unknown): void {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of this.streams) res.write(payload);
  }

  private handle(req: http.IncomingMessage, res: http.ServerResponse): void {
    const url = new URL(req.url ?? '/', 'http://mock');
    this.requests.push(`${req.method} ${url.pathname}${url.search}`);

    const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
      res.end(JSON.stringify(body));
    };

    if (this.options.token && req.headers.authorization !== `Bearer ${this.options.token}`) {
      json(401, { error: 'Unauthorized', message: 'Authentication required' });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/environments') {
      json(
        200,
        this.environments.map((e) => ({ id: e.id, name: e.name, connectionType: 'socket', labels: [] })),
      );
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/containers') {
      const envParam = url.searchParams.get('env');
      if (!envParam) {
        json(200, []);
        return;
      }
      const env = this.environments.find((e) => e.id === Number(envParam));
      if (!env) {
        json(404, { error: 'Environment not found' });
        return;
      }
      if (env.unreachable) {
        json(200, [], { 'X-Dockhand-Env-Error': 'unreachable' });
        return;
      }
      json(
        200,
        env.containers.map((c) => ({ ...c, ports: [], networks: {}, health: null, restartCount: 0 })),
      );
      return;
    }

    const action = url.pathname.match(/^\/api\/containers\/([^/]+)\/(start|stop)$/);
    if (req.method === 'POST' && action) {
      const [, id, verb] = action;
      const env = this.environments.find((e) => e.id === Number(url.searchParams.get('env')));
      if (!env) {
        json(500, { error: verb === 'start' ? 'Failed to start container' : 'Failed to stop container' });
        return;
      }
      const container = env.containers.find((c) => c.id === id);
      if (!container) {
        json(404, { error: 'Container not found' });
        return;
      }
      this.setState(env.id, container.name, verb === 'start' ? 'running' : 'exited');
      json(200, { success: true });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/container-events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      this.streams.add(res);
      const pollEnvIds = this.environments.filter((e) => e.noEvents).map((e) => e.id);
      res.write(`event: connected\ndata: ${JSON.stringify({ timestamp: new Date().toISOString(), pollEnvIds })}\n\n`);
      const heartbeat = setInterval(() => res.write('event: heartbeat\ndata: {}\n\n'), this.options.heartbeatMs ?? 5_000);
      this.timers.add(heartbeat);
      req.on('close', () => {
        clearInterval(heartbeat);
        this.timers.delete(heartbeat);
        this.streams.delete(res);
      });
      return;
    }

    json(404, { error: 'Not found' });
  }
}
