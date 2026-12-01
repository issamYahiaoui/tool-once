// The same tools over MCP stdio, for Claude Desktop, Claude Code or any MCP client:
//   node examples/app/mcp-server.ts
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createMcpServer } from './lib/mcp.ts';

await createMcpServer().connect(new StdioServerTransport());
