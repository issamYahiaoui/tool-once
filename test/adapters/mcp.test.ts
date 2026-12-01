import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
// The low-level Server is deprecated for general use but still supported for advanced cases;
// serveMcpTools accepts it, so it is covered here.

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { describe, expect, it } from 'vitest';
import { dispatch, isDestructive } from '../../src/index.js';
import { mcpFormat, serveMcpTools, toMcpTool } from '../../src/mcp.js';
import { deleteFile, getWeather } from '../fixtures.js';

const tools = [getWeather, deleteFile];

// eslint-disable-next-line @typescript-eslint/no-deprecated
async function connect(server: Server | McpServer): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

describe('MCP exporter', () => {
  it('exports a tool definition with destructiveHint always set', () => {
    expect(JSON.parse(JSON.stringify(toMcpTool(getWeather)))).toEqual({
      name: 'get_weather',
      description: getWeather.description,
      inputSchema: getWeather.inputJsonSchema,
      annotations: { destructiveHint: false },
    });
    expect(toMcpTool(deleteFile).annotations).toEqual({ destructiveHint: true });
    expect(isDestructive(toMcpTool(deleteFile))).toBe(true);
  });

  it.each([
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    ['low-level Server', () => new Server({ name: 'once', version: '0.0.0' })],
    ['McpServer', () => new McpServer({ name: 'once', version: '0.0.0' })],
  ])('round-trips through a real client and %s', async (_label, makeServer) => {
    const server = makeServer();
    serveMcpTools(server, tools);
    const client = await connect(server);

    const listed = await client.listTools();
    expect(listed.tools.map((tool) => [tool.name, tool.annotations?.destructiveHint])).toEqual([
      ['get_weather', false],
      ['delete_file', true],
    ]);
    expect(listed.tools[0]?.inputSchema).toEqual(getWeather.inputJsonSchema);

    const expected = await getWeather.run({ city: 'Paris' });
    const result = await client.callTool({ name: 'get_weather', arguments: { city: 'Paris' } });
    expect(result).toEqual({
      content: [{ type: 'text', text: JSON.stringify(expected) }],
      structuredContent: expected,
    });

    const failed = await client.callTool({ name: 'get_weather', arguments: { city: 1 } });
    expect(failed.isError).toBe(true);
    const [content] = failed.content as { type: 'text'; text: string }[];
    expect(JSON.parse(content?.text ?? '')).toMatchObject({
      error: { code: 'invalid_arguments', tool: 'get_weather' },
    });
    await client.close();
  });

  it('replies to string results without structuredContent', async () => {
    const result = await dispatch(tools, mcpFormat, {
      name: 'delete_file',
      arguments: { path: '/a' },
    });
    expect(result).toEqual({ content: [{ type: 'text', text: 'deleted /a' }] });
  });
});
