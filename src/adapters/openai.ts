// OpenAI SDK (`openai`): Chat Completions and Responses. Plain objects only; the SDK is not imported.
import type { CallOutcome, ParsedCall, ToolCallFormat } from '../application/dispatch.js';
import type { AnyTool } from '../core/define-tool.js';
import { encodeError, encodeValue } from '../core/encode.js';
import { tagExport, type Exported } from '../core/marker.js';
import { providerSchema, type ProviderJsonSchema } from '../core/schema.js';
import { omitNullOptionals, toStrictJsonSchema } from '../core/strict-schema.js';

/** Export options shared by the Chat Completions and Responses exporters. */
export interface OpenAIExportOptions {
  /**
   * Turns on OpenAI strict mode, so the model's arguments always match the schema. Every
   * property becomes required and every optional one nullable; dispatch the calls with
   * `openAIChatStrictFormat` or `openAIResponsesStrictFormat`, which read `null` as "left out".
   * Throws `ToolDefinitionError` when the schema cannot be made strict.
   * @default false
   */
  readonly strict?: boolean;
}

function exportSchema(tool: AnyTool, options: OpenAIExportOptions): ProviderJsonSchema {
  return options.strict === true
    ? toStrictJsonSchema(tool.name, tool.inputJsonSchema)
    : providerSchema(tool.inputJsonSchema);
}

/** Strict mode sends `null` for a field the model leaves out; the Zod schema expects it omitted. */
function normalizeStrictArgs(args: unknown, tool: AnyTool): unknown {
  return omitNullOptionals(tool.inputJsonSchema, args);
}

// ---- Chat Completions ------------------------------------------------------------------

/** Structurally compatible with `OpenAI.Chat.ChatCompletionFunctionTool`. */
export interface OpenAIChatTool {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: ProviderJsonSchema;
    strict: boolean;
  };
}

/** The part of `OpenAI.Chat.ChatCompletionMessageFunctionToolCall` the dispatcher reads. */
export interface OpenAIChatToolCall {
  readonly id: string;
  readonly type: 'function';
  readonly function: { readonly name: string; readonly arguments: string };
}

/** Structurally compatible with `OpenAI.Chat.ChatCompletionToolMessageParam`. */
export interface OpenAIChatToolMessage {
  role: 'tool';
  tool_call_id: string;
  content: string;
}

export function toOpenAIChatTool(
  tool: AnyTool,
  options: OpenAIExportOptions = {},
): Exported<OpenAIChatTool> {
  return tagExport(
    {
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: exportSchema(tool, options),
        strict: options.strict === true,
      },
    },
    tool,
  );
}

export function toOpenAIChatTools(
  tools: readonly AnyTool[],
  options: OpenAIExportOptions = {},
): Exported<OpenAIChatTool>[] {
  return tools.map((tool) => toOpenAIChatTool(tool, options));
}

/** Reads `message.tool_calls[]` entries and writes `role: "tool"` messages. */
export const openAIChatFormat: ToolCallFormat<OpenAIChatToolCall, OpenAIChatToolMessage> = {
  name: 'openai-chat',
  parse: (call) => ({
    id: call.id,
    name: call.function.name,
    args: call.function.arguments,
    argsEncoding: 'json-string',
  }),
  reply: (call: ParsedCall, outcome: CallOutcome) => ({
    role: 'tool',
    tool_call_id: call.id ?? '',
    content: outcome.ok ? encodeValue(outcome.value) : encodeError(outcome.error),
  }),
};

// ---- Responses -------------------------------------------------------------------------

/** Structurally compatible with `OpenAI.Responses.FunctionTool`. */
export interface OpenAIResponsesTool {
  type: 'function';
  name: string;
  description: string;
  parameters: ProviderJsonSchema;
  strict: boolean;
  /** JSON Schema of the JSON value in the tool's string output; set when the tool has one. */
  output_schema?: Record<string, unknown>;
}

/** The part of `OpenAI.Responses.ResponseFunctionToolCall` the dispatcher reads. */
export interface OpenAIResponsesFunctionCall {
  readonly type: 'function_call';
  readonly call_id: string;
  readonly name: string;
  readonly arguments: string;
}

/** Structurally compatible with `OpenAI.Responses.ResponseInputItem.FunctionCallOutput`. */
export interface OpenAIResponsesFunctionCallOutput {
  type: 'function_call_output';
  call_id: string;
  output: string;
}

export function toOpenAIResponsesTool(
  tool: AnyTool,
  options: OpenAIExportOptions = {},
): Exported<OpenAIResponsesTool> {
  return tagExport(
    {
      type: 'function',
      name: tool.name,
      description: tool.description,
      parameters: exportSchema(tool, options),
      strict: options.strict === true,
      ...(tool.outputJsonSchema === undefined
        ? {}
        : { output_schema: structuredClone(tool.outputJsonSchema) }),
    },
    tool,
  );
}

export function toOpenAIResponsesTools(
  tools: readonly AnyTool[],
  options: OpenAIExportOptions = {},
): Exported<OpenAIResponsesTool>[] {
  return tools.map((tool) => toOpenAIResponsesTool(tool, options));
}

/** Reads `function_call` output items and writes `function_call_output` input items. */
export const openAIResponsesFormat: ToolCallFormat<
  OpenAIResponsesFunctionCall,
  OpenAIResponsesFunctionCallOutput
> = {
  name: 'openai-responses',
  parse: (item) => ({
    id: item.call_id,
    name: item.name,
    args: item.arguments,
    argsEncoding: 'json-string',
  }),
  reply: (call: ParsedCall, outcome: CallOutcome) => ({
    type: 'function_call_output',
    call_id: call.id ?? '',
    output: outcome.ok ? encodeValue(outcome.value) : encodeError(outcome.error),
  }),
};

// ---- Strict mode -----------------------------------------------------------------------

/** `openAIChatFormat` for tools exported with `{ strict: true }`. */
export const openAIChatStrictFormat: ToolCallFormat<OpenAIChatToolCall, OpenAIChatToolMessage> = {
  ...openAIChatFormat,
  name: 'openai-chat-strict',
  normalizeArgs: normalizeStrictArgs,
};

/** `openAIResponsesFormat` for tools exported with `{ strict: true }`. */
export const openAIResponsesStrictFormat: ToolCallFormat<
  OpenAIResponsesFunctionCall,
  OpenAIResponsesFunctionCallOutput
> = {
  ...openAIResponsesFormat,
  name: 'openai-responses-strict',
  normalizeArgs: normalizeStrictArgs,
};
