import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { generateText } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import type OpenAI from 'openai';
import * as z from 'zod';
import { describe, expect, it } from 'vitest';
import {
  defineTool,
  toErrorPayload,
  ToolDefinitionError,
  ToolOnceError,
  ToolOutputError,
} from '../src/index.js';
import { toAiSdkTool } from '../src/ai.js';
import { serveMcpTools, toMcpTool } from '../src/mcp.js';
import { toOpenAIChatTool, toOpenAIResponsesTool } from '../src/openai.js';
import { getWeather } from './fixtures.js';
import { captureRejection } from './helpers.js';

const forecast = defineTool({
  name: 'forecast',
  description: 'Temperature forecast for a city.',
  input: z.object({ city: z.string() }),
  output: z.object({
    city: z.string(),
    highs: z.array(z.number()).describe('Daily highs in °C'),
  }),
  execute: ({ city }) => ({ city, highs: [21, 19], internal: 'dropped' }),
});

const count = defineTool({
  name: 'count_words',
  description: 'Counts the words in a text.',
  input: z.object({ text: z.string() }),
  output: z.number().int(),
  execute: ({ text }) => text.split(/\s+/).filter(Boolean).length,
});

const forecastOutputJsonSchema = {
  type: 'object',
  properties: {
    city: { type: 'string' },
    highs: { type: 'array', items: { type: 'number' }, description: 'Daily highs in °C' },
  },
  required: ['city', 'highs'],
  additionalProperties: false,
};

function lying(result: unknown) {
  return defineTool({
    name: 'lying',
    description: 'Returns whatever it is given, whatever the schema says.',
    input: z.object({}),
    output: z.object({ ok: z.boolean() }),
    // The cast stands in for an implementation the type checker cannot see into.
    execute: () => result as { ok: boolean },
  });
}

describe('defineTool({ output })', () => {
  it('computes the output JSON Schema once, output side, without $schema', () => {
    expect(forecast.outputJsonSchema).toEqual(forecastOutputJsonSchema);
    expect(Object.isFrozen(forecast.outputJsonSchema)).toBe(true);
    expect(count.outputJsonSchema).toEqual({
      type: 'integer',
      minimum: Number.MIN_SAFE_INTEGER,
      maximum: Number.MAX_SAFE_INTEGER,
    });
  });

  it('leaves output and outputJsonSchema undefined without a schema', () => {
    expect(getWeather.output).toBeUndefined();
    expect(getWeather.outputJsonSchema).toBeUndefined();
  });

  it('returns the parsed result, so unknown keys are stripped', async () => {
    await expect(forecast.run({ city: 'Oslo' })).resolves.toEqual({
      city: 'Oslo',
      highs: [21, 19],
    });
    await expect(forecast.runParsed({ city: 'Oslo' })).resolves.toEqual({
      city: 'Oslo',
      highs: [21, 19],
    });
  });

  it('throws ToolOutputError with issues when the result does not match', async () => {
    const error = await captureRejection(lying({ ok: 'yes' }).run({}));
    expect(error).toBeInstanceOf(ToolOutputError);
    expect(error).toBeInstanceOf(ToolOnceError);
    const outputError = error as ToolOutputError;
    expect(outputError.code).toBe('invalid_output');
    expect(outputError.issues.map((issue) => [issue.path, issue.code])).toEqual([
      [['ok'], 'invalid_type'],
    ]);
    expect(toErrorPayload(outputError).error.issues).toEqual(outputError.issues);
  });

  it('checks results from runParsed too, the path SDK-parsed calls take', async () => {
    await expect(lying(undefined).runParsed({})).rejects.toBeInstanceOf(ToolOutputError);
  });

  it('rejects output schemas that are not Zod 4 or cannot be represented', () => {
    const base = { name: 'bad', description: 'd', input: z.object({}), execute: () => null };
    expect(() => defineTool({ ...base, output: { parse: () => null } as never })).toThrow(
      ToolDefinitionError,
    );
    expect(() => defineTool({ ...base, output: z.date() as never })).toThrow(ToolDefinitionError);
  });
});

describe('exports carry the output schema', () => {
  it('MCP: outputSchema for object roots, left out for others', () => {
    expect(toMcpTool(forecast).outputSchema).toEqual(forecastOutputJsonSchema);
    expect(toMcpTool(count)).not.toHaveProperty('outputSchema');
    expect(toMcpTool(getWeather)).not.toHaveProperty('outputSchema');
  });

  it('OpenAI Responses: output_schema for any root; Chat Completions has no such field', () => {
    const responses = toOpenAIResponsesTool(forecast) satisfies OpenAI.Responses.FunctionTool;
    expect(responses.output_schema).toEqual(forecastOutputJsonSchema);
    expect(toOpenAIResponsesTool(count).output_schema).toEqual(count.outputJsonSchema);
    expect(toOpenAIResponsesTool(forecast, { strict: true }).output_schema).toEqual(
      forecastOutputJsonSchema,
    );
    expect(toOpenAIResponsesTool(getWeather)).not.toHaveProperty('output_schema');
    expect(toOpenAIChatTool(forecast).function).not.toHaveProperty('output_schema');
  });

  it('AI SDK: outputSchema converts to JSON Schema in each dialect', () => {
    const exported = toAiSdkTool(forecast);
    const json = exported.outputSchema?.['~standard'].jsonSchema;
    expect(json?.output({ target: 'draft-2020-12' })).toEqual(forecastOutputJsonSchema);
    expect(json?.input({ target: 'draft-07' })).toMatchObject({
      type: 'object',
      required: ['city', 'highs'],
    });
    expect(json?.output({ target: 'openapi-3.0' })).toMatchObject({ type: 'object' });
    expect(toAiSdkTool(getWeather)).not.toHaveProperty('outputSchema');
  });

  it('AI SDK: generateText runs the tool and gets the parsed result', async () => {
    const model = new MockLanguageModelV4({
      doGenerate: [
        {
          content: [
            {
              type: 'tool-call' as const,
              toolCallId: 'call_1',
              toolName: 'forecast',
              input: JSON.stringify({ city: 'Oslo' }),
            },
          ],
          finishReason: { unified: 'tool-calls', raw: 'tool_use' },
          usage: {
            inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 1, text: 1, reasoning: 0 },
          },
          warnings: [],
        },
      ],
    });
    const result = await generateText({
      model,
      tools: { forecast: toAiSdkTool(forecast) },
      prompt: 'Forecast for Oslo',
    });
    expect(result.toolResults.map((part) => part.output)).toEqual([
      { city: 'Oslo', highs: [21, 19] },
    ]);
  });
});

describe('MCP round trip with an output schema', () => {
  it('lists outputSchema and returns structuredContent the client validates', async () => {
    const server = new McpServer({ name: 'once', version: '0.0.0' });
    serveMcpTools(server, [forecast, lying({ ok: 'yes' })]);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'test-client', version: '0.0.0' });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const listed = await client.listTools();
    expect(listed.tools[0]?.outputSchema).toEqual(forecastOutputJsonSchema);

    const result = await client.callTool({ name: 'forecast', arguments: { city: 'Oslo' } });
    const expected = { city: 'Oslo', highs: [21, 19] };
    expect(result).toEqual({
      content: [{ type: 'text', text: JSON.stringify(expected) }],
      structuredContent: expected,
    });

    const failed = await client.callTool({ name: 'lying', arguments: {} });
    expect(failed.isError).toBe(true);
    const [content] = failed.content as { type: 'text'; text: string }[];
    expect(JSON.parse(content?.text ?? '')).toMatchObject({
      error: { code: 'invalid_output', tool: 'lying' },
    });
    await client.close();
  });
});
