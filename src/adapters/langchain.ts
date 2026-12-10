// LangChain JS (`@langchain/core` >= 1). Imported here only, as an optional peer.
import { ToolMessage } from '@langchain/core/messages';
import { tool as langChainTool, type DynamicStructuredTool } from '@langchain/core/tools';
import { toJsonSchema } from '@langchain/core/utils/json_schema';
import * as z from 'zod';
import type { CallOutcome, ParsedCall, ToolCallFormat } from '../application/dispatch.js';
import type { AnyTool, ToolCallContext } from '../core/define-tool.js';
import { encodeError, encodeValue } from '../core/encode.js';
import { ToolOnceError } from '../core/errors.js';
import { tagExport, type Exported } from '../core/marker.js';
import type { InputSchema } from '../core/schema.js';

/** The part of a LangChain `ToolCall` (from `AIMessage.tool_calls`) the dispatcher reads. */
export interface LangChainToolCall {
  readonly type?: 'tool_call';
  readonly id?: string | undefined;
  readonly name: string;
  readonly args: unknown;
}

export interface LangChainExportOptions {
  /**
   * Who validates the arguments.
   *
   * `langchain` (default): LangChain parses them with the tool's Zod schema before the tool
   * runs, and throws its own `ToolInputParsingException` when they do not match.
   *
   * `tool-once`: LangChain passes the arguments through unchecked and `tool.run` validates them,
   * as `dispatch` does. When the tool is invoked with a tool call, any `ToolOnceError`
   * (`invalid_arguments`, `execution_failed`, `invalid_output`) comes back as a `ToolMessage`
   * with `status: "error"` and the shared error body, so the model can correct itself. Invoked
   * with plain arguments, the typed error is thrown. The model sees the same schema either way.
   */
  readonly validation?: 'langchain' | 'tool-once';
}

export type LangChainTool = Exported<DynamicStructuredTool<InputSchema>>;
export type LangChainPassThroughTool = Exported<DynamicStructuredTool<z.ZodUnknown>>;

interface LangChainCallConfig {
  readonly toolCall?: { readonly id?: string | undefined };
  readonly signal?: AbortSignal;
}

/**
 * A LangChain structured tool built with `tool()`. By default LangChain parses the arguments
 * with the same Zod schema before calling it; the result goes back as text (JSON for
 * non-strings). See `LangChainExportOptions.validation` to validate with tool-once instead.
 */
export function toLangChainTool(
  tool: AnyTool,
  options: { readonly validation: 'tool-once' },
): LangChainPassThroughTool;
export function toLangChainTool(
  tool: AnyTool,
  options?: { readonly validation?: 'langchain' },
): LangChainTool;
export function toLangChainTool(
  tool: AnyTool,
  options?: LangChainExportOptions,
): LangChainTool | LangChainPassThroughTool;
export function toLangChainTool(
  tool: AnyTool,
  options: LangChainExportOptions = {},
): LangChainTool | LangChainPassThroughTool {
  return options.validation === 'tool-once' ? passThroughTool(tool) : parsingTool(tool);
}

export function toLangChainTools(
  tools: readonly AnyTool[],
  options: { readonly validation: 'tool-once' },
): LangChainPassThroughTool[];
export function toLangChainTools(
  tools: readonly AnyTool[],
  options?: { readonly validation?: 'langchain' },
): LangChainTool[];
export function toLangChainTools(
  tools: readonly AnyTool[],
  options?: LangChainExportOptions,
): (LangChainTool | LangChainPassThroughTool)[];
export function toLangChainTools(
  tools: readonly AnyTool[],
  options: LangChainExportOptions = {},
): (LangChainTool | LangChainPassThroughTool)[] {
  return tools.map((tool) => toLangChainTool(tool, options));
}

function parsingTool(tool: AnyTool): LangChainTool {
  const input = tool.input as InputSchema;
  const exported = langChainTool(
    async (args: Record<string, unknown>, config: LangChainCallConfig) =>
      encodeValue(await tool.runParsed(args, toContext(config))),
    {
      name: tool.name,
      description: tool.description,
      schema: input,
      metadata: { destructive: tool.destructive },
    },
  );
  return tagExport(exported as DynamicStructuredTool<InputSchema>, tool);
}

/**
 * LangChain validates against whatever schema the tool carries, so this one accepts any value
 * (`z.unknown()`) while its JSON Schema, which is what the model sees, is the one LangChain
 * derives from the tool's real input schema.
 */
function passThroughTool(tool: AnyTool): LangChainPassThroughTool {
  const modelSchema = toJsonSchema(tool.input as InputSchema) as Record<string, unknown>;
  const exported = langChainTool(
    async (args: unknown, config: LangChainCallConfig) => {
      try {
        return encodeValue(await tool.run(args, toContext(config)));
      } catch (error) {
        const callId = config.toolCall?.id;
        if (!(error instanceof ToolOnceError) || callId === undefined) throw error;
        return new ToolMessage({
          tool_call_id: callId,
          name: tool.name,
          content: encodeError(error),
          status: 'error',
        });
      }
    },
    {
      name: tool.name,
      description: tool.description,
      schema: z.unknown().meta(modelSchema),
      metadata: { destructive: tool.destructive },
    },
  );
  return tagExport(exported as DynamicStructuredTool<z.ZodUnknown>, tool);
}

function toContext(config: LangChainCallConfig): ToolCallContext {
  return {
    ...(config.toolCall?.id === undefined ? {} : { toolCallId: config.toolCall.id }),
    ...(config.signal === undefined ? {} : { signal: config.signal }),
  };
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
