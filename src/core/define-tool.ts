import type * as z from 'zod';
import {
  ToolDefinitionError,
  ToolExecutionError,
  ToolInputError,
  ToolOnceError,
  ToolOutputError,
} from './errors.js';
import {
  toIssues,
  toJsonObjectSchema,
  toOutputJsonSchema,
  type InputSchema,
  type JsonObjectSchema,
  type OutputSchema,
} from './schema.js';

/**
 * Tool names must be valid for every target at once: Anthropic and MCP allow up to
 * 128 characters, OpenAI up to 64; MCP also allows dots, the others do not.
 */
export const TOOL_NAME_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;

/** Per-call information an SDK may hand to the tool. Every field is optional. */
export interface ToolCallContext {
  /** Provider-assigned id of this call, when the SDK supplies one. */
  readonly toolCallId?: string;
  /** Aborts long-running work when the caller cancels. */
  readonly signal?: AbortSignal;
}

/** What you pass to `defineTool`. */
export interface ToolConfig<Input extends InputSchema, Output> {
  /** Unique name, `^[a-zA-Z0-9_-]{1,64}$`. */
  readonly name: string;
  /** What the tool does and when to use it; this is what the model reads. */
  readonly description: string;
  /** Zod 4 object schema for the arguments. */
  readonly input: Input;
  /** The implementation. Receives arguments already validated and parsed. */
  readonly execute: (args: z.output<Input>, context: ToolCallContext) => Output | Promise<Output>;
  /**
   * Optional Zod 4 schema for the result. Every run checks the result against it, so a client
   * can trust it; a mismatch raises `ToolOutputError` (`invalid_output`). Exported as MCP
   * `outputSchema`, AI SDK `outputSchema` and OpenAI Responses `output_schema`.
   */
  readonly output?: OutputSchema<Awaited<Output>>;
  /**
   * Marks a tool whose effects cannot be undone (deletes, payments, emails).
   * Carried into every export so a confirmation layer can act on it.
   * @default false
   */
  readonly destructive?: boolean;
}

/** A defined tool: the single source every exporter and dispatcher reads from. */
export interface Tool<Input extends InputSchema = InputSchema, Output = unknown> {
  readonly name: string;
  readonly description: string;
  readonly input: Input;
  readonly destructive: boolean;
  /** JSON Schema of the arguments, computed once at definition time. */
  readonly inputJsonSchema: JsonObjectSchema;
  /** The result schema, when one was given. */
  readonly output: OutputSchema<Awaited<Output>> | undefined;
  /** JSON Schema of the result (output side), or `undefined` without an output schema. */
  readonly outputJsonSchema: Readonly<Record<string, unknown>> | undefined;
  /** The raw implementation, without validation. Prefer `run`. */
  readonly execute: (args: z.output<Input>, context: ToolCallContext) => Output | Promise<Output>;
  /**
   * Validates untrusted arguments, then executes.
   * @throws ToolInputError when the arguments do not match `input`.
   * @throws ToolExecutionError when `execute` throws.
   * @throws ToolOutputError when the result does not match `output`.
   */
  readonly run: (args: unknown, context?: ToolCallContext) => Promise<Awaited<Output>>;
  /**
   * Executes arguments an SDK has already parsed with `input` (LangChain, MCP servers),
   * with the same error mapping and result check as `run`.
   * @throws ToolExecutionError when `execute` throws.
   * @throws ToolOutputError when the result does not match `output`.
   */
  readonly runParsed: (
    args: z.output<Input>,
    context?: ToolCallContext,
  ) => Promise<Awaited<Output>>;
}

/** Any tool, whatever its input and output types. */
// `any` is required here: `Tool` is contravariant in `Input` through `execute`,
// so no concrete type argument accepts every tool.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyTool = Tool<any, any>;

/** Arguments a tool's `execute` receives (after parsing, defaults applied). */
export type ToolArgs<T extends AnyTool> = z.output<T['input']>;
/** Arguments a caller (or model) sends (before parsing). */
export type ToolCallArgs<T extends AnyTool> = z.input<T['input']>;
/** What `run` resolves to. */
export type ToolResult<T extends AnyTool> = Awaited<ReturnType<T['execute']>>;

/**
 * `ToolConfig` with an output schema: `execute` returns what the schema accepts, and `run`
 * resolves to what it produces (unknown keys stripped, defaults and transforms applied).
 */
export type ToolConfigWithOutput<Input extends InputSchema, Out extends OutputSchema> = Omit<
  ToolConfig<Input, z.output<Out>>,
  'execute' | 'output'
> & {
  readonly output: Out;
  readonly execute: (
    args: z.output<Input>,
    context: ToolCallContext,
  ) => z.input<Out> | Promise<z.input<Out>>;
};

/** Define a tool once; export it to any SDK later. */
export function defineTool<Input extends InputSchema, Out extends OutputSchema>(
  config: ToolConfigWithOutput<Input, Out>,
): Tool<Input, z.output<Out>>;
export function defineTool<Input extends InputSchema, Output>(
  config: ToolConfig<Input, Output> & { readonly output?: undefined },
): Tool<Input, Output>;
export function defineTool<Input extends InputSchema, Output>(
  config: ToolConfig<Input, Output>,
): Tool<Input, Output> {
  assertValidName(config.name);
  assertValidDescription(config.name, config.description);
  const inputJsonSchema = toJsonObjectSchema(config.name, config.input);
  const { name, input, execute, output } = config;
  const outputJsonSchema =
    output === undefined ? undefined : toOutputJsonSchema(config.name, output);

  const runParsed = async (
    args: z.output<Input>,
    context: ToolCallContext = {},
  ): Promise<Awaited<Output>> => {
    let result: Awaited<Output>;
    try {
      result = await execute(args, context);
    } catch (error) {
      throw error instanceof ToolOnceError ? error : new ToolExecutionError(name, error);
    }
    return output === undefined ? result : checkOutput(name, output, result);
  };

  const run = async (args: unknown, context: ToolCallContext = {}): Promise<Awaited<Output>> => {
    const parsed = await input.safeParseAsync(args);
    if (!parsed.success) {
      throw new ToolInputError(name, toIssues(parsed.error));
    }
    return runParsed(parsed.data, context);
  };

  return Object.freeze({
    name,
    description: config.description,
    input,
    destructive: config.destructive ?? false,
    inputJsonSchema: deepFreeze(inputJsonSchema),
    output,
    outputJsonSchema: outputJsonSchema === undefined ? undefined : deepFreeze(outputJsonSchema),
    execute,
    run,
    runParsed,
  });
}

async function checkOutput<Output>(
  name: string,
  output: OutputSchema<Output>,
  result: unknown,
): Promise<Output> {
  const parsed = await output.safeParseAsync(result);
  if (!parsed.success) throw new ToolOutputError(name, toIssues(parsed.error));
  return parsed.data;
}

function assertValidName(name: unknown): asserts name is string {
  if (typeof name !== 'string' || !TOOL_NAME_PATTERN.test(name)) {
    throw new ToolDefinitionError(
      String(name),
      `name must match ${TOOL_NAME_PATTERN.source} so every provider accepts it`,
    );
  }
}

function assertValidDescription(name: string, description: unknown): void {
  if (typeof description !== 'string' || description.trim() === '') {
    throw new ToolDefinitionError(name, 'description must be a non-empty string');
  }
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}
