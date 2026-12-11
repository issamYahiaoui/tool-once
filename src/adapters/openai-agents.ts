// OpenAI Agents SDK (`@openai/agents`). Imported here only, as an optional peer.
import { tool as agentsTool, type FunctionTool } from '@openai/agents';
import type { AnyTool, ToolCallContext } from '../core/define-tool.js';
import { encodeError, encodeValue } from '../core/encode.js';
import { ToolOnceError } from '../core/errors.js';
import { tagExport, type Exported } from '../core/marker.js';
import { providerSchema } from '../core/schema.js';
import { omitNullOptionals, toStrictJsonSchema } from '../core/strict-schema.js';

export interface OpenAIAgentsExportOptions {
  /**
   * Turns on OpenAI strict mode, so the model's arguments always match the schema. Every
   * property becomes required and every optional one nullable; `null` is read back as "left out"
   * before the arguments are validated. Throws `ToolDefinitionError` when the schema cannot be
   * made strict.
   * @default false
   */
  readonly strict?: boolean;
}

/**
 * A function tool for an OpenAI Agents SDK `Agent`, returned by the SDK's own `tool()`.
 * Arguments are always validated by tool-once (`tool.run`), with the same error body as every
 * other format.
 */
export type OpenAIAgentsTool = Exported<FunctionTool<unknown, AgentsJsonSchema>>;

/** The SDK's JSON Schema type for tool parameters (not exported from its root). */
type AgentsJsonSchema = FunctionTool['parameters'];

/**
 * `tool()` options for a JSON Schema tool. The SDK types strict and non-strict options as two
 * branches keyed on `additionalProperties`, which a schema known only at runtime cannot pick.
 */
type AgentsToolOptions = Parameters<
  typeof agentsTool<AgentsJsonSchema, unknown, string, AgentsJsonSchema | undefined>
>[0];

/** The parts of the SDK's `ToolCallDetails` the export reads. */
interface AgentsCallDetails {
  readonly toolCall?: { readonly callId?: string };
  readonly signal?: AbortSignal;
}

/** The SDK's fixed message for errors it does not know how to describe. */
const GENERIC_ERROR = 'An error occurred while running the tool.';

/**
 * Builds the tool with `tool()` from `@openai/agents`:
 *
 * - the model sees the tool's JSON Schema (OpenAI strict mode only with `{ strict: true }`);
 * - `needsApproval` is the tool's `destructive` flag, so a run pauses with an interruption
 *   before a destructive tool executes;
 * - invalid arguments, a failing `execute` and an invalid result go back to the model as the
 *   shared error body (`{ "error": { "code", "tool", "message", "issues" } }`);
 * - the result goes back as text: strings as they are, everything else as JSON;
 * - when the tool has an object output schema, it is sent as the Responses `output_schema`.
 */
export function toOpenAIAgentsTool(
  tool: AnyTool,
  options: OpenAIAgentsExportOptions = {},
): OpenAIAgentsTool {
  const strict = options.strict === true;
  const parameters = (
    strict
      ? toStrictJsonSchema(tool.name, tool.inputJsonSchema)
      : providerSchema(tool.inputJsonSchema)
  ) as AgentsJsonSchema;
  const outputSchema = objectOutputSchema(tool);
  const config = {
    name: tool.name,
    description: tool.description,
    parameters,
    strict,
    ...(outputSchema === undefined ? {} : { outputSchema }),
    needsApproval: tool.destructive,
    execute: async (input: unknown, _runContext: unknown, details?: AgentsCallDetails) => {
      const args = strict ? omitNullOptionals(tool.inputJsonSchema, input) : input;
      return encodeValue(await tool.run(args, toContext(details)));
    },
    errorFunction: (_runContext: unknown, error: unknown) =>
      error instanceof ToolOnceError ? encodeError(error) : GENERIC_ERROR,
  } as AgentsToolOptions;
  return tagExport(agentsTool(config), tool);
}

export function toOpenAIAgentsTools(
  tools: readonly AnyTool[],
  options: OpenAIAgentsExportOptions = {},
): OpenAIAgentsTool[] {
  return tools.map((tool) => toOpenAIAgentsTool(tool, options));
}

function objectOutputSchema(tool: AnyTool): AgentsJsonSchema | undefined {
  const schema = tool.outputJsonSchema;
  if (schema?.type !== 'object') return undefined;
  return structuredClone(schema) as AgentsJsonSchema;
}

function toContext(details: AgentsCallDetails | undefined): ToolCallContext {
  const callId = details?.toolCall?.callId;
  return {
    ...(callId === undefined ? {} : { toolCallId: callId }),
    ...(details?.signal === undefined ? {} : { signal: details.signal }),
  };
}
