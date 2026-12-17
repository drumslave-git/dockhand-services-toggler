import type { Group, GroupAction, GroupActionResult, GroupInput } from '../shared/types';

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    let message = `${response.status} ${response.statusText}`;
    try {
      const data = (await response.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // Keep the status line.
    }
    throw new Error(message);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export const api = {
  createGroup: (input: GroupInput) => request<Group>('POST', '/api/groups', input),
  updateGroup: (id: string, input: GroupInput) =>
    request<Group>('PUT', `/api/groups/${encodeURIComponent(id)}`, input),
  deleteGroup: (id: string) => request<void>('DELETE', `/api/groups/${encodeURIComponent(id)}`),
  runAction: (id: string, action: GroupAction) =>
    request<GroupActionResult>('POST', `/api/groups/${encodeURIComponent(id)}/${action}`),
};
