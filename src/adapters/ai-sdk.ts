// Vercel AI SDK (`ai`). The SDK is not imported: an AI SDK tool is a plain object and its input
// schema is accepted through the public Standard Schema / Standard JSON Schema interfaces.
import type { CallOutcome, ParsedCall, ToolCallFormat } from '../application/dispatch.js';
import type { AnyTool } from '../core/define-tool.js';
import { encodeError, toJsonValue, type JsonValue } from '../core/encode.js';
import { tagExport, type Exported } from '../core/marker.js';
import {
  toJsonSchemaFor,
  toOutputJsonSchemaFor,
  type InputSchema,
  type JsonSchemaTarget,
  type OutputSchema,
} from '../core/schema.js';

/**
 * A Standard Schema (v1) with a Standard JSON Schema converter. Validation always passes:
 * `execute` calls `tool.run`, so bad arguments raise the same `ToolInputError` as every
 * other format instead of an SDK-specific error, and results are already checked against the
 * tool's output schema.
 */
export interface PassThroughSchema<Value = Record<string, unknown>> {
  readonly '~standard': {
    readonly version: 1;
    readonly vendor: 'tool-once';
    readonly validate: (value: unknown) => { readonly value: Value };
    readonly jsonSchema: {
      readonly input: (options: { readonly target: string }) => Record<string, unknown>;
      readonly output: (options: { readonly target: string }) => Record<string, unknown>;
    };
    readonly types?: {
      readonly input: Value;
      readonly output: Value;
    };
  };
}

/** Structurally compatible with an AI SDK `Tool` (assignable to a `ToolSet` entry). */
export interface AiSdkTool {
  description: string;
  inputSchema: PassThroughSchema;
  /** The tool's output schema, when it has one; results are validated by `tool.run`. */
  outputSchema?: PassThroughSchema<unknown>;
  execute: (
    input: Record<string, unknown>,
    options: { readonly toolCallId: string; readonly abortSignal?: AbortSignal | undefined },
  ) => Promise<unknown>;
  /** Not sent to the model; propagated to tool call parts as `toolMetadata`. */
  metadata: { destructive: boolean };
}

/** The part of an AI SDK `ToolCallPart` (`{ type: 'tool-call' }`) the dispatcher reads. */
export interface AiSdkToolCall {
  readonly type: 'tool-call';
  readonly toolCallId: string;
  readonly toolName: string;
  readonly input: unknown;
}

/** Structurally compatible with an AI SDK `ToolResultPart`. */
export interface AiSdkToolResult {
  type: 'tool-result';
  toolCallId: string;
  toolName: string;
  output:
    | { type: 'text'; value: string }
    | { type: 'json'; value: JsonValue }
    | { type: 'error-json'; value: JsonValue };
}

export function toAiSdkTool(tool: AnyTool): Exported<AiSdkTool> {
  return tagExport(
    {
      description: tool.description,
      inputSchema: passThroughSchema(inputSchemaFor(tool)),
      ...(tool.output === undefined
        ? {}
        : { outputSchema: passThroughSchema<unknown>(outputSchemaFor(tool)) }),
      execute: (input, options) =>
        tool.run(input, {
          toolCallId: options.toolCallId,
          ...(options.abortSignal ? { signal: options.abortSignal } : {}),
        }),
      metadata: { destructive: tool.destructive },
    },
    tool,
  );
}

/** A `ToolSet` keyed by tool name, ready for `generateText({ tools })`. */
export function toAiSdkTools(tools: readonly AnyTool[]): Record<string, Exported<AiSdkTool>> {
  return Object.fromEntries(tools.map((tool) => [tool.name, toAiSdkTool(tool)]));
}

/** Reads `tool-call` parts and writes `tool-result` parts for a `role: "tool"` message. */
export const aiSdkFormat: ToolCallFormat<AiSdkToolCall, AiSdkToolResult> = {
  name: 'ai-sdk',
  parse: (part) => ({
    id: part.toolCallId,
    name: part.toolName,
    args: part.input,
    argsEncoding: 'value',
  }),
  reply: (call: ParsedCall, outcome: CallOutcome) => ({
    type: 'tool-result',
    toolCallId: call.id ?? '',
    toolName: call.name,
    output: outcome.ok
      ? typeof outcome.value === 'string'
        ? { type: 'text', value: outcome.value }
        : { type: 'json', value: toJsonValue(outcome.value) }
      : { type: 'error-json', value: JSON.parse(encodeError(outcome.error)) as JsonValue },
  }),
};

type SchemaFor = (target: string) => Readonly<Record<string, unknown>>;

function inputSchemaFor(tool: AnyTool): SchemaFor {
  return (target) =>
    isKnownTarget(target) && target !== 'draft-2020-12'
      ? toJsonSchemaFor(tool.input as InputSchema, target)
      : tool.inputJsonSchema;
}

function outputSchemaFor(tool: AnyTool): SchemaFor {
  return (target) =>
    isKnownTarget(target) && target !== 'draft-2020-12'
      ? toOutputJsonSchemaFor(tool.output as OutputSchema, target)
      : (tool.outputJsonSchema ?? {});
}

function passThroughSchema<Value = Record<string, unknown>>(
  schemaFor: SchemaFor,
): PassThroughSchema<Value> {
  return {
    '~standard': {
      version: 1,
      vendor: 'tool-once',
      validate: (value) => ({ value: value as Value }),
      jsonSchema: {
        input: ({ target }) => ({ ...schemaFor(target) }),
        output: ({ target }) => ({ ...schemaFor(target) }),
      },
    },
  };
}

function isKnownTarget(target: string): target is JsonSchemaTarget {
  return target === 'draft-2020-12' || target === 'draft-07' || target === 'openapi-3.0';
}
