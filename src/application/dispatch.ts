import type { AnyTool, ToolCallContext } from '../core/define-tool.js';
import {
  ToolDeniedError,
  ToolExecutionError,
  ToolInputError,
  ToolOnceError,
} from '../core/errors.js';
import { toIssues, type InputSchema } from '../core/schema.js';
import { otelTracer } from '../adapters/otel.js';
import { toToolbox, type Toolbox, type ToolSource } from './toolbox.js';
import type { CallTracer } from './tracing.js';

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
  /**
   * Rewrites decoded arguments before they are validated, for a format whose export changed the
   * schema the model sees (OpenAI strict mode sends `null` for a field it leaves out).
   */
  readonly normalizeArgs?: (args: unknown, tool: AnyTool) => unknown;
}

export interface DispatchOptions {
  /** Abort signal handed to the tool's `execute`. */
  readonly signal?: AbortSignal;
  /**
   * `reply` (default): failures become an error reply in the provider's format, so the model
   * can correct itself. `throw`: failures are thrown as the typed error instead.
   */
  readonly onError?: 'reply' | 'throw';
  /**
   * Runs after the arguments are validated and before the tool executes, for a confirmation
   * step. Returning `false` (or a promise of `false`) denies the call: the tool does not run and
   * the reply carries a `denied` error. Unknown tools and invalid arguments fail before the hook
   * is called. Errors thrown by the hook are not caught; `dispatch` rejects with them.
   */
  readonly beforeRun?: (call: InspectedCall) => boolean | undefined | Promise<boolean | undefined>;
  /**
   * Records each call. Defaults to an OpenTelemetry tracer that starts one `execute_tool {tool}`
   * span per call when `@opentelemetry/api` is installed and a tracer provider is registered.
   */
  readonly tracer?: CallTracer;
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
  const toolbox = toToolbox(tools);
  const tool = toolbox.has(parsed.name) ? toolbox.get(parsed.name) : undefined;
  const tracer = options.tracer ?? otelTracer;
  const outcome = await tracer.trace(
    { id: parsed.id, name: parsed.name, tool, format: format.name },
    () => execute(toolbox, parsed, format.normalizeArgs, options),
  );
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
  return inspectParsed(toToolbox(tools), format.parse(call), format.normalizeArgs);
}

function inspectParsed(
  toolbox: Toolbox,
  call: ParsedCall,
  normalize: ArgsNormalizer | undefined,
): InspectedCall {
  const tool = toolbox.has(call.name) ? toolbox.get(call.name) : undefined;
  const decoded = decodeArgs(call, tool, normalize);
  return {
    id: call.id,
    name: call.name,
    tool,
    destructive: tool?.destructive ?? false,
    args: decoded.ok ? decoded.value : call.args,
  };
}

async function execute(
  toolbox: Toolbox,
  call: ParsedCall,
  normalize: ArgsNormalizer | undefined,
  options: DispatchOptions,
): Promise<CallOutcome> {
  const fail = (error: unknown): CallOutcome => ({
    ok: false,
    error: error instanceof ToolOnceError ? error : new ToolExecutionError(call.name, error),
  });
  let args: unknown;
  try {
    args = await validate(toolbox, call, normalize);
  } catch (error) {
    return fail(error);
  }
  if (
    options.beforeRun &&
    (await options.beforeRun(inspectParsed(toolbox, call, normalize))) === false
  ) {
    return fail(new ToolDeniedError(call.name));
  }
  const context: ToolCallContext = {
    ...(call.id === undefined ? {} : { toolCallId: call.id }),
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  };
  try {
    return { ok: true, value: await toolbox.get(call.name).runParsed(args, context) };
  } catch (error) {
    return fail(error);
  }
}

/**
 * Finds the tool and parses the arguments with its schema.
 * @throws ToolNotFoundError or ToolInputError.
 */
async function validate(
  toolbox: Toolbox,
  call: ParsedCall,
  normalize: ArgsNormalizer | undefined,
): Promise<unknown> {
  const tool = toolbox.get(call.name);
  const decoded = decodeArgs(call, tool, normalize);
  if (!decoded.ok) {
    throw new ToolInputError(call.name, [
      { path: [], code: 'invalid_json', message: decoded.message },
    ]);
  }
  // `AnyTool` types `input` as `any` (see its definition); every tool's input is an InputSchema.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
  const schema: InputSchema = tool.input;
  const parsed = await schema.safeParseAsync(decoded.value);
  if (!parsed.success) throw new ToolInputError(call.name, toIssues(parsed.error));
  return parsed.data;
}

type Decoded = { ok: true; value: unknown } | { ok: false; message: string };
type ArgsNormalizer = NonNullable<ToolCallFormat<unknown, unknown>['normalizeArgs']>;

function decodeArgs(
  call: ParsedCall,
  tool: AnyTool | undefined,
  normalize: ArgsNormalizer | undefined,
): Decoded {
  const decoded = decodeRaw(call);
  if (!decoded.ok || tool === undefined || normalize === undefined) return decoded;
  return { ok: true, value: normalize(decoded.value, tool) };
}

function decodeRaw(call: ParsedCall): Decoded {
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
