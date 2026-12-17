/**
 * Runs the mock Dockhand on its own for local UI work:
 *   npm run mock:dockhand
 *   DOCKHAND_URL=http://127.0.0.1:3999 npm run dev
 */
import { MockDockhand, mockContainer } from './mock-dockhand.js';

const port = Number(process.env.MOCK_PORT ?? '3999');

const mock = new MockDockhand([
  {
    id: 1,
    name: 'homelab',
    containers: [
      mockContainer('immich_server', 'running', 'immich'),
      mockContainer('immich_machine_learning', 'running', 'immich'),
      mockContainer('immich_postgres', 'running', 'immich'),
      mockContainer('immich_redis', 'running', 'immich'),
      mockContainer('jellyfin', 'exited', 'media'),
      mockContainer('sonarr', 'exited', 'media'),
      mockContainer('radarr', 'running', 'media'),
      mockContainer('portainer-agent', 'exited'),
    ],
  },
  {
    id: 2,
    name: 'nas',
    noEvents: true,
    containers: [mockContainer('syncthing', 'running'), mockContainer('minio', 'exited', 'backup')],
  },
]);

const url = await mock.start(port);
console.log(`Mock Dockhand listening at ${url}`);
