import path from 'node:path';

export interface Config {
  dockhandUrl: string;
  dockhandToken: string | null;
  port: number;
  dataDir: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const rawUrl = env.DOCKHAND_URL?.trim();
  if (!rawUrl) {
    throw new Error('DOCKHAND_URL is required, e.g. http://dockhand:3000');
  }
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`DOCKHAND_URL is not a valid URL: ${rawUrl}`);
  }

  const port = Number(env.PORT ?? '3300');
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`PORT must be a port number, got: ${env.PORT}`);
  }

  return {
    dockhandUrl: url.toString().replace(/\/+$/, ''),
    dockhandToken: env.DOCKHAND_TOKEN?.trim() || null,
    port,
    dataDir: path.resolve(env.DATA_DIR ?? 'data'),
  };
}
