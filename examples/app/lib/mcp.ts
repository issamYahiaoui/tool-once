import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { serveMcpTools } from 'tool-once/mcp';
import { tools } from '../tools.ts';

/** The MCP server, shared by the stdio entry point and the in-process run on the page. */
export function createMcpServer(): McpServer {
  const server = new McpServer({ name: 'tool-once-example', version: '0.0.0' });
  serveMcpTools(server, tools);
  return server;
}
