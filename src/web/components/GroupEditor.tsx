import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { EnvironmentInfo, Group, GroupMember } from '../../shared/types';
import { api } from '../api';
import { bucketByProject, matchesFilter, memberKey } from '../model';
import { Modal } from './Modal';
import { Name } from './Name';
import { StateLabel } from './StateLabel';

interface GroupEditorProps {
  /** null creates a new group. */
  group: Group | null;
  environments: EnvironmentInfo[];
  onClose: () => void;
}

export function GroupEditor({ group, environments, onClose }: GroupEditorProps) {
  const ids = useId();
  const titleId = `${ids}-title`;
  const discardNoteId = `${ids}-discard`;

  const initialName = group?.name ?? '';
  const initialKeys = (group?.members ?? []).map(memberKey).sort().join('\n');

  const [name, setName] = useState(initialName);
  const [selected, setSelected] = useState(
    () => new Map<string, GroupMember>((group?.members ?? []).map((m) => [memberKey(m), m])),
  );
  const [filter, setFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const discardRef = useRef<HTMLButtonElement>(null);

  const dirty = name !== initialName || [...selected.keys()].sort().join('\n') !== initialKeys;

  useEffect(() => {
    if (confirmDiscard) discardRef.current?.focus();
  }, [confirmDiscard]);

  const known = new Set(environments.flatMap((env) => env.containers.map((c) => memberKey({ envId: env.id, name: c.name }))));
  const notFound = [...selected.values()].filter((m) => !known.has(memberKey(m)));
  const envNames = new Map(environments.map((env) => [env.id, env.name]));

  const toggle = (member: GroupMember, checked: boolean) => {
    setSelected((current) => {
      const next = new Map(current);
      if (checked) next.set(memberKey(member), member);
      else next.delete(memberKey(member));
      return next;
    });
    setConfirmDiscard(false);
  };

  return (
    <Modal
      labelledBy={titleId}
      className="editor"
      onClose={onClose}
      onCancel={(event) => {
        if (dirty && !confirmDiscard && !saving) {
          event.preventDefault();
          setConfirmDiscard(true);
        }
      }}
    >
      {({ close, requestClose }) => {
        const submit = async (event: FormEvent) => {
          event.preventDefault();
          setSaving(true);
          setError(null);
          const input = { name, members: [...selected.values()] };
          try {
            if (group) await api.updateGroup(group.id, input);
            else await api.createGroup(input);
            close();
          } catch (caught) {
            setError((caught as Error).message);
          } finally {
            setSaving(false);
          }
        };

        return (
          <form onSubmit={(e) => void submit(e)}>
            <h1 id={titleId}>{group ? 'Edit group' : 'New group'}</h1>

            <label className="field">
              <span>Name</span>
              <input
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setConfirmDiscard(false);
                }}
                required
                maxLength={100}
                autoFocus
              />
            </label>

            <div className="picker-head">
              <span>
                Containers <span className="muted">({selected.size} selected)</span>
              </span>
              <label>
                <span className="visually-hidden">Filter containers</span>
                <input
                  type="search"
                  placeholder="Filter"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
              </label>
            </div>

            <div className="picker">
              {notFound.length > 0 && (
                <fieldset>
                  <legend>Not found in Dockhand</legend>
                  {notFound.map((member) => (
                    <label key={memberKey(member)} className="pick">
                      <input type="checkbox" checked onChange={(e) => toggle(member, e.target.checked)} />
                      <span className="pick-name">
                        <Name value={member.name} />
                        <span className="muted"> · {envNames.get(member.envId) ?? `environment ${member.envId}`}</span>
                      </span>
                      <StateLabel state={null} />
                    </label>
                  ))}
                </fieldset>
              )}

              {environments.map((env) => {
                const visible = env.containers.filter((c) => matchesFilter(c, filter));
                return (
                  <fieldset key={env.id}>
                    <legend>{env.name}</legend>
                    {env.error && <p className="notice">{env.error}</p>}
                    {!env.error && visible.length === 0 && <p className="empty">No matching containers.</p>}
                    {bucketByProject(visible).map((bucket) => (
                      <div key={bucket.project ?? ''} className="pick-bucket">
                        <p className="pick-project">{bucket.project ?? 'Standalone'}</p>
                        {bucket.containers.map((c) => {
                          const member = { envId: env.id, name: c.name };
                          return (
                            <label key={c.id} className="pick">
                              <input
                                type="checkbox"
                                checked={selected.has(memberKey(member))}
                                onChange={(e) => toggle(member, e.target.checked)}
                              />
                              <span className="pick-name">
                                <Name value={c.name} />
                              </span>
                              <StateLabel state={c.state} />
                            </label>
                          );
                        })}
                      </div>
                    ))}
                  </fieldset>
                );
              })}
            </div>

            {error && (
              <p className="notice" role="alert">
                {error}
              </p>
            )}

            <p id={discardNoteId} className="discard-note" data-visible={confirmDiscard}>
              You have unsaved changes. Discard them?
            </p>
            <div className="dialog-actions">
              <button
                ref={discardRef}
                type="button"
                className="danger discard"
                data-visible={confirmDiscard}
                aria-describedby={discardNoteId}
                onClick={close}
              >
                Discard
              </button>
              <button type="button" onClick={requestClose}>
                Cancel
              </button>
              <button type="submit" className="primary" disabled={saving}>
                {saving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        );
      }}
    </Modal>
  );
}
