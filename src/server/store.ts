import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { Group, GroupInput, GroupMember } from '../shared/types.js';

const memberSchema = z.object({
  envId: z.number().int(),
  name: z.string().trim().min(1).max(255),
});

export const groupInputSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(100),
  members: z.array(memberSchema).max(500),
});

const fileSchema = z.object({
  groups: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      members: z.array(memberSchema),
      createdAt: z.string(),
      updatedAt: z.string(),
    }),
  ),
});

export class GroupNameTakenError extends Error {
  constructor(name: string) {
    super(`A group named "${name}" already exists`);
    this.name = 'GroupNameTakenError';
  }
}

interface Mutation<T> {
  next: Group[] | null;
  result: T;
}

/**
 * Groups kept in one JSON file. Every mutation runs in a queue, reads the
 * latest list, and is written atomically (temp file + rename) before the
 * in-memory list changes.
 */
export class GroupStore {
  private groups: Group[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  private readonly filePath: string;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'groups.json');
  }

  /**
   * Checks the data directory is writable, then loads the file. A missing file
   * means no groups; a malformed one is an error and is never overwritten.
   */
  async load(): Promise<void> {
    await this.assertWritable();
    let text: string;
    try {
      text = await readFile(this.filePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.groups = [];
        return;
      }
      throw error;
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch (error) {
      throw new Error(`${this.filePath} is not valid JSON: ${(error as Error).message}`, { cause: error });
    }
    const parsed = fileSchema.safeParse(json);
    if (!parsed.success) {
      throw new Error(`${this.filePath} is not a valid groups file: ${parsed.error.message}`);
    }
    this.groups = parsed.data.groups;
  }

  list(): Group[] {
    return this.groups.map(cloneGroup);
  }

  get(id: string): Group | undefined {
    const group = this.groups.find((g) => g.id === id);
    return group && cloneGroup(group);
  }

  create(input: GroupInput): Promise<Group> {
    const clean = normalizeInput(input);
    return this.mutate((groups) => {
      assertNameFree(groups, clean.name, null);
      const now = new Date().toISOString();
      const group: Group = { id: randomUUID(), ...clean, createdAt: now, updatedAt: now };
      return { next: [...groups, group], result: cloneGroup(group) };
    });
  }

  /** Resolves to undefined when no group has this id. */
  update(id: string, input: GroupInput): Promise<Group | undefined> {
    const clean = normalizeInput(input);
    return this.mutate((groups) => {
      const existing = groups.find((g) => g.id === id);
      if (!existing) return { next: null, result: undefined };
      assertNameFree(groups, clean.name, id);
      const updated: Group = { ...existing, ...clean, updatedAt: new Date().toISOString() };
      return { next: groups.map((g) => (g.id === id ? updated : g)), result: cloneGroup(updated) };
    });
  }

  /** Resolves to false when no group has this id. */
  remove(id: string): Promise<boolean> {
    return this.mutate((groups) => {
      if (!groups.some((g) => g.id === id)) return { next: null, result: false };
      return { next: groups.filter((g) => g.id !== id), result: true };
    });
  }

  private mutate<T>(change: (groups: Group[]) => Mutation<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const { next, result } = change(this.groups);
      if (next) {
        await this.writeFile(next);
        this.groups = next;
      }
      return result;
    });
    // A failed mutation must not block the ones queued after it.
    this.queue = run.catch(() => undefined);
    return run;
  }

  /**
   * Saving writes a temp file next to groups.json and renames it, so the
   * directory itself must be writable. Probe exactly that at startup: a
   * permission problem then stops the app with an explanation instead of
   * failing the first save.
   */
  private async assertWritable(): Promise<void> {
    const dir = path.dirname(this.filePath);
    const probe = path.join(dir, `.write-test.${process.pid}.${randomUUID()}`);
    try {
      await mkdir(dir, { recursive: true });
      await writeFile(probe, '');
      await rm(probe);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? 'error';
      const user = typeof process.getuid === 'function' ? ` by uid ${process.getuid()} gid ${process.getgid?.()}` : '';
      throw new Error(
        `Data directory ${dir} is not writable${user} (${code}). ` +
          'In Docker, set PUID/PGID to the owner of the mounted folder, or make the folder writable for that user.',
        { cause: error },
      );
    }
  }

  private async writeFile(groups: Group[]): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(tmp, `${JSON.stringify({ groups }, null, 2)}\n`, 'utf8');
    await rename(tmp, this.filePath);
  }
}

function assertNameFree(groups: Group[], name: string, ownId: string | null): void {
  const key = name.toLocaleLowerCase();
  if (groups.some((g) => g.id !== ownId && g.name.toLocaleLowerCase() === key)) {
    throw new GroupNameTakenError(name);
  }
}

function normalizeInput(input: GroupInput): GroupInput {
  const parsed = groupInputSchema.parse(input);
  const seen = new Set<string>();
  const members: GroupMember[] = [];
  for (const member of parsed.members) {
    const key = `${member.envId}\u0000${member.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    members.push({ envId: member.envId, name: member.name });
  }
  return { name: parsed.name, members };
}

function cloneGroup(group: Group): Group {
  return { ...group, members: group.members.map((m) => ({ ...m })) };
}
