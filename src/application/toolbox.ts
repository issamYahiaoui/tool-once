import type { AnyTool } from '../core/define-tool.js';
import { ToolDefinitionError, ToolNotFoundError } from '../core/errors.js';

/** A fixed set of tools, looked up by name. The registry every dispatcher reads from. */
export interface Toolbox {
  readonly tools: readonly AnyTool[];
  readonly names: readonly string[];
  /** @throws ToolNotFoundError when no tool has this name. */
  readonly get: (name: string) => AnyTool;
  readonly has: (name: string) => boolean;
}

/** Anything a dispatcher accepts: a toolbox, an array of tools, or a single tool. */
export type ToolSource = Toolbox | readonly AnyTool[] | AnyTool;

/**
 * Groups tools by name.
 * @throws ToolDefinitionError when two tools share a name.
 */
export function createToolbox(tools: readonly AnyTool[]): Toolbox {
  const byName = new Map<string, AnyTool>();
  for (const tool of tools) {
    if (byName.has(tool.name)) {
      throw new ToolDefinitionError(tool.name, 'two tools share this name');
    }
    byName.set(tool.name, tool);
  }
  const names = [...byName.keys()];
  return Object.freeze({
    tools: Object.freeze([...tools]),
    names: Object.freeze(names),
    has: (name: string) => byName.has(name),
    get: (name: string) => {
      const tool = byName.get(name);
      if (!tool) throw new ToolNotFoundError(name, names);
      return tool;
    },
  });
}

export function toToolbox(source: ToolSource): Toolbox {
  if (isToolbox(source)) return source;
  return createToolbox(Array.isArray(source) ? source : [source as AnyTool]);
}

function isToolbox(source: ToolSource): source is Toolbox {
  return 'get' in source && 'names' in source;
}
