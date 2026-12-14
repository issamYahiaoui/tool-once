// Claude Agent SDK (`@anthropic-ai/claude-agent-sdk`). Imported here only, as an optional peer.
import {
  createSdkMcpServer,
  type McpSdkServerConfigWithInstance,
} from '@anthropic-ai/claude-agent-sdk';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { dispatch } from '../application/dispatch.js';
import { toToolbox, type ToolSource } from '../application/toolbox.js';
import { mcpFormat, toMcpTools, type McpTool } from './mcp.js';

export interface ClaudeAgentServerOptions {
  /**
   * The server's key in the `mcpServers` option of `query()`. The model sees each tool as
   * `mcp__<name>__<tool>`, which is also the name to put in `allowedTools`.
   * @default 'tool-once'
   */
  readonly name?: string;
  /** @default '1.0.0' */
  readonly version?: string;
  /** Server instructions, shown to the model with the tools. */
  readonly instructions?: string;
  /**
   * Lists every tool with `_meta['anthropic/alwaysLoad']`, so the tools are always in the prompt
   * instead of deferred behind tool search.
   * @default false
   */
  readonly alwaysLoad?: boolean;
}

/** An in-process server config for the `mcpServers` option of the Claude Agent SDK `query()`. */
export type ClaudeAgentServer = McpSdkServerConfigWithInstance;

const DEFAULT_NAME = 'tool-once';
const ALWAYS_LOAD = 'anthropic/alwaysLoad';

/**
 * Builds an in-process MCP server with the SDK's `createSdkMcpServer()` and serves the tools
 * from it:
 *
 * - `tools/list` returns the same definitions as `toMcpTools`: the tool's JSON Schema, and
 *   `destructiveHint` from `destructive`, so permission modes that ask before destructive tools
 *   ask before these;
 * - `tools/call` runs `dispatch`, so invalid arguments, a failing `execute` and an invalid result
 *   come back as the shared error body with `isError: true`.
 *
 * The SDK's `tool()` helper validates arguments with the MCP server before the handler runs,
 * which would replace the shared error with the MCP one; serving the tools through the server's
 * request handlers keeps one error shape across every format.
 *
 * @throws ToolDefinitionError when two tools share a name.
 */
export function toClaudeAgentServer(
  tools: ToolSource,
  options: ClaudeAgentServerOptions = {},
): ClaudeAgentServer {
  const toolbox = toToolbox(tools);
  const definitions = listedTools(toMcpTools(toolbox.tools), options.alwaysLoad === true);
  const config = createSdkMcpServer({
    name: options.name ?? DEFAULT_NAME,
    ...(options.version === undefined ? {} : { version: options.version }),
    ...(options.instructions === undefined ? {} : { instructions: options.instructions }),
  });
  const server = config.instance.server;
  server.registerCapabilities({ tools: {} });
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: definitions }));
  server.setRequestHandler(CallToolRequestSchema, (request, extra) =>
    dispatch(toolbox, mcpFormat, request.params, { signal: extra.signal }),
  );
  return config;
}

function listedTools(definitions: McpTool[], alwaysLoad: boolean): McpTool[] {
  if (!alwaysLoad) return definitions;
  return definitions.map((definition) => ({
    ...definition,
    _meta: { ...definition._meta, [ALWAYS_LOAD]: true },
  }));
}
