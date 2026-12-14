import type { McpServerConfig } from '@anthropic-ai/claude-agent-sdk';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { describe, expect, expectTypeOf, it } from 'vitest';
import * as z from 'zod';
import { createToolbox, defineTool, ToolDefinitionError } from '../../src/index.js';
import { toClaudeAgentServer, type ClaudeAgentServer } from '../../src/claude-agent.js';
import { deleteFile, getWeather } from '../fixtures.js';

const tools = [getWeather, deleteFile];

async function connect(config: ClaudeAgentServer): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([config.instance.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

function errorBody(result: Awaited<ReturnType<Client['callTool']>>): unknown {
  const [content] = result.content as { type: 'text'; text: string }[];
  return JSON.parse(content?.text ?? '');
}

describe('Claude Agent SDK exporter', () => {
  it('returns an in-process server config for query({ mcpServers })', () => {
    const config = toClaudeAgentServer(tools);
    expectTypeOf(config).toExtend<McpServerConfig>();
    expect(config.type).toBe('sdk');
    expect(config.name).toBe('tool-once');
    expect(toClaudeAgentServer(tools, { name: 'weather' }).name).toBe('weather');
  });

  it('lists the tools with their JSON Schema and destructiveHint', async () => {
    const client = await connect(toClaudeAgentServer(tools, { version: '2.0.0' }));
    expect(client.getServerVersion()).toMatchObject({ name: 'tool-once', version: '2.0.0' });

    const listed = await client.listTools();
    expect(listed.tools.map((tool) => [tool.name, tool.annotations?.destructiveHint])).toEqual([
      ['get_weather', false],
      ['delete_file', true],
    ]);
    expect(listed.tools[0]?.inputSchema).toEqual(getWeather.inputJsonSchema);
    expect(listed.tools[0]?._meta).toBeUndefined();
    await client.close();
  });

  it('calls a tool and returns text plus structuredContent', async () => {
    const client = await connect(toClaudeAgentServer(tools));
    const expected = await getWeather.run({ city: 'Paris' });
    const result = await client.callTool({ name: 'get_weather', arguments: { city: 'Paris' } });
    expect(result).toEqual({
      content: [{ type: 'text', text: JSON.stringify(expected) }],
      structuredContent: expected,
    });
    const deleted = await client.callTool({ name: 'delete_file', arguments: { path: '/a' } });
    expect(deleted).toEqual({ content: [{ type: 'text', text: 'deleted /a' }] });
    await client.close();
  });

  it('answers invalid arguments and unknown tools with the shared error body', async () => {
    const client = await connect(toClaudeAgentServer(tools));
    const invalid = await client.callTool({ name: 'get_weather', arguments: { city: 1 } });
    expect(invalid.isError).toBe(true);
    expect(errorBody(invalid)).toMatchObject({
      error: { code: 'invalid_arguments', tool: 'get_weather', issues: [{ path: ['city'] }] },
    });

    const unknown = await client.callTool({ name: 'nope', arguments: {} });
    expect(unknown.isError).toBe(true);
    expect(errorBody(unknown)).toMatchObject({ error: { code: 'unknown_tool', tool: 'nope' } });
    await client.close();
  });

  it('reports a failing execute as execution_failed', async () => {
    const broken = defineTool({
      name: 'broken',
      description: 'Always fails.',
      input: z.object({}),
      execute: () => {
        throw new Error('boom');
      },
    });
    const client = await connect(toClaudeAgentServer(broken));
    const result = await client.callTool({ name: 'broken', arguments: {} });
    expect(result.isError).toBe(true);
    expect(errorBody(result)).toMatchObject({
      error: { code: 'execution_failed', tool: 'broken' },
    });
    await client.close();
  });

  it('marks every tool alwaysLoad and passes instructions when asked', async () => {
    const config = toClaudeAgentServer(createToolbox(tools), {
      alwaysLoad: true,
      instructions: 'Weather and files.',
    });
    const client = await connect(config);
    expect(client.getInstructions()).toBe('Weather and files.');
    const listed = await client.listTools();
    expect(listed.tools.map((tool) => tool._meta)).toEqual([
      { 'anthropic/alwaysLoad': true },
      { 'anthropic/alwaysLoad': true },
    ]);
    await client.close();
  });

  it('rejects two tools with the same name', () => {
    expect(() => toClaudeAgentServer([getWeather, getWeather])).toThrow(ToolDefinitionError);
  });
});
