import { useEffect, useState } from 'react';
import type { Snapshot } from '../shared/types';

export type StreamStatus = 'connecting' | 'open' | 'reconnecting';

/** Subscribes to the server's snapshot stream. EventSource reconnects by itself. */
export function useSnapshot(): { snapshot: Snapshot | null; status: StreamStatus } {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [status, setStatus] = useState<StreamStatus>('connecting');

  useEffect(() => {
    const source = new EventSource('/api/stream');
    source.addEventListener('open', () => setStatus('open'));
    source.addEventListener('error', () => setStatus('reconnecting'));
    source.addEventListener('snapshot', (event) => {
      setSnapshot(JSON.parse((event as MessageEvent<string>).data) as Snapshot);
      setStatus('open');
    });
    return () => source.close();
  }, []);

  return { snapshot, status };
}
