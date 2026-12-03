'use client';
// The Copy button of a shared block: copies the block's text and says so for 1.6 s.
import { useState } from 'react';

export function CopyButton({ text }: { text: string }) {
  const [label, setLabel] = useState('Copy');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setLabel('Copied');
    } catch {
      setLabel('Blocked');
    }
    setTimeout(() => {
      setLabel('Copy');
    }, 1600);
  };
  return (
    <button type="button" className="copy" aria-live="polite" onClick={() => void copy()}>
      {label}
    </button>
  );
}
