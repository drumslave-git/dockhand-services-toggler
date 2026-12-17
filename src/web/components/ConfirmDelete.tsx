import { useId, useState } from 'react';
import type { Group } from '../../shared/types';
import { api } from '../api';
import { Modal } from './Modal';

export function ConfirmDelete({ group, onClose }: { group: Group; onClose: () => void }) {
  const titleId = useId();
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  return (
    <Modal labelledBy={titleId} className="confirm" onClose={onClose}>
      {({ close }) => (
        <>
          <h1 id={titleId}>Delete “{group.name}”?</h1>
          <p>The group is removed from this app. Its containers are not touched.</p>
          {error && (
            <p className="notice" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button type="button" onClick={close} autoFocus>
              Cancel
            </button>
            <button
              type="button"
              className="danger solid"
              disabled={deleting}
              onClick={async () => {
                setDeleting(true);
                try {
                  await api.deleteGroup(group.id);
                  close();
                } catch (caught) {
                  setError((caught as Error).message);
                  setDeleting(false);
                }
              }}
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}
