// A titled JSON block with the shared markup: a folding tree (open two levels deep) and a Copy
// button. Rendered on the server, so the page reads without any script.
import type * as React from 'react';
import { CopyButton } from '@/components/copy-button.tsx';

function Label({ name }: { name: string | number | undefined }) {
  if (name === undefined) return null;
  return (
    <>
      <span className={typeof name === 'number' ? 'meta' : 't-key'}>{String(name)}</span>
      {': '}
    </>
  );
}

function Branch({
  value,
  name,
  depth,
}: {
  value: unknown;
  name?: string | number;
  depth: number;
}): React.ReactNode {
  if (value === null || typeof value !== 'object') {
    return (
      <div>
        <Label name={name} />
        <span className={typeof value === 'string' ? 't-text' : undefined}>
          {value === undefined ? 'null' : JSON.stringify(value)}
        </span>
      </div>
    );
  }
  const list = Array.isArray(value);
  const entries: [string | number, unknown][] = list
    ? value.map((item: unknown, index) => [index, item])
    : // Like JSON.stringify, an object key holding undefined or a function is left out.
      Object.entries(value).filter(([, item]) => item !== undefined && typeof item !== 'function');
  if (entries.length === 0) {
    return (
      <div>
        <Label name={name} />
        {list ? '[]' : '{}'}
      </div>
    );
  }
  const size = `${String(entries.length)} ${list ? 'item' : 'key'}${entries.length === 1 ? '' : 's'}`;
  return (
    <details open={depth < 2}>
      <summary>
        <Label name={name} />
        <span className="meta">{list ? `[ ${size} ]` : `{ ${size} }`}</span>
      </summary>
      <ul>
        {entries.map(([key, item]) => (
          <li key={key}>
            <Branch value={item} name={key} depth={depth + 1} />
          </li>
        ))}
      </ul>
    </details>
  );
}

export function JsonBlock({ title, value }: { title: string; value: unknown }) {
  return (
    <figure className="block">
      <figcaption>
        {title}
        <CopyButton text={JSON.stringify(value, null, 2)} />
      </figcaption>
      <div className="tree" tabIndex={0} role="group" aria-label="JSON">
        <Branch value={value} depth={0} />
      </div>
    </figure>
  );
}
