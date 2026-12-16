import OpenAI from 'openai';
import { beforeAll, describe, expect, it } from 'vitest';
import { dispatch, dispatchAll } from '../../src/index.js';
import {
  openAIChatStrictFormat,
  openAIResponsesFormat,
  toOpenAIChatTools,
  toOpenAIResponsesTools,
} from '../../src/openai.js';
import { deleteFile, getWeather } from '../fixtures.js';
import { live, PROMPT } from './env.js';

const tools = [getWeather, deleteFile];

describe.skipIf(!live.openai.enabled)('live: OpenAI Chat Completions, strict mode', () => {
  let client: OpenAI;
  const { model } = live.openai;
  const exported = toOpenAIChatTools(tools, { strict: true });
  let message: OpenAI.Chat.ChatCompletionMessage;
  let calls: OpenAI.Chat.ChatCompletionMessageFunctionToolCall[];

  beforeAll(async () => {
    // Constructed here, not at collection time: without a key the constructor throws.
    client = new OpenAI();
    const completion = await client.chat.completions.create({
      model,
      tools: exported,
      tool_choice: { type: 'function', function: { name: 'get_weather' } },
      parallel_tool_calls: false,
      messages: [{ role: 'user', content: PROMPT }],
    });
    const first = completion.choices[0]?.message;
    if (!first) throw new Error('no message');
    message = first;
    calls = (first.tool_calls ?? []).filter((call) => call.type === 'function');
  });

  it('accepts the strict schema and returns a call that dispatches', async () => {
    expect(calls.map((call) => call.function.name)).toEqual(['get_weather']);
    const replies = await dispatchAll(tools, openAIChatStrictFormat, calls);
    expect(replies[0]?.content).toMatch(/paris/i);
    expect(replies[0]?.content).not.toContain('"error"');

    const second = await client.chat.completions.create({
      model,
      tools: exported,
      messages: [{ role: 'user', content: PROMPT }, message, ...replies],
    });
    expect(second.choices[0]?.message.content).toBeTruthy();
  });

  it('accepts the shared error body as a tool message', async () => {
    const [call] = calls;
    if (!call) throw new Error('no tool call');
    const reply = await dispatch(tools, openAIChatStrictFormat, {
      ...call,
      function: { name: call.function.name, arguments: '{"city":42}' },
    });
    expect(JSON.parse(reply.content)).toMatchObject({ error: { code: 'invalid_arguments' } });

    const second = await client.chat.completions.create({
      model,
      tools: exported,
      messages: [{ role: 'user', content: PROMPT }, message, reply],
    });
    expect(second.choices[0]?.finish_reason).toBeTruthy();
  });
});

describe.skipIf(!live.openai.enabled)('live: OpenAI Responses API', () => {
  let client: OpenAI;
  const { model } = live.openai;
  const exported = toOpenAIResponsesTools(tools);
  let first: OpenAI.Responses.Response;
  let calls: OpenAI.Responses.ResponseFunctionToolCall[];

  beforeAll(async () => {
    // Constructed here, not at collection time: without a key the constructor throws.
    client = new OpenAI();
    first = await client.responses.create({
      model,
      tools: exported,
      tool_choice: { type: 'function', name: 'get_weather' },
      parallel_tool_calls: false,
      input: PROMPT,
    });
    calls = first.output.filter((item) => item.type === 'function_call');
  });

  it('accepts the exported tools and returns a call that dispatches', async () => {
    expect(calls.map((call) => call.name)).toEqual(['get_weather']);
    const outputs = await dispatchAll(tools, openAIResponsesFormat, calls);
    expect(outputs[0]?.output).toMatch(/paris/i);
    expect(outputs[0]?.output).not.toContain('"error"');

    const second = await client.responses.create({
      model,
      tools: exported,
      previous_response_id: first.id,
      input: outputs,
    });
    expect(second.output_text).toBeTruthy();
  });

  it('accepts the shared error body as a function_call_output', async () => {
    const [call] = calls;
    if (!call) throw new Error('no function_call');
    const output = await dispatch(tools, openAIResponsesFormat, { ...call, arguments: '{}' });
    expect(JSON.parse(output.output)).toMatchObject({ error: { code: 'invalid_arguments' } });

    const second = await client.responses.create({
      model,
      tools: exported,
      previous_response_id: first.id,
      input: [output],
    });
    expect(second.status).toBe('completed');
  });
});
