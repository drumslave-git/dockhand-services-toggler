/** Colored dot plus the state as text, so the state never depends on color alone. */
export function StateLabel({ state, text }: { state: string | null; text?: string }) {
  const tone = toneFor(state);
  return (
    <span className="state" data-tone={tone}>
      <span className="dot" aria-hidden="true" />
      {text ?? state ?? 'not found'}
    </span>
  );
}

export type Tone = 'ok' | 'busy' | 'off' | 'bad';

export function toneFor(state: string | null): Tone {
  switch (state) {
    case 'running':
      return 'ok';
    case 'paused':
    case 'restarting':
    case 'removing':
      return 'busy';
    case 'exited':
    case 'created':
      return 'off';
    default:
      return 'bad';
  }
}
