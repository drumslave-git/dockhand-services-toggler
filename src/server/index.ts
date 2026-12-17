import path from 'node:path';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { DockhandClient } from './dockhand.js';
import { LiveState } from './state.js';
import { GroupStore } from './store.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const client = new DockhandClient(config.dockhandUrl, config.dockhandToken);
  const store = new GroupStore(config.dataDir);
  await store.load();

  const state = new LiveState(client);
  await state.start();
  if (state.dockhandError) console.warn(`Dockhand: ${state.dockhandError}`);

  const { app, closeStreams } = createApp({ client, state, store, webDir: path.resolve('dist/web') });
  const server = app.listen(config.port, () => {
    console.log(`Listening on port ${config.port}, Dockhand at ${config.dockhandUrl}, data in ${config.dataDir}`);
  });

  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`${signal} received, shutting down`);
    closeStreams();
    server.close();
    void state.stop().then(() => process.exit(0));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
