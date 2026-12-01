// End-to-end happy path for the example app: every integration, with the fake providers, plus
// the stdio MCP server as a separate process.
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { describe, expect, it } from 'vitest';
import { getWeather } from '../tools.ts';
import { runAll, sameResult } from '../lib/run-all.ts';

describe('example app', () => {
  it('gets the same tool result from Anthropic, OpenAI, the AI SDK and MCP', async () => {
    const reports = await runAll('What is the weather in Lisbon?');
    const expected = await getWeather.run({ city: 'Lisbon' });
    expect(reports.map((report) => report.sdk)).toEqual([
      'Anthropic SDK',
      'OpenAI SDK (Responses)',
      'Vercel AI SDK',
      'MCP',
    ]);
    expect(sameResult(reports)).toBe(true);
    expect(reports[0]?.result).toEqual(expected);
    expect(reports.filter((report) => report.answer).map((report) => report.answer)).toEqual(
      Array(3).fill(
        `It is ${String(expected.temperature)}°C and ${expected.conditions} in Lisbon.`,
      ),
    );
  });

  it('serves the same tool over MCP stdio', async () => {
    const server = fileURLToPath(new URL('../mcp-server.ts', import.meta.url));
    const client = new Client({ name: 'e2e', version: '0.0.0' });
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [server] }));
    try {
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name)).toEqual(['get_weather']);
      const result = await client.callTool({ name: 'get_weather', arguments: { city: 'Lisbon' } });
      expect(result.structuredContent).toEqual(await getWeather.run({ city: 'Lisbon' }));
    } finally {
      await client.close();
    }
  });
});
