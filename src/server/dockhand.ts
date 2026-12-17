import { z } from 'zod';
import type { ContainerInfo, GroupAction } from '../shared/types.js';
import { SseParser, type SseEvent } from './sse.js';

const REQUEST_TIMEOUT_MS = 15_000;
const COMPOSE_PROJECT_LABEL = 'com.docker.compose.project';

const environmentSchema = z.looseObject({
  id: z.number().int(),
  name: z.string(),
});

const containerSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  image: z.string().nullish(),
  state: z.string(),
  status: z.string().nullish(),
  labels: z.record(z.string(), z.string()).nullish(),
});

export interface DockhandEnvironment {
  id: number;
  name: string;
}

export interface ContainerList {
  containers: ContainerInfo[];
  /** Dockhand answers 200 with an empty list and this header when the host is down. */
  unreachable: boolean;
}

/** Payload of Dockhand's `change` event on /api/container-events. */
export interface ContainerChange {
  envId: number | null;
  containerId: string | null;
  action: string | null;
}

export interface EventHandlers {
  onConnected: (pollEnvIds: number[]) => void;
  onChange: (change: ContainerChange) => void;
  onActivity: () => void;
}

export class DockhandError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = 'DockhandError';
  }
}

export class DockhandClient {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string | null,
  ) {}

  async listEnvironments(): Promise<DockhandEnvironment[]> {
    const { body } = await this.request('GET', '/api/environments');
    const parsed = z.array(environmentSchema).safeParse(body);
    if (!parsed.success) {
      throw new DockhandError(`Unexpected /api/environments response: ${parsed.error.message}`, null);
    }
    return parsed.data.map((env) => ({ id: env.id, name: env.name }));
  }

  async listContainers(envId: number): Promise<ContainerList> {
    const { body, headers } = await this.request('GET', `/api/containers?env=${envId}&all=true`);
    const parsed = z.array(containerSchema).safeParse(body);
    if (!parsed.success) {
      throw new DockhandError(`Unexpected /api/containers response: ${parsed.error.message}`, null);
    }
    return {
      unreachable: headers.get('x-dockhand-env-error') !== null,
      containers: parsed.data.map((c) => ({
        id: c.id,
        name: c.name,
        image: c.image ?? '',
        state: c.state,
        status: c.status ?? '',
        project: c.labels?.[COMPOSE_PROJECT_LABEL] ?? null,
      })),
    };
  }

  async containerAction(envId: number, containerId: string, action: GroupAction): Promise<void> {
    await this.request('POST', `/api/containers/${encodeURIComponent(containerId)}/${action}?env=${envId}`);
  }

  /**
   * Reads /api/container-events until the stream ends, `signal` aborts, or the
   * connection fails. Resolves when the stream ends; rejects on errors.
   */
  async streamContainerEvents(handlers: EventHandlers, signal: AbortSignal): Promise<void> {
    const response = await fetch(this.url('/api/container-events'), {
      headers: { ...this.authHeaders(), Accept: 'text/event-stream' },
      signal,
    });
    if (!response.ok || !response.body) {
      throw new DockhandError(await describeFailure(response), response.status);
    }
    const parser = new SseParser((event) => dispatchEvent(event, handlers));
    const decoder = new TextDecoder();
    for await (const chunk of response.body) {
      handlers.onActivity();
      parser.push(decoder.decode(chunk, { stream: true }));
    }
  }

  private async request(method: 'GET' | 'POST', path: string): Promise<{ body: unknown; headers: Headers }> {
    let response: Response;
    try {
      response = await fetch(this.url(path), {
        method,
        headers: {
          ...this.authHeaders(),
          Accept: 'application/json',
          ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        },
        body: method === 'POST' ? '{}' : undefined,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      throw new DockhandError(`Cannot reach Dockhand at ${this.baseUrl}: ${errorMessage(error)}`, null);
    }
    if (!response.ok) {
      throw new DockhandError(await describeFailure(response), response.status);
    }
    const text = await response.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        throw new DockhandError(`Dockhand returned non-JSON for ${method} ${path}`, response.status);
      }
    }
    return { body, headers: response.headers };
  }

  private url(path: string): string {
    return `${this.baseUrl}${path}`;
  }

  private authHeaders(): Record<string, string> {
    return this.token ? { Authorization: `Bearer ${this.token}` } : {};
  }
}

function dispatchEvent(event: SseEvent, handlers: EventHandlers): void {
  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(event.data);
    if (parsed && typeof parsed === 'object') data = parsed as Record<string, unknown>;
  } catch {
    // Non-JSON payloads carry nothing we use; the event name still counts.
  }
  if (event.event === 'connected') {
    const ids = Array.isArray(data.pollEnvIds) ? data.pollEnvIds : [];
    handlers.onConnected(ids.filter((id): id is number => Number.isInteger(id)));
  } else if (event.event === 'change') {
    handlers.onChange({
      envId: Number.isInteger(data.envId) ? (data.envId as number) : null,
      containerId: typeof data.containerId === 'string' ? data.containerId : null,
      action: typeof data.action === 'string' ? data.action : null,
    });
  }
}

async function describeFailure(response: Response): Promise<string> {
  let detail = '';
  try {
    const text = await response.text();
    try {
      const body = JSON.parse(text) as { error?: unknown; message?: unknown };
      detail = [body.error, body.message].filter((part) => typeof part === 'string').join(': ');
    } catch {
      detail = text.slice(0, 200);
    }
  } catch {
    // Body unreadable; the status line is all we have.
  }
  const hint = response.status === 401 ? ' (check DOCKHAND_TOKEN)' : '';
  return `Dockhand answered ${response.status} ${response.statusText}${detail ? `: ${detail}` : ''}${hint}`;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    const cause = error.cause instanceof Error ? ` (${error.cause.message})` : '';
    return `${error.message}${cause}`;
  }
  return String(error);
}
