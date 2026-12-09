// Model Context Protocol (`@modelcontextprotocol/sdk` >= 1.20). Imported here only, as an optional peer.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
  type Tool as McpToolDefinition,
} from '@modelcontextprotocol/sdk/types.js';
import {
  dispatch,
  type CallOutcome,
  type ParsedCall,
  type ToolCallFormat,
} from '../application/dispatch.js';
import { toToolbox, type ToolSource } from '../application/toolbox.js';
import type { AnyTool } from '../core/define-tool.js';
import { encodeError, encodeValue, isPlainObject, toJsonValue } from '../core/encode.js';
import { tagExport, type Exported } from '../core/marker.js';
import { providerSchema } from '../core/schema.js';

export type McpTool = Exported<McpToolDefinition>;

/** The `params` of an MCP `tools/call` request. */
export interface McpToolCall {
  readonly name: string;
  readonly arguments?: Record<string, unknown> | undefined;
}

/**
 * An MCP tool definition for `tools/list`. `destructiveHint` is always set explicitly because
 * MCP treats a missing hint on a non-read-only tool as destructive. A tool with an object output
 * schema also carries `outputSchema`; MCP only allows object roots, so any other root is left out.
 */
export function toMcpTool(tool: AnyTool): McpTool {
  const outputSchema = mcpOutputSchema(tool);
  const definition: McpToolDefinition = {
    name: tool.name,
    description: tool.description,
    // MCP types each property schema as `object`; Zod's JSON Schema output always is.
    inputSchema: providerSchema(tool.inputJsonSchema) as McpToolDefinition['inputSchema'],
    ...(outputSchema === undefined ? {} : { outputSchema }),
    annotations: { destructiveHint: tool.destructive },
  };
  return tagExport(definition, tool);
}

function mcpOutputSchema(tool: AnyTool): McpToolDefinition['outputSchema'] {
  const schema = tool.outputJsonSchema;
  if (schema?.type !== 'object') return undefined;
  return structuredClone(schema) as McpToolDefinition['outputSchema'];
}

export function toMcpTools(tools: readonly AnyTool[]): McpTool[] {
  return tools.map(toMcpTool);
}

/** Reads `tools/call` params and writes a `CallToolResult`. */
export const mcpFormat: ToolCallFormat<McpToolCall, CallToolResult> = {
  name: 'mcp',
  parse: (params) => ({
    id: undefined,
    name: params.name,
    args: params.arguments ?? {},
    argsEncoding: 'value',
  }),
  reply: (_call: ParsedCall, outcome: CallOutcome) => {
    if (!outcome.ok) {
      return { content: [{ type: 'text', text: encodeError(outcome.error) }], isError: true };
    }
    const structured = toJsonValue(outcome.value);
    return {
      content: [{ type: 'text', text: encodeValue(outcome.value) }],
      ...(isPlainObject(structured) ? { structuredContent: structured } : {}),
    };
  },
};

/**
 * Serves tools from an MCP server: answers `tools/list` with `toMcpTools` and `tools/call` with
 * `dispatch`, so invalid arguments get the shared error body. Call before `connect`. Accepts a
 * low-level `Server` or an `McpServer` with no tools registered through `registerTool`.
 */
// The low-level `Server` is deprecated for general use but kept for advanced setups.
// eslint-disable-next-line @typescript-eslint/no-deprecated
export function serveMcpTools(server: Server | McpServer, tools: ToolSource): void {
  const target = 'server' in server ? server.server : server;
  const toolbox = toToolbox(tools);
  const definitions = toMcpTools(toolbox.tools);
  target.registerCapabilities({ tools: {} });
  target.setRequestHandler(ListToolsRequestSchema, () => ({ tools: definitions }));
  target.setRequestHandler(CallToolRequestSchema, (request, extra) =>
    dispatch(toolbox, mcpFormat, request.params, { signal: extra.signal }),
  );
}
