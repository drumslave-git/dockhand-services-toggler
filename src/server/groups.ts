import {
  isActiveState,
  type Group,
  type GroupAction,
  type GroupActionResult,
  type GroupMember,
  type MemberResult,
} from '../shared/types.js';
import { errorMessage, type DockhandClient } from './dockhand.js';
import type { LiveState } from './state.js';

/**
 * Starts or stops every member of a group at once. Container ids are looked up
 * by name right before acting, so groups keep working after containers are
 * recreated. Members already in the wanted state are skipped.
 */
export async function runGroupAction(
  client: DockhandClient,
  state: LiveState,
  group: Group,
  action: GroupAction,
): Promise<GroupActionResult> {
  const envIds = [...new Set(group.members.map((m) => m.envId))];
  await Promise.all(envIds.map((id) => state.refreshEnvironment(id)));

  const results = await Promise.all(group.members.map((member) => actOnMember(client, state, member, action)));

  await Promise.all(envIds.map((id) => state.refreshEnvironment(id)));
  return { groupId: group.id, action, results };
}

async function actOnMember(
  client: DockhandClient,
  state: LiveState,
  member: GroupMember,
  action: GroupAction,
): Promise<MemberResult> {
  const result = (outcome: MemberResult['outcome'], message: string | null): MemberResult => ({
    envId: member.envId,
    name: member.name,
    outcome,
    message,
  });

  const env = state.environment(member.envId);
  if (!env) return result('missing', 'Environment not found in Dockhand');
  if (env.error) return result('failed', env.error);

  const container = env.containers.find((c) => c.name === member.name);
  if (!container) return result('missing', 'Container not found');

  const active = isActiveState(container.state);
  if (action === 'start' ? active : !active) return result('skipped', `Already ${container.state}`);

  try {
    await client.containerAction(env.id, container.id, action);
    return result('done', null);
  } catch (error) {
    return result('failed', errorMessage(error));
  }
}
