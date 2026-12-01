import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { cityFromPrompt } from './fake-providers.ts';
import { createMcpServer } from './mcp.ts';
import { timed, type RunReport } from './report.ts';

/** An MCP client calling the server in-process; `pnpm mcp` serves the same tools over stdio. */
export async function runMcp(prompt: string): Promise<RunReport> {
  const server = createMcpServer();
  const client = new Client({ name: 'tool-once-example-client', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    const call = { name: 'get_weather', arguments: { city: cityFromPrompt(prompt) } };
    const { value, ms } = await timed(async () => {
      const listed = await client.listTools();
      const result = await client.callTool(call);
      return { exported: listed.tools[0], result };
    });
    return {
      sdk: 'MCP',
      mode: 'local',
      exported: value.exported,
      call,
      result: value.result.structuredContent,
      answer: undefined,
      ms,
    };
  } finally {
    await client.close();
  }
}
