// Anthropic Messages API (`@anthropic-ai/sdk`). Plain objects only; the SDK is not imported.
import type { ParsedCall, CallOutcome, ToolCallFormat } from '../application/dispatch.js';
import type { AnyTool } from '../core/define-tool.js';
import { encodeError, encodeValue } from '../core/encode.js';
import { tagExport, type Exported } from '../core/marker.js';
import { providerSchema, type ProviderJsonSchema } from '../core/schema.js';

/** Structurally compatible with `Anthropic.Messages.Tool`. */
export interface AnthropicTool {
  name: string;
  description: string;
  input_schema: ProviderJsonSchema;
}

/** The part of `Anthropic.Messages.ToolUseBlock` the dispatcher reads. */
export interface AnthropicToolUse {
  readonly type: 'tool_use';
  readonly id: string;
  readonly name: string;
  readonly input: unknown;
}

/** Structurally compatible with `Anthropic.Messages.ToolResultBlockParam`. */
export interface AnthropicToolResult {
  type: 'tool_result';
  tool_use_id: string;
  content: string;
  is_error?: boolean;
}

export function toAnthropicTool(tool: AnyTool): Exported<AnthropicTool> {
  return tagExport(
    {
      name: tool.name,
      description: tool.description,
      input_schema: providerSchema(tool.inputJsonSchema),
    },
    tool,
  );
}

export function toAnthropicTools(tools: readonly AnyTool[]): Exported<AnthropicTool>[] {
  return tools.map(toAnthropicTool);
}

/** Reads `tool_use` blocks and writes `tool_result` blocks. */
export const anthropicFormat: ToolCallFormat<AnthropicToolUse, AnthropicToolResult> = {
  name: 'anthropic',
  parse: (block) => ({ id: block.id, name: block.name, args: block.input, argsEncoding: 'value' }),
  reply: (call: ParsedCall, outcome: CallOutcome) =>
    outcome.ok
      ? { type: 'tool_result', tool_use_id: call.id ?? '', content: encodeValue(outcome.value) }
      : {
          type: 'tool_result',
          tool_use_id: call.id ?? '',
          content: encodeError(outcome.error),
          is_error: true,
        },
};
