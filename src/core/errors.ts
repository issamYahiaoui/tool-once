/** Stable machine-readable codes carried by every error this library throws. */
export type ToolErrorCode =
  | 'invalid_definition'
  | 'invalid_arguments'
  | 'execution_failed'
  | 'invalid_output'
  | 'unknown_tool'
  | 'denied';

/** One validation problem, independent of the schema library and of any provider format. */
export interface ToolIssue {
  /** Location of the problem inside the arguments (or result); empty for the root. */
  readonly path: readonly (string | number)[];
  /** Short machine-readable category, e.g. `invalid_type` or `too_small`. */
  readonly code: string;
  /** Human-readable explanation. */
  readonly message: string;
}

/** Base class: `instanceof ToolOnceError` catches everything thrown by this library. */
export abstract class ToolOnceError extends Error {
  abstract readonly code: ToolErrorCode;
  /** The tool the error is about (the requested name for `unknown_tool`). */
  abstract readonly toolName: string;
}

/** The tool definition itself is unusable (bad name, non-object input schema, ...). */
export class ToolDefinitionError extends ToolOnceError {
  readonly code = 'invalid_definition';
  override readonly name = 'ToolDefinitionError';

  constructor(
    readonly toolName: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(`Invalid tool definition "${toolName}": ${message}`, options);
  }
}

/** The arguments passed to a tool did not match its input schema. */
export class ToolInputError extends ToolOnceError {
  readonly code = 'invalid_arguments';
  override readonly name = 'ToolInputError';

  constructor(
    readonly toolName: string,
    readonly issues: readonly ToolIssue[],
  ) {
    super(`Invalid arguments for tool "${toolName}": ${formatIssues(issues)}`);
  }
}

/** The tool's `execute` function threw. The original error is kept as `cause`. */
export class ToolExecutionError extends ToolOnceError {
  readonly code = 'execution_failed';
  override readonly name = 'ToolExecutionError';

  constructor(
    readonly toolName: string,
    cause: unknown,
  ) {
    super(`Tool "${toolName}" failed: ${describe(cause)}`, { cause });
  }
}

/** The tool ran, but its result did not match its output schema. */
export class ToolOutputError extends ToolOnceError {
  readonly code = 'invalid_output';
  override readonly name = 'ToolOutputError';

  constructor(
    readonly toolName: string,
    readonly issues: readonly ToolIssue[],
  ) {
    super(`Invalid result from tool "${toolName}": ${formatIssues(issues)}`);
  }
}

/** A call named a tool that is not in the toolbox. */
export class ToolNotFoundError extends ToolOnceError {
  readonly code = 'unknown_tool';
  override readonly name = 'ToolNotFoundError';

  constructor(
    readonly toolName: string,
    readonly available: readonly string[],
  ) {
    super(`Unknown tool "${toolName}". Available: ${available.join(', ') || '(none)'}`);
  }
}

/** A `beforeRun` hook refused the call, so the tool did not run. */
export class ToolDeniedError extends ToolOnceError {
  readonly code = 'denied';
  override readonly name = 'ToolDeniedError';

  constructor(readonly toolName: string) {
    super(`Tool "${toolName}" was not run: the call was denied before execution.`);
  }
}

/**
 * The provider-neutral error body every format sends back to the model, so an invalid call
 * reads the same whether it came through Anthropic, OpenAI, the AI SDK, LangChain or MCP.
 */
export interface ToolErrorPayload {
  readonly error: {
    readonly code: ToolErrorCode;
    readonly tool: string;
    readonly message: string;
    readonly issues?: readonly ToolIssue[];
  };
}

/** Builds the payload for any error this library throws. */
export function toErrorPayload(error: ToolOnceError): ToolErrorPayload {
  return {
    error: {
      code: error.code,
      tool: error.toolName,
      message: error.message,
      ...(error instanceof ToolInputError || error instanceof ToolOutputError
        ? { issues: error.issues }
        : {}),
    },
  };
}

function formatIssues(issues: readonly ToolIssue[]): string {
  return issues
    .map((issue) => (issue.path.length > 0 ? `${issue.path.join('.')}: ` : '') + issue.message)
    .join('; ');
}

function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
