import {
  GoogleGenAI,
  Type,
  type Content,
  type FunctionCall,
  type FunctionDeclaration,
  type Schema,
  type Tool as GeminiSdkTool,
} from '@google/genai';
import * as z from 'zod';
import { describe, expect, it } from 'vitest';
import {
  defineTool,
  dispatch,
  dispatchAll,
  isDestructive,
  ToolDefinitionError,
} from '../../src/index.js';
import {
  geminiFormat,
  toGeminiFunctionDeclaration,
  toGeminiFunctionDeclarations,
  toGeminiTool,
  type GeminiFunctionCall,
} from '../../src/gemini.js';
import { deleteFile, getWeather } from '../fixtures.js';
import { captureRejection, fakeFetch } from '../helpers.js';

const tools = [getWeather, deleteFile];

function responseWithCalls(calls: FunctionCall[]) {
  return {
    candidates: [
      {
        content: { role: 'model', parts: calls.map((functionCall) => ({ functionCall })) },
        finishReason: 'STOP',
        index: 0,
      },
    ],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
    modelVersion: 'gemini-test',
  };
}

function definitionError(build: () => unknown): ToolDefinitionError {
  try {
    build();
  } catch (error) {
    expect(error).toBeInstanceOf(ToolDefinitionError);
    return error as ToolDefinitionError;
  }
  throw new Error('expected a ToolDefinitionError');
}

const weatherParameters = {
  type: 'OBJECT',
  properties: {
    city: { type: 'STRING', minLength: '1', description: 'City name, e.g. "Paris"' },
    unit: { type: 'STRING', enum: ['celsius', 'fahrenheit'], default: 'celsius' },
  },
  required: ['city'],
};

describe('Gemini exporter', () => {
  it('exports the Gemini Schema subset, accepted by the SDK types', () => {
    const exported = toGeminiFunctionDeclaration(getWeather) satisfies FunctionDeclaration;
    expect(exported.parameters?.type).toBe(Type.OBJECT);
    expect(exported.parameters satisfies Schema | undefined).toBeDefined();
    expect(JSON.parse(JSON.stringify(exported))).toEqual({
      name: 'get_weather',
      description: 'Current temperature for a city.',
      parameters: weatherParameters,
    });
  });

  it('converts nested objects, arrays, nullable fields and unions', () => {
    const tool = defineTool({
      name: 'plan_trip',
      description: 'Plans a trip.',
      input: z.object({
        stops: z.array(z.object({ city: z.string(), nights: z.number().int().min(1) })).max(5),
        note: z.string().nullable(),
        budget: z.union([z.number(), z.string()]).optional(),
      }),
      execute: () => 'ok',
    });
    const { parameters } = toGeminiFunctionDeclaration(tool);
    expect(parameters).toEqual({
      type: 'OBJECT',
      properties: {
        stops: {
          type: 'ARRAY',
          maxItems: '5',
          items: {
            type: 'OBJECT',
            properties: {
              city: { type: 'STRING' },
              nights: { type: 'INTEGER', minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
            },
            required: ['city', 'nights'],
          },
        },
        note: { type: 'STRING', nullable: true },
        budget: { anyOf: [{ type: 'NUMBER' }, { type: 'STRING' }] },
      },
      required: ['stops', 'note'],
    });
  });

  it('rejects keywords outside the Gemini subset at export, naming where', () => {
    const positive = defineTool({
      name: 'repeat',
      description: 'Repeats.',
      input: z.object({ times: z.number().positive() }),
      execute: () => 'ok',
    });
    expect(definitionError(() => toGeminiFunctionDeclaration(positive)).message).toMatch(
      /unsupported keyword "exclusiveMinimum" at "times"/,
    );

    const map = defineTool({
      name: 'tag',
      description: 'Tags.',
      input: z.object({ labels: z.record(z.string(), z.string()) }),
      execute: () => 'ok',
    });
    expect(definitionError(() => toGeminiFunctionDeclaration(map)).message).toMatch(
      /additionalProperties.*at "labels"/,
    );

    const numbers = defineTool({
      name: 'pick',
      description: 'Picks.',
      input: z.object({ level: z.literal(3) }),
      execute: () => 'ok',
    });
    expect(definitionError(() => toGeminiFunctionDeclaration(numbers)).message).toMatch(
      /only string enums/,
    );

    const even = defineTool({
      name: 'even',
      description: 'Even numbers.',
      input: z.object({ n: z.number().multipleOf(2) }),
      execute: () => 'ok',
    });
    expect(definitionError(() => toGeminiFunctionDeclaration(even)).message).toMatch(
      /"multipleOf" at "n"/,
    );
  });

  it('accepts a closed object, which Gemini objects already are', () => {
    const tool = defineTool({
      name: 'closed',
      description: 'Closed.',
      input: z.strictObject({ a: z.string() }),
      execute: () => 'ok',
    });
    expect(toGeminiFunctionDeclaration(tool).parameters).toEqual({
      type: 'OBJECT',
      properties: { a: { type: 'STRING' } },
      required: ['a'],
    });
  });

  it('rejects names Gemini does not accept', () => {
    const digit = defineTool({
      name: '1st',
      description: 'Starts with a digit.',
      input: z.object({}),
      execute: () => 'ok',
    });
    expect(definitionError(() => toGeminiFunctionDeclaration(digit)).message).toMatch(
      /start with a letter or underscore/,
    );
    const param = defineTool({
      name: 'odd_param',
      description: 'Odd parameter name.',
      input: z.object({ 'file-name': z.string() }),
      execute: () => 'ok',
    });
    expect(definitionError(() => toGeminiFunctionDeclaration(param)).message).toMatch(
      /parameter "file-name"/,
    );
  });

  it('sends full JSON Schema with { schema: "json-schema" }, unsupported keywords included', () => {
    const tool = defineTool({
      name: 'repeat',
      description: 'Repeats.',
      input: z.object({ times: z.number().positive() }),
      output: z.object({ text: z.string() }),
      execute: () => ({ text: 'ok' }),
    });
    const exported = toGeminiFunctionDeclaration(tool, {
      schema: 'json-schema',
    }) satisfies FunctionDeclaration;
    expect(JSON.parse(JSON.stringify(exported))).toEqual({
      name: 'repeat',
      description: 'Repeats.',
      parametersJsonSchema: tool.inputJsonSchema,
      responseJsonSchema: tool.outputJsonSchema,
    });
  });

  it('carries the output schema as response', () => {
    const tool = defineTool({
      name: 'forecast',
      description: 'Forecast.',
      input: z.object({ city: z.string() }),
      output: z.object({ highs: z.array(z.number()) }),
      execute: () => ({ highs: [21] }),
    });
    expect(toGeminiFunctionDeclaration(tool).response).toEqual({
      type: 'OBJECT',
      properties: { highs: { type: 'ARRAY', items: { type: 'NUMBER' } } },
      required: ['highs'],
    });
  });

  it('carries the destructive flag without sending it to the API', () => {
    const tool = toGeminiTool(tools) satisfies GeminiSdkTool;
    const [weather, del] = tool.functionDeclarations;
    expect(isDestructive(del)).toBe(true);
    expect(isDestructive(weather)).toBe(false);
    expect(JSON.stringify(tool)).not.toContain('destructive');
  });

  it('round-trips through the SDK: export, functionCall, dispatch, functionResponse', async () => {
    const calls: FunctionCall[] = [
      { id: 'call_1', name: 'get_weather', args: { city: 'Paris' } },
      { id: 'call_2', name: 'delete_file', args: { path: 42 } },
    ];
    const { fetch, bodies } = fakeFetch(responseWithCalls(calls), responseWithCalls([]));
    const client = new GoogleGenAI({
      apiKey: 'test',
      httpOptions: { baseUrl: 'http://fake.test', fetch },
    });
    const contents: Content[] = [{ role: 'user', parts: [{ text: 'Weather in Paris?' }] }];
    const config = { tools: [toGeminiTool(tools)] };

    const first = await client.models.generateContent({ model: 'gemini-test', contents, config });
    expect((bodies[0] as { tools: unknown }).tools).toEqual([
      {
        functionDeclarations: [
          {
            name: 'get_weather',
            description: getWeather.description,
            parameters: weatherParameters,
          },
          {
            name: 'delete_file',
            description: deleteFile.description,
            parameters: {
              type: 'OBJECT',
              properties: { path: { type: 'STRING' } },
              required: ['path'],
            },
          },
        ],
      },
    ]);

    const replies = await dispatchAll(tools, geminiFormat, first.functionCalls ?? []);
    expect(replies).toEqual([
      {
        id: 'call_1',
        name: 'get_weather',
        response: { output: { city: 'Paris', unit: 'celsius', temperature: 21 } },
      },
      {
        id: 'call_2',
        name: 'delete_file',
        response: {
          error: {
            code: 'invalid_arguments',
            tool: 'delete_file',
            message: expect.stringContaining('path') as string,
            issues: [expect.objectContaining({ path: ['path'] }) as unknown],
          },
        },
      },
    ]);

    await client.models.generateContent({
      model: 'gemini-test',
      contents: [
        ...contents,
        first.candidates?.[0]?.content ?? {},
        {
          role: 'user',
          parts: replies.map((functionResponse) => ({ functionResponse })),
        },
      ],
      config,
    });
    expect(JSON.stringify(bodies[1])).toContain('"functionResponse":{"id":"call_1"');
  });

  it('replies to a call without an id, and to an unknown tool', async () => {
    const call: GeminiFunctionCall = { name: 'nope', args: {} };
    const reply = await dispatch(tools, geminiFormat, call);
    expect(reply).toEqual({
      name: 'nope',
      response: {
        error: expect.objectContaining({ code: 'unknown_tool', tool: 'nope' }) as unknown,
      },
    });
    const noArgs = await dispatch(tools, geminiFormat, { name: 'get_weather' });
    expect(noArgs.response).toMatchObject({ error: { code: 'invalid_arguments' } });
  });

  it('wraps a string result as output, and exports several tools at once', async () => {
    const reply = await dispatch(tools, geminiFormat, {
      id: 'c',
      name: 'delete_file',
      args: { path: '/tmp/x' },
    });
    expect(reply.response).toEqual({ output: 'deleted /tmp/x' });
    expect(toGeminiFunctionDeclarations(tools).map((d) => d.name)).toEqual([
      'get_weather',
      'delete_file',
    ]);
  });

  it('throws the typed error when asked to', async () => {
    const error = await captureRejection(
      dispatch(tools, geminiFormat, { name: 'get_weather', args: {} }, { onError: 'throw' }),
    );
    expect(error).toMatchObject({ code: 'invalid_arguments' });
  });
});
