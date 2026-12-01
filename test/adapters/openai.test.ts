import OpenAI from 'openai';
import { describe, expect, it } from 'vitest';
import { dispatch, dispatchAll, isDestructive } from '../../src/index.js';
import {
  openAIChatFormat,
  openAIResponsesFormat,
  toOpenAIChatTool,
  toOpenAIChatTools,
  toOpenAIResponsesTool,
  toOpenAIResponsesTools,
} from '../../src/openai.js';
import { deleteFile, getWeather } from '../fixtures.js';
import { fakeFetch } from '../helpers.js';

const tools = [getWeather, deleteFile];

function chatCompletion(toolCalls: { id: string; name: string; arguments: string }[]) {
  return {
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
          tool_calls: toolCalls.map(({ id, name, arguments: args }) => ({
            id,
            type: 'function',
            function: { name, arguments: args },
          })),
        },
      },
    ],
  };
}

function response(calls: { call_id: string; name: string; arguments: string }[]) {
  return {
    id: 'resp_1',
    object: 'response',
    created_at: 0,
    status: 'completed',
    model: 'gpt-test',
    output: calls.map((call, index) => ({
      type: 'function_call',
      id: `fc_${String(index)}`,
      status: 'completed',
      ...call,
    })),
    parallel_tool_calls: true,
    tool_choice: 'auto',
    tools: [],
  };
}

describe('OpenAI Chat Completions exporter', () => {
  it('exports a function tool accepted by the SDK types', () => {
    const exported = toOpenAIChatTool(getWeather) satisfies OpenAI.Chat.ChatCompletionFunctionTool;
    expect(JSON.parse(JSON.stringify(exported))).toEqual({
      type: 'function',
      function: {
        name: 'get_weather',
        description: getWeather.description,
        parameters: getWeather.inputJsonSchema,
        strict: false,
      },
    });
    expect(isDestructive(toOpenAIChatTool(deleteFile))).toBe(true);
  });

  it('round-trips through the SDK: export, tool_calls, dispatch, tool messages', async () => {
    const { fetch, bodies } = fakeFetch(
      chatCompletion([
        { id: 'call_1', name: 'get_weather', arguments: '{"city":"Paris","unit":"fahrenheit"}' },
        { id: 'call_2', name: 'delete_file', arguments: '{"path":"/tmp/x"}' },
      ]),
      chatCompletion([]),
    );
    const client = new OpenAI({ apiKey: 'test', baseURL: 'http://fake.test/v1', fetch });

    const completion = await client.chat.completions.create({
      model: 'gpt-test',
      tools: toOpenAIChatTools(tools),
      messages: [{ role: 'user', content: 'Weather in Paris, then delete /tmp/x' }],
    });
    expect((bodies[0] as { tools: unknown[] }).tools).toHaveLength(2);

    const message = completion.choices[0]?.message;
    if (!message) throw new Error('no message');
    const toolCalls = (message.tool_calls ?? []).filter((call) => call.type === 'function');
    const replies = await dispatchAll(tools, openAIChatFormat, toolCalls);
    expect(replies).toEqual([
      {
        role: 'tool',
        tool_call_id: 'call_1',
        content: JSON.stringify(await getWeather.run({ city: 'Paris', unit: 'fahrenheit' })),
      },
      { role: 'tool', tool_call_id: 'call_2', content: 'deleted /tmp/x' },
    ]);

    await client.chat.completions.create({
      model: 'gpt-test',
      messages: [{ role: 'user', content: 'Weather in Paris' }, message, ...replies],
    });
    expect(JSON.stringify(bodies[1])).toContain('"tool_call_id":"call_2"');
  });

  it('turns malformed JSON arguments into invalid_arguments', async () => {
    const reply = await dispatch(tools, openAIChatFormat, {
      id: 'call_3',
      type: 'function',
      function: { name: 'get_weather', arguments: '{"city":' },
    });
    expect(JSON.parse(reply.content)).toMatchObject({
      error: { code: 'invalid_arguments', issues: [{ path: [], code: 'invalid_json' }] },
    });
  });

  it('treats empty arguments as an empty object', async () => {
    const reply = await dispatch(tools, openAIChatFormat, {
      id: 'call_4',
      type: 'function',
      function: { name: 'get_weather', arguments: '' },
    });
    expect(JSON.parse(reply.content)).toMatchObject({
      error: { code: 'invalid_arguments', issues: [{ path: ['city'] }] },
    });
  });
});

describe('OpenAI Responses exporter', () => {
  it('exports a function tool accepted by the SDK types', () => {
    const exported = toOpenAIResponsesTool(getWeather) satisfies OpenAI.Responses.FunctionTool;
    expect(JSON.parse(JSON.stringify(exported))).toEqual({
      type: 'function',
      name: 'get_weather',
      description: getWeather.description,
      parameters: getWeather.inputJsonSchema,
      strict: false,
    });
  });

  it('round-trips through the SDK: export, function_call, dispatch, function_call_output', async () => {
    const { fetch, bodies } = fakeFetch(
      response([{ call_id: 'call_1', name: 'get_weather', arguments: '{"city":"Paris"}' }]),
      response([]),
    );
    const client = new OpenAI({ apiKey: 'test', baseURL: 'http://fake.test/v1', fetch });

    const first = await client.responses.create({
      model: 'gpt-test',
      tools: toOpenAIResponsesTools(tools),
      input: 'Weather in Paris',
    });
    expect((bodies[0] as { tools: { name: string }[] }).tools.map((t) => t.name)).toEqual([
      'get_weather',
      'delete_file',
    ]);

    const calls = first.output.filter((item) => item.type === 'function_call');
    const outputs = await dispatchAll(tools, openAIResponsesFormat, calls);
    expect(outputs).toEqual([
      {
        type: 'function_call_output',
        call_id: 'call_1',
        output: JSON.stringify(await getWeather.run({ city: 'Paris' })),
      },
    ]);

    await client.responses.create({ model: 'gpt-test', input: [...calls, ...outputs] });
    expect(JSON.stringify(bodies[1])).toContain('"type":"function_call_output"');
  });
});
