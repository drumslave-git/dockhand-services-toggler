import { useId, useState } from 'react';
import type { EnvironmentInfo } from '../../shared/types';
import { bucketByProject, matchesFilter } from '../model';
import { Name } from './Name';
import { StateLabel } from './StateLabel';

export function ContainerList({ environments }: { environments: EnvironmentInfo[] }) {
  const [filter, setFilter] = useState('');
  const filterId = useId();

  return (
    <section className="panel" aria-labelledby="containers-title">
      <div className="panel-head">
        <h2 id="containers-title">Containers</h2>
        <label className="filter" htmlFor={filterId}>
          <span className="visually-hidden">Filter containers</span>
          <input
            id={filterId}
            type="search"
            placeholder="Filter by name, image or project"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
      </div>

      {environments.length === 0 && <p className="empty">Dockhand reports no environments.</p>}

      {environments.map((env) => {
        const visible = env.containers.filter((c) => matchesFilter(c, filter));
        const running = env.containers.filter((c) => c.state === 'running').length;
        return (
          <section key={env.id} className="env" aria-labelledby={`env-${env.id}`}>
            <h3 id={`env-${env.id}`}>
              {env.name}
              <span className="muted">
                {running} of {env.containers.length} running
              </span>
            </h3>
            {env.error && <p className="notice">{env.error}</p>}
            {!env.error && visible.length === 0 && (
              <p className="empty">{filter ? 'No containers match the filter.' : 'No containers.'}</p>
            )}
            {bucketByProject(visible).map((bucket) => (
              <table key={bucket.project ?? ''} className="containers">
                <caption>{bucket.project ?? 'Standalone containers'}</caption>
                <thead>
                  <tr>
                    <th scope="col">Container</th>
                    <th scope="col">State</th>
                  </tr>
                </thead>
                <tbody>
                  {bucket.containers.map((c) => (
                    <tr key={c.id}>
                      <th scope="row">
                        <span className="name">
                          <Name value={c.name} />
                        </span>
                        <span className="muted sub" title={c.image}>
                          {c.image}
                        </span>
                      </th>
                      <td>
                        <StateLabel state={c.state} />
                        {c.status && <span className="muted sub">{c.status}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </section>
        );
      })}
    </section>
  );
}
