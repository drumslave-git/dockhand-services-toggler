import { Fragment } from 'react';

/**
 * Container name with line-break opportunities after the separators Docker
 * names use (_ - . /), so narrow layouts wrap at word parts, not mid-word.
 */
export function Name({ value }: { value: string }) {
  const parts = value.split(/(?<=[_\-./])/);
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {part}
          {i < parts.length - 1 && <wbr />}
        </Fragment>
      ))}
    </>
  );
}
