/** Types shared by the server and the web client. */

export interface ContainerInfo {
  id: string;
  name: string;
  image: string;
  /** Docker state: running, exited, paused, restarting, created, dead, removing. */
  state: string;
  /** Human status text from Docker, e.g. "Up 2 hours (healthy)". */
  status: string;
  /** Compose project from the com.docker.compose.project label, if any. */
  project: string | null;
}

export interface EnvironmentInfo {
  id: number;
  name: string;
  /** Set when Dockhand could not list this environment's containers. */
  error: string | null;
  containers: ContainerInfo[];
}

/** A group member is a container name inside one Dockhand environment. */
export interface GroupMember {
  envId: number;
  name: string;
}

export interface Group {
  id: string;
  name: string;
  members: GroupMember[];
  createdAt: string;
  updatedAt: string;
}

export interface GroupInput {
  name: string;
  members: GroupMember[];
}

export interface Snapshot {
  environments: EnvironmentInfo[];
  groups: Group[];
  /** True while the server is subscribed to Dockhand's live container events. */
  live: boolean;
  /** Set when Dockhand itself could not be reached or rejected the request. */
  dockhandError: string | null;
  updatedAt: string;
}

export type GroupAction = 'start' | 'stop';

export type MemberOutcome = 'done' | 'skipped' | 'missing' | 'failed';

export interface MemberResult extends GroupMember {
  outcome: MemberOutcome;
  message: string | null;
}

export interface GroupActionResult {
  groupId: string;
  action: GroupAction;
  results: MemberResult[];
}

/** States in which a container counts as up: stop acts on these, start skips them. */
export const ACTIVE_STATES: readonly string[] = ['running', 'paused', 'restarting'];

export function isActiveState(state: string): boolean {
  return ACTIVE_STATES.includes(state);
}
