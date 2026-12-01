// OpenAI SDK (`openai`): Chat Completions and Responses. Plain objects only; the SDK is not imported.
import type { CallOutcome, ParsedCall, ToolCallFormat } from '../application/dispatch.js';
import type { AnyTool } from '../core/define-tool.js';
import { encodeError, encodeValue } from '../core/encode.js';
import { tagExport, type Exported } from '../core/marker.js';
import { providerSchema, type ProviderJsonSchema } from '../core/schema.js';

/**
 * Strict mode needs every property required and no defaults, which would change the tool's
 * contract, so tools are exported with `strict: false` and validated by `run` instead.
 */
const STRICT = false;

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

export function toOpenAIChatTool(tool: AnyTool): Exported<OpenAIChatTool> {
  return tagExport(
    {
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: providerSchema(tool.inputJsonSchema),
        strict: STRICT,
      },
    },
    tool,
  );
}

export function toOpenAIChatTools(tools: readonly AnyTool[]): Exported<OpenAIChatTool>[] {
  return tools.map(toOpenAIChatTool);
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

export function toOpenAIResponsesTool(tool: AnyTool): Exported<OpenAIResponsesTool> {
  return tagExport(
    {
      type: 'function',
      name: tool.name,
      description: tool.description,
      parameters: providerSchema(tool.inputJsonSchema),
      strict: STRICT,
    },
    tool,
  );
}

export function toOpenAIResponsesTools(tools: readonly AnyTool[]): Exported<OpenAIResponsesTool>[] {
  return tools.map(toOpenAIResponsesTool);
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
