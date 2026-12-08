import OpenAI from 'openai';
import * as z from 'zod';
import { describe, expect, it } from 'vitest';
import {
  defineTool,
  dispatch,
  dispatchAll,
  inspect,
  ToolDefinitionError,
} from '../../src/index.js';
import {
  openAIChatFormat,
  openAIChatStrictFormat,
  openAIResponsesStrictFormat,
  toOpenAIChatTool,
  toOpenAIChatTools,
  toOpenAIResponsesTool,
  toOpenAIResponsesTools,
} from '../../src/openai.js';
import { deleteFile, getWeather } from '../fixtures.js';
import { fakeFetch } from '../helpers.js';

/** Echoes its parsed arguments, so a test sees exactly what `execute` received. */
const searchOrders = defineTool({
  name: 'search_orders',
  description: 'Search orders.',
  input: z.object({
    query: z.string().describe('Free text'),
    limit: z.number().int().max(50).default(10),
    status: z.enum(['open', 'closed']).optional(),
    note: z.string().nullable().optional(),
    customer: z.object({
      id: z.string(),
      region: z.string().optional(),
    }),
    tags: z.array(z.object({ name: z.string(), weight: z.number().optional() })).optional(),
  }),
  execute: (args) => args,
});

const strictSearchSchema = {
  type: 'object',
  properties: {
    query: { type: 'string', description: 'Free text' },
    limit: { type: ['integer', 'null'], maximum: 50, default: 10 },
    status: { type: ['string', 'null'], enum: ['open', 'closed', null] },
    note: { type: ['string', 'null'] },
    customer: {
      type: 'object',
      properties: { id: { type: 'string' }, region: { type: ['string', 'null'] } },
      required: ['id', 'region'],
      additionalProperties: false,
    },
    tags: {
      type: ['array', 'null'],
      items: {
        type: 'object',
        properties: { name: { type: 'string' }, weight: { type: ['number', 'null'] } },
        required: ['name', 'weight'],
        additionalProperties: false,
      },
    },
  },
  required: ['query', 'limit', 'status', 'note', 'customer', 'tags'],
  additionalProperties: false,
};

function chatCall(name: string, args: unknown) {
  return {
    id: 'call_1',
    type: 'function' as const,
    function: { name, arguments: JSON.stringify(args) },
  };
}

describe('OpenAI strict-mode export', () => {
  it('requires every property, makes optionals nullable and closes every object', () => {
    const exported = toOpenAIChatTool(searchOrders, { strict: true });
    expect(exported.function.strict).toBe(true);
    expect(exported.function.parameters).toMatchObject(strictSearchSchema);
    const { limit } = exported.function.parameters.properties ?? {};
    expect(limit).toMatchObject({ default: 10 });
  });

  it('emits the same schema for the Responses API, accepted by the SDK types', () => {
    const chat = toOpenAIChatTool(searchOrders, {
      strict: true,
    }) satisfies OpenAI.Chat.ChatCompletionFunctionTool;
    const responses = toOpenAIResponsesTool(searchOrders, {
      strict: true,
    }) satisfies OpenAI.Responses.FunctionTool;
    expect(responses.strict).toBe(true);
    expect(responses.parameters).toEqual(chat.function.parameters);
  });

  it('leaves the default export and the tool itself unchanged', () => {
    expect(toOpenAIChatTool(searchOrders).function).toMatchObject({
      strict: false,
      parameters: searchOrders.inputJsonSchema,
    });
    expect(searchOrders.inputJsonSchema.required).toEqual(['query', 'customer']);
    expect(
      toOpenAIChatTools([getWeather, deleteFile], { strict: true }).map((t) => t.function.strict),
    ).toEqual([true, true]);
    expect(toOpenAIResponsesTools([getWeather], { strict: true })[0]?.strict).toBe(true);
  });

  it('handles recursive schemas and discriminated unions', () => {
    const Category = z.object({
      name: z.string(),
      get children(): z.ZodOptional<z.ZodArray<typeof Category>> {
        return z.array(Category).optional();
      },
    });
    const tool = defineTool({
      name: 'file_tree',
      description: 'Store a tree.',
      input: z.object({
        root: Category,
        shape: z.discriminatedUnion('kind', [
          z.object({ kind: z.literal('circle'), radius: z.number() }),
          z.object({ kind: z.literal('square'), side: z.number().optional() }),
        ]),
      }),
      execute: (args) => args,
    });
    const { parameters } = toOpenAIChatTool(tool, { strict: true }).function;
    const json = JSON.stringify(parameters);
    expect(json).not.toContain('oneOf');
    const defs = Object.values((parameters.$defs ?? {}) as Record<string, unknown>);
    expect(defs[0]).toMatchObject({
      additionalProperties: false,
      required: ['name', 'children'],
      properties: { children: { type: ['array', 'null'] } },
    });
    const shape = parameters.properties?.shape as { anyOf: unknown[] };
    expect(shape.anyOf[1]).toMatchObject({
      required: ['kind', 'side'],
      additionalProperties: false,
      properties: { side: { type: ['number', 'null'] } },
    });
  });

  it.each([
    ['a record', z.object({ scores: z.record(z.string(), z.number()) }), 'propertyNames'],
    ['an open object', z.looseObject({ id: z.string() }), 'extra keys'],
    ['a catchall', z.object({ id: z.string() }).catchall(z.string()), 'extra keys'],
    ['a tuple', z.object({ point: z.tuple([z.number(), z.number()]) }), 'prefixItems'],
  ])('throws ToolDefinitionError for %s', (_label, input, reason) => {
    const tool = defineTool({ name: 'bad', description: 'Bad.', input, execute: () => null });
    const exportIt = () => toOpenAIResponsesTool(tool, { strict: true });
    expect(exportIt).toThrow(ToolDefinitionError);
    expect(exportIt).toThrow(reason);
    expect(() => toOpenAIResponsesTool(tool)).not.toThrow();
  });
});

describe('dispatching strict-mode calls', () => {
  const strictArgs = {
    query: 'late',
    limit: null,
    status: null,
    note: null,
    customer: { id: 'c1', region: null },
    tags: [
      { name: 'vip', weight: null },
      { name: 'eu', weight: 2 },
    ],
  };

  it('reads null as a left-out field, so defaults apply and nullable fields keep null', async () => {
    const reply = await dispatch(
      [searchOrders],
      openAIChatStrictFormat,
      chatCall('search_orders', strictArgs),
    );
    expect(JSON.parse(reply.content)).toEqual({
      query: 'late',
      limit: 10,
      note: null,
      customer: { id: 'c1' },
      tags: [{ name: 'vip' }, { name: 'eu', weight: 2 }],
    });
  });

  it('maps nulls inside recursive definitions and union branches', async () => {
    const Node = z.object({
      label: z.string(),
      get next(): z.ZodOptional<typeof Node> {
        return Node.optional();
      },
    });
    const tool = defineTool({
      name: 'walk',
      description: 'Walk.',
      input: z.object({
        head: Node,
        pick: z.discriminatedUnion('kind', [
          z.object({ kind: z.literal('a'), size: z.number().optional() }),
          z.object({ kind: z.literal('b'), size: z.string().nullable() }),
        ]),
      }),
      execute: (args) => args,
    });
    const args = {
      head: { label: 'x', next: { label: 'y', next: null } },
      pick: { kind: 'a', size: null },
    };
    const reply = await dispatch([tool], openAIChatStrictFormat, chatCall('walk', args));
    expect(JSON.parse(reply.content)).toEqual({
      head: { label: 'x', next: { label: 'y' } },
      pick: { kind: 'a' },
    });
    const other = await dispatch(
      [tool],
      openAIChatStrictFormat,
      chatCall('walk', { head: { label: 'x', next: null }, pick: { kind: 'b', size: null } }),
    );
    expect(JSON.parse(other.content)).toEqual({
      head: { label: 'x' },
      pick: { kind: 'b', size: null },
    });
  });

  it('still rejects null for a required field with the shared error', async () => {
    const reply = await dispatch(
      [searchOrders],
      openAIChatStrictFormat,
      chatCall('search_orders', { ...strictArgs, query: null }),
    );
    expect(JSON.parse(reply.content)).toMatchObject({
      error: { code: 'invalid_arguments', issues: [{ path: ['query'] }] },
    });
  });

  it('shows the normalized arguments to inspect and beforeRun', async () => {
    const call = chatCall('search_orders', strictArgs);
    expect(inspect([searchOrders], openAIChatStrictFormat, call).args).toMatchObject({
      customer: { id: 'c1' },
    });
    const seen: unknown[] = [];
    await dispatch([searchOrders], openAIChatStrictFormat, call, {
      beforeRun: (inspected) => {
        seen.push(inspected.args);
        return true;
      },
    });
    expect(seen[0]).not.toHaveProperty('status');
  });

  it('keeps the default format exact: null for an optional field is invalid there', async () => {
    const reply = await dispatch(
      [searchOrders],
      openAIChatFormat,
      chatCall('search_orders', strictArgs),
    );
    expect(JSON.parse(reply.content)).toMatchObject({ error: { code: 'invalid_arguments' } });
  });

  it('round-trips through the SDK with strict tools on both APIs', async () => {
    const strictWeather = { city: 'Paris', unit: null };
    const { fetch, bodies } = fakeFetch(
      {
        id: 'chatcmpl_1',
        object: 'chat.completion',
        created: 0,
        model: 'gpt-test',
        choices: [
          {
            index: 0,
            finish_reason: 'tool_calls',
            logprobs: null,
            message: {
              role: 'assistant',
              content: null,
              refusal: null,
              tool_calls: [chatCall('get_weather', strictWeather)],
            },
          },
        ],
      },
      {
        id: 'resp_1',
        object: 'response',
        created_at: 0,
        status: 'completed',
        model: 'gpt-test',
        output: [
          {
            type: 'function_call',
            id: 'fc_0',
            status: 'completed',
            call_id: 'call_2',
            name: 'get_weather',
            arguments: JSON.stringify(strictWeather),
          },
        ],
        parallel_tool_calls: true,
        tool_choice: 'auto',
        tools: [],
      },
    );
    const client = new OpenAI({ apiKey: 'test', baseURL: 'http://fake.test/v1', fetch });
    const expected = JSON.stringify(await getWeather.run({ city: 'Paris' }));

    const completion = await client.chat.completions.create({
      model: 'gpt-test',
      tools: toOpenAIChatTools([getWeather], { strict: true }),
      messages: [{ role: 'user', content: 'Weather in Paris' }],
    });
    expect(JSON.stringify(bodies[0])).toContain('"strict":true');
    const toolCalls = (completion.choices[0]?.message.tool_calls ?? []).filter(
      (c) => c.type === 'function',
    );
    const replies = await dispatchAll([getWeather], openAIChatStrictFormat, toolCalls);
    expect(replies[0]?.content).toBe(expected);

    const response = await client.responses.create({
      model: 'gpt-test',
      tools: toOpenAIResponsesTools([getWeather], { strict: true }),
      input: 'Weather in Paris',
    });
    expect(
      (bodies[1] as { tools: { parameters: { required: string[] } }[] }).tools[0]?.parameters
        .required,
    ).toEqual(['city', 'unit']);
    const calls = response.output.filter((item) => item.type === 'function_call');
    const outputs = await dispatchAll([getWeather], openAIResponsesStrictFormat, calls);
    expect(outputs[0]?.output).toBe(expected);
  });
});
