import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GroupNameTakenError, GroupStore } from '../src/server/store.js';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'toggler-store-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('GroupStore', () => {
  it('starts empty without a file and persists CRUD to groups.json', async () => {
    const store = new GroupStore(dir);
    await store.load();
    expect(store.list()).toEqual([]);

    const group = await store.create({ name: ' Media ', members: [{ envId: 1, name: 'plex' }] });
    expect(group.name).toBe('Media');

    await store.update(group.id, { name: 'Media', members: [{ envId: 1, name: 'jellyfin' }] });
    const reloaded = new GroupStore(dir);
    await reloaded.load();
    expect(reloaded.list()).toMatchObject([{ id: group.id, members: [{ envId: 1, name: 'jellyfin' }] }]);

    expect(await reloaded.remove(group.id)).toBe(true);
    expect(await reloaded.remove(group.id)).toBe(false);
    expect(JSON.parse(await readFile(path.join(dir, 'groups.json'), 'utf8'))).toEqual({ groups: [] });
  });

  it('drops duplicate members and rejects duplicate group names', async () => {
    const store = new GroupStore(dir);
    await store.load();
    const group = await store.create({
      name: 'A',
      members: [
        { envId: 1, name: 'x' },
        { envId: 1, name: 'x' },
        { envId: 2, name: 'x' },
      ],
    });
    expect(group.members).toHaveLength(2);
    await expect(store.create({ name: 'a', members: [] })).rejects.toBeInstanceOf(GroupNameTakenError);
  });

  it('keeps every write when mutations overlap', async () => {
    const store = new GroupStore(dir);
    await store.load();
    await Promise.all(Array.from({ length: 10 }, (_, i) => store.create({ name: `g${i}`, members: [] })));
    const reloaded = new GroupStore(dir);
    await reloaded.load();
    expect(reloaded.list()).toHaveLength(10);
  });

  it('fails on load, not on the first save, when the data directory cannot be written', async () => {
    const blocker = path.join(dir, 'not-a-directory');
    await writeFile(blocker, '');
    await expect(new GroupStore(path.join(blocker, 'data')).load()).rejects.toThrow(
      /Data directory .* is not writable .*PUID\/PGID/,
    );
  });

  it('leaves no probe file behind after the startup check', async () => {
    await new GroupStore(dir).load();
    expect(await readdir(dir)).toEqual([]);
  });

  it('refuses to load a malformed file instead of overwriting it', async () => {
    await writeFile(path.join(dir, 'groups.json'), '{"groups": [{"id": 1}]}');
    await expect(new GroupStore(dir).load()).rejects.toThrow(/not a valid groups file/);
  });
});
