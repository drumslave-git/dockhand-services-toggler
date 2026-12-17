import { useEffect, useState, type ReactNode, type SyntheticEvent } from 'react';

export interface ModalControls {
  /** Closes the dialog without asking. */
  close: () => void;
  /** Closes the dialog the way Esc does: onCancel runs first and may keep it open. */
  requestClose: () => void;
}

interface ModalProps {
  labelledBy: string;
  describedBy?: string;
  className?: string;
  /** Called after the dialog has closed, however it was closed. */
  onClose: () => void;
  /** Called on Esc or requestClose(); call event.preventDefault() to keep the dialog open. */
  onCancel?: (event: SyntheticEvent<HTMLDialogElement>) => void;
  children: (controls: ModalControls) => ReactNode;
}

/** Native modal <dialog>, opened with showModal() as soon as it mounts. */
export function Modal({ labelledBy, describedBy, className, onClose, onCancel, children }: ModalProps) {
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);

  useEffect(() => {
    if (dialog && !dialog.open) dialog.showModal();
  }, [dialog]);

  const controls: ModalControls = {
    close: () => dialog?.close(),
    requestClose: () => {
      if (!dialog) return;
      if (typeof dialog.requestClose === 'function') {
        dialog.requestClose();
      } else if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) {
        // Browsers without requestClose(): fire the same cancel event by hand.
        dialog.close();
      }
    },
  };

  return (
    <dialog
      ref={setDialog}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      className={className}
      onClose={onClose}
      onCancel={onCancel}
    >
      {children(controls)}
    </dialog>
  );
}
