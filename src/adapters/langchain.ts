// LangChain JS (`@langchain/core` >= 1). Imported here only, as an optional peer.
import { ToolMessage } from '@langchain/core/messages';
import { tool as langChainTool, type DynamicStructuredTool } from '@langchain/core/tools';
import type { CallOutcome, ParsedCall, ToolCallFormat } from '../application/dispatch.js';
import type { AnyTool, ToolCallContext } from '../core/define-tool.js';
import { encodeError, encodeValue } from '../core/encode.js';
import { tagExport, type Exported } from '../core/marker.js';
import type { InputSchema } from '../core/schema.js';

/** The part of a LangChain `ToolCall` (from `AIMessage.tool_calls`) the dispatcher reads. */
export interface LangChainToolCall {
  readonly type?: 'tool_call';
  readonly id?: string | undefined;
  readonly name: string;
  readonly args: unknown;
}

export type LangChainTool = Exported<DynamicStructuredTool<InputSchema>>;

/**
 * A LangChain structured tool built with `tool()`. LangChain parses the arguments with the same
 * Zod schema before calling it; the result goes back as text (JSON for non-strings).
 */
export function toLangChainTool(tool: AnyTool): LangChainTool {
  const input = tool.input as InputSchema;
  const exported = langChainTool(
    async (
      args: Record<string, unknown>,
      config: { toolCall?: { id?: string }; signal?: AbortSignal },
    ) => {
      const context: ToolCallContext = {
        ...(config.toolCall?.id === undefined ? {} : { toolCallId: config.toolCall.id }),
        ...(config.signal === undefined ? {} : { signal: config.signal }),
      };
      return encodeValue(await tool.runParsed(args, context));
    },
    {
      name: tool.name,
      description: tool.description,
      schema: input,
      metadata: { destructive: tool.destructive },
    },
  );
  return tagExport(exported as DynamicStructuredTool<InputSchema>, tool);
}

export function toLangChainTools(tools: readonly AnyTool[]): LangChainTool[] {
  return tools.map(toLangChainTool);
}

/** Reads `AIMessage.tool_calls[]` entries and writes `ToolMessage`s. */
export const langChainFormat: ToolCallFormat<LangChainToolCall, ToolMessage> = {
  name: 'langchain',
  parse: (call) => ({ id: call.id, name: call.name, args: call.args, argsEncoding: 'value' }),
  reply: (call: ParsedCall, outcome: CallOutcome) =>
    new ToolMessage({
      tool_call_id: call.id ?? '',
      name: call.name,
      content: outcome.ok ? encodeValue(outcome.value) : encodeError(outcome.error),
      status: outcome.ok ? 'success' : 'error',
    }),
};
