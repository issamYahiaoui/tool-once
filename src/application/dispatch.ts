import type { AnyTool, ToolCallContext } from '../core/define-tool.js';
import { ToolExecutionError, ToolInputError, ToolOnceError } from '../core/errors.js';
import { toToolbox, type ToolSource } from './toolbox.js';

/** A tool call after a format has read it: who is called, with what, and the call id. */
export interface ParsedCall {
  readonly id: string | undefined;
  readonly name: string;
  /** Arguments as sent: a JSON string for OpenAI, already-decoded JSON elsewhere. */
  readonly args: unknown;
  readonly argsEncoding: 'json-string' | 'value';
}

/** What running a call produced: the tool's value, or a typed error. */
export type CallOutcome =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: ToolOnceError };

/**
 * Port implemented once per provider format (strategy): how to read a tool call in that
 * format and how to write the reply the provider expects back.
 */
export interface ToolCallFormat<Call, Reply> {
  readonly name: string;
  readonly parse: (call: Call) => ParsedCall;
  readonly reply: (call: ParsedCall, outcome: CallOutcome) => Reply;
}

export interface DispatchOptions {
  /** Abort signal handed to the tool's `execute`. */
  readonly signal?: AbortSignal;
  /**
   * `reply` (default): failures become an error reply in the provider's format, so the model
   * can correct itself. `throw`: failures are thrown as the typed error instead.
   */
  readonly onError?: 'reply' | 'throw';
}

/** A call as the confirmation layer sees it, before anything runs. */
export interface InspectedCall {
  readonly id: string | undefined;
  readonly name: string;
  /** The tool, or `undefined` when the name is unknown. */
  readonly tool: AnyTool | undefined;
  readonly destructive: boolean;
  readonly args: unknown;
}

/**
 * Reverse dispatch: reads a call in a provider's format, validates its arguments, runs the
 * tool, and returns the reply in that same format.
 */
export async function dispatch<Call, Reply>(
  tools: ToolSource,
  format: ToolCallFormat<Call, Reply>,
  call: Call,
  options: DispatchOptions = {},
): Promise<Reply> {
  const parsed = format.parse(call);
  const outcome = await execute(tools, parsed, options);
  if (!outcome.ok && options.onError === 'throw') throw outcome.error;
  return format.reply(parsed, outcome);
}

/** Dispatches several calls in parallel, keeping their order. */
export function dispatchAll<Call, Reply>(
  tools: ToolSource,
  format: ToolCallFormat<Call, Reply>,
  calls: readonly Call[],
  options: DispatchOptions = {},
): Promise<Reply[]> {
  const toolbox = toToolbox(tools);
  return Promise.all(calls.map((call) => dispatch(toolbox, format, call, options)));
}

/** Reads a call without running it, so a caller can ask for confirmation first. */
export function inspect<Call>(
  tools: ToolSource,
  format: ToolCallFormat<Call, unknown>,
  call: Call,
): InspectedCall {
  const toolbox = toToolbox(tools);
  const parsed = format.parse(call);
  const tool = toolbox.has(parsed.name) ? toolbox.get(parsed.name) : undefined;
  const decoded = decodeArgs(parsed);
  return {
    id: parsed.id,
    name: parsed.name,
    tool,
    destructive: tool?.destructive ?? false,
    args: decoded.ok ? decoded.value : parsed.args,
  };
}

async function execute(
  tools: ToolSource,
  call: ParsedCall,
  options: DispatchOptions,
): Promise<CallOutcome> {
  try {
    const tool = toToolbox(tools).get(call.name);
    const decoded = decodeArgs(call);
    if (!decoded.ok) {
      throw new ToolInputError(call.name, [
        { path: [], code: 'invalid_json', message: decoded.message },
      ]);
    }
    const context: ToolCallContext = {
      ...(call.id === undefined ? {} : { toolCallId: call.id }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    };
    return { ok: true, value: await tool.run(decoded.value, context) };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof ToolOnceError ? error : new ToolExecutionError(call.name, error),
    };
  }
}

type Decoded = { ok: true; value: unknown } | { ok: false; message: string };

function decodeArgs(call: ParsedCall): Decoded {
  if (call.argsEncoding === 'value') return { ok: true, value: call.args };
  if (typeof call.args !== 'string') {
    return { ok: false, message: 'arguments must be a JSON string' };
  }
  // An empty string is how some models send "no arguments".
  if (call.args.trim() === '') return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(call.args) as unknown };
  } catch (error) {
    return { ok: false, message: `arguments are not valid JSON: ${(error as Error).message}` };
  }
}
