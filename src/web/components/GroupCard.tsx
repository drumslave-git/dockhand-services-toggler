import { useState } from 'react';
import type { EnvironmentInfo, Group, GroupAction, GroupActionResult, MemberOutcome } from '../../shared/types';
import { api } from '../api';
import { memberKey, resolveMembers, summarize } from '../model';
import { Name } from './Name';
import { StateLabel } from './StateLabel';

interface GroupCardProps {
  group: Group;
  environments: EnvironmentInfo[];
  showEnvNames: boolean;
  onEdit: () => void;
  onDelete: () => void;
}

const BUSY_LABEL: Record<GroupAction, string> = { start: 'Starting…', stop: 'Stopping…' };
const OUTCOME_LABEL: Record<MemberOutcome, string> = {
  done: 'done',
  skipped: 'skipped',
  missing: 'not found',
  failed: 'failed',
};

export function GroupCard({ group, environments, showEnvNames, onEdit, onDelete }: GroupCardProps) {
  const [busy, setBusy] = useState<GroupAction | null>(null);
  const [report, setReport] = useState<GroupActionResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const members = resolveMembers(group, environments);
  const summary = summarize(members);
  const titleId = `group-${group.id}`;

  const run = async (action: GroupAction) => {
    setBusy(action);
    setError(null);
    setReport(null);
    try {
      setReport(await api.runAction(group.id, action));
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const problems = report?.results.filter((r) => r.outcome === 'failed' || r.outcome === 'missing') ?? [];
  const counts = report?.results.reduce<Partial<Record<MemberOutcome, number>>>((acc, r) => {
    acc[r.outcome] = (acc[r.outcome] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <article className="group" aria-labelledby={titleId} data-status={summary.status}>
      <header className="group-head">
        <h3 id={titleId}>{group.name}</h3>
        <span className="badge" data-status={summary.status}>
          {summary.total === 0 ? 'No containers' : `${summary.running} of ${summary.total} running`}
        </span>
      </header>

      {members.length > 0 && (
        <ul className="members">
          {members.map(({ member, container, envName, envError }) => (
            <li key={memberKey(member)}>
              <span className="member-name">
                <Name value={member.name} />
                {showEnvNames && <span className="muted"> · {envName ?? `environment ${member.envId}`}</span>}
              </span>
              <StateLabel
                state={container?.state ?? null}
                text={container ? undefined : envError ? 'host unreachable' : 'not found'}
              />
            </li>
          ))}
        </ul>
      )}

      <div className="actions">
        <button
          type="button"
          className="primary"
          disabled={busy !== null || summary.total === 0}
          onClick={() => void run('start')}
        >
          {busy === 'start' ? BUSY_LABEL.start : 'Start'}
        </button>
        <button type="button" disabled={busy !== null || summary.total === 0} onClick={() => void run('stop')}>
          {busy === 'stop' ? BUSY_LABEL.stop : 'Stop'}
        </button>
        <span className="spacer" />
        <button type="button" className="quiet" onClick={onEdit} disabled={busy !== null}>
          Edit
        </button>
        <button type="button" className="quiet danger" onClick={onDelete} disabled={busy !== null}>
          Delete
        </button>
      </div>

      <div className="report" role="status">
        {error && <p className="notice">{error}</p>}
        {report && counts && (
          <p className="muted">
            {report.action === 'start' ? 'Start' : 'Stop'}:{' '}
            {(Object.keys(OUTCOME_LABEL) as MemberOutcome[])
              .filter((outcome) => counts[outcome])
              .map((outcome) => `${counts[outcome]} ${OUTCOME_LABEL[outcome]}`)
              .join(', ')}
          </p>
        )}
        {problems.length > 0 && (
          <ul className="problems">
            {problems.map((p) => (
              <li key={memberKey(p)}>
                <strong>
                  <Name value={p.name} />
                </strong>
                : {p.message}
              </li>
            ))}
          </ul>
        )}
      </div>
    </article>
  );
}
