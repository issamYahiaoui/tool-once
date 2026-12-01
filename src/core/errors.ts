/** Stable machine-readable codes carried by every error this library throws. */
export type ToolErrorCode = 'invalid_definition' | 'invalid_arguments' | 'execution_failed';

/** One validation problem, independent of the schema library and of any provider format. */
export interface ToolIssue {
  /** Location of the problem inside the arguments object; empty for the root. */
  readonly path: readonly (string | number)[];
  /** Short machine-readable category, e.g. `invalid_type` or `too_small`. */
  readonly code: string;
  /** Human-readable explanation. */
  readonly message: string;
}

/** Base class: `instanceof ToolOnceError` catches everything thrown by this library. */
export abstract class ToolOnceError extends Error {
  abstract readonly code: ToolErrorCode;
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

function formatIssues(issues: readonly ToolIssue[]): string {
  return issues
    .map((issue) => (issue.path.length > 0 ? `${issue.path.join('.')}: ` : '') + issue.message)
    .join('; ');
}

function describe(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
