import { useState } from 'react';
import type { Group, Snapshot } from '../shared/types';
import { ConfirmDelete } from './components/ConfirmDelete';
import { ContainerList } from './components/ContainerList';
import { GroupCard } from './components/GroupCard';
import { GroupEditor } from './components/GroupEditor';
import { useSnapshot, type StreamStatus } from './useSnapshot';

type EditorState = { group: Group | null } | null;

export function App() {
  const { snapshot, status } = useSnapshot();
  const [editing, setEditing] = useState<EditorState>(null);
  const [deleting, setDeleting] = useState<Group | null>(null);

  return (
    <>
      <header className="topbar">
        <h1>Dockhand Services</h1>
        <Connection status={status} snapshot={snapshot} />
      </header>

      {snapshot?.dockhandError && (
        <p className="banner" role="alert">
          Dockhand: {snapshot.dockhandError}
        </p>
      )}

      {!snapshot ? (
        <p className="loading">Loading…</p>
      ) : (
        <main className="layout">
          <section className="panel" aria-labelledby="groups-title">
            <div className="panel-head">
              <h2 id="groups-title">Groups</h2>
              <button type="button" className="primary" onClick={() => setEditing({ group: null })}>
                New group
              </button>
            </div>
            {snapshot.groups.length === 0 ? (
              <p className="empty">No groups yet. Create one to start and stop containers together.</p>
            ) : (
              <div className="groups">
                {snapshot.groups.map((group) => (
                  <GroupCard
                    key={group.id}
                    group={group}
                    environments={snapshot.environments}
                    showEnvNames={snapshot.environments.length > 1}
                    onEdit={() => setEditing({ group })}
                    onDelete={() => setDeleting(group)}
                  />
                ))}
              </div>
            )}
          </section>

          <ContainerList environments={snapshot.environments} />
        </main>
      )}

      {editing && snapshot && (
        <GroupEditor group={editing.group} environments={snapshot.environments} onClose={() => setEditing(null)} />
      )}
      {deleting && <ConfirmDelete group={deleting} onClose={() => setDeleting(null)} />}
    </>
  );
}

function Connection({ status, snapshot }: { status: StreamStatus; snapshot: Snapshot | null }) {
  let tone: 'ok' | 'busy' | 'bad';
  let text: string;
  if (status !== 'open') {
    tone = 'busy';
    text = status === 'connecting' ? 'Connecting…' : 'Reconnecting to server…';
  } else if (snapshot?.dockhandError) {
    tone = 'bad';
    text = 'Dockhand unavailable';
  } else if (snapshot?.live) {
    tone = 'ok';
    text = 'Live';
  } else {
    tone = 'busy';
    text = 'Polling';
  }
  return (
    <span className="state connection" data-tone={tone} role="status">
      <span className="dot" aria-hidden="true" />
      {text}
    </span>
  );
}
