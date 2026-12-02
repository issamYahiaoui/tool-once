import type { AnyTool } from '../core/define-tool.js';
import type { ToolOnceError } from '../core/errors.js';

/** What a tracer knows about a call before it runs. Never the arguments or the result. */
export interface TracedCall {
  readonly id: string | undefined;
  readonly name: string;
  /** The tool, or `undefined` when the name is unknown. */
  readonly tool: AnyTool | undefined;
  /** The provider format the call arrived in, e.g. `anthropic` or `mcp`. */
  readonly format: string;
}

/** How a traced call ended. */
export type TracedOutcome =
  { readonly ok: true } | { readonly ok: false; readonly error: ToolOnceError };

/**
 * Port: wraps one call so it can be recorded, e.g. as an OpenTelemetry `execute_tool` span.
 * `trace` must call `fn` exactly once and resolve with what it resolves to.
 */
export interface CallTracer {
  readonly trace: <T extends TracedOutcome>(call: TracedCall, fn: () => Promise<T>) => Promise<T>;
}

/** A tracer that records nothing. */
export const noopTracer: CallTracer = { trace: (_call, fn) => fn() };
