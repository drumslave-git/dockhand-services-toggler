import type { ContainerInfo, EnvironmentInfo, Group, GroupMember } from '../shared/types';

export interface ResolvedMember {
  member: GroupMember;
  envName: string | null;
  envError: string | null;
  container: ContainerInfo | null;
}

export type GroupStatus = 'empty' | 'running' | 'partial' | 'stopped';

export interface GroupSummary {
  total: number;
  running: number;
  status: GroupStatus;
}

export function memberKey(member: GroupMember): string {
  return `${member.envId}\u0000${member.name}`;
}

export function resolveMembers(group: Group, environments: EnvironmentInfo[]): ResolvedMember[] {
  const envById = new Map(environments.map((env) => [env.id, env]));
  return group.members.map((member) => {
    const env = envById.get(member.envId);
    return {
      member,
      envName: env?.name ?? null,
      envError: env?.error ?? null,
      container: env?.containers.find((c) => c.name === member.name) ?? null,
    };
  });
}

export function summarize(members: ResolvedMember[]): GroupSummary {
  const total = members.length;
  const running = members.filter((m) => m.container?.state === 'running').length;
  let status: GroupStatus;
  if (total === 0) status = 'empty';
  else if (running === total) status = 'running';
  else if (running === 0) status = 'stopped';
  else status = 'partial';
  return { total, running, status };
}

export interface ProjectBucket {
  project: string | null;
  containers: ContainerInfo[];
}

/** Compose projects first (alphabetically), standalone containers last. */
export function bucketByProject(containers: ContainerInfo[]): ProjectBucket[] {
  const buckets = new Map<string | null, ContainerInfo[]>();
  for (const container of containers) {
    const list = buckets.get(container.project) ?? [];
    list.push(container);
    buckets.set(container.project, list);
  }
  return [...buckets.entries()]
    .map(([project, list]) => ({ project, containers: list }))
    .sort((a, b) => {
      if (a.project === b.project) return 0;
      if (a.project === null) return 1;
      if (b.project === null) return -1;
      return a.project.localeCompare(b.project);
    });
}

export function matchesFilter(container: ContainerInfo, filter: string): boolean {
  const needle = filter.trim().toLocaleLowerCase();
  if (!needle) return true;
  return [container.name, container.image, container.project ?? ''].some((field) =>
    field.toLocaleLowerCase().includes(needle),
  );
}
