import type { AnyTool } from './define-tool.js';

/**
 * Key under which every exported definition carries a pointer to its source tool. A symbol
 * key is skipped by `JSON.stringify`, so it never reaches a provider, but it survives object
 * spread, so a confirmation layer can still ask whether a provider tool is destructive.
 */
export const SOURCE_TOOL: unique symbol = Symbol.for('tool-once.source');

/** An exported definition, tagged with the tool it came from. */
export type Exported<T extends object> = T & { readonly [SOURCE_TOOL]: AnyTool };

export function tagExport<T extends object>(definition: T, tool: AnyTool): Exported<T> {
  return Object.assign(definition, { [SOURCE_TOOL]: tool });
}

/** The tool an exported definition came from, or `undefined` for anything else. */
export function sourceOf(value: unknown): AnyTool | undefined {
  if (typeof value !== 'object' || value === null || !(SOURCE_TOOL in value)) return undefined;
  return (value as { [SOURCE_TOOL]: AnyTool })[SOURCE_TOOL];
}

/** True when a tool, or any definition exported from one, is marked `destructive`. */
export function isDestructive(value: unknown): boolean {
  if (typeof value === 'object' && value !== null && 'destructive' in value) {
    if (typeof value.destructive === 'boolean' && 'run' in value) return value.destructive;
  }
  return sourceOf(value)?.destructive ?? false;
}
