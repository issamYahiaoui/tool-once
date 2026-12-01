import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { dispatch, dispatchAll, isDestructive, ToolInputError } from '../../src/index.js';
import {
  anthropicFormat,
  toAnthropicTool,
  toAnthropicTools,
  type AnthropicToolUse,
} from '../../src/anthropic.js';
import { deleteFile, getWeather } from '../fixtures.js';
import { captureRejection, fakeFetch } from '../helpers.js';

const tools = [getWeather, deleteFile];

function messageWithToolUse(blocks: AnthropicToolUse[]) {
  return {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-test',
    content: blocks.map((block) => ({ ...block, caller: { type: 'direct' } })),
    stop_reason: 'tool_use',
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 5 },
  };
}

describe('Anthropic exporter', () => {
  it('exports name, description and input_schema, accepted by the SDK types', () => {
    const exported = toAnthropicTool(getWeather) satisfies Anthropic.Messages.Tool;
    expect(JSON.parse(JSON.stringify(exported))).toEqual({
      name: 'get_weather',
      description: 'Current temperature for a city.',
      input_schema: getWeather.inputJsonSchema,
    });
  });

  it('carries the destructive flag without sending it to the API', () => {
    const [weather, del] = toAnthropicTools(tools);
    expect(isDestructive(del)).toBe(true);
    expect(isDestructive(weather)).toBe(false);
    expect(isDestructive({ ...del })).toBe(true);
    expect(JSON.stringify(del)).not.toContain('destructive');
  });

  it('round-trips through the SDK: export, tool_use, dispatch, tool_result', async () => {
    const calls: AnthropicToolUse[] = [
      { type: 'tool_use', id: 'toolu_1', name: 'get_weather', input: { city: 'Paris' } },
      { type: 'tool_use', id: 'toolu_2', name: 'delete_file', input: { path: '/tmp/x' } },
    ];
    const { fetch, bodies } = fakeFetch(messageWithToolUse(calls), messageWithToolUse([]));
    const client = new Anthropic({ apiKey: 'test', baseURL: 'http://fake.test', fetch });

    const first = await client.messages.create({
      model: 'claude-test',
      max_tokens: 100,
      tools: toAnthropicTools(tools),
      messages: [{ role: 'user', content: 'Weather in Paris, then delete /tmp/x' }],
    });
    expect((bodies[0] as { tools: unknown }).tools).toEqual([
      {
        name: 'get_weather',
        description: getWeather.description,
        input_schema: getWeather.inputJsonSchema,
      },
      {
        name: 'delete_file',
        description: deleteFile.description,
        input_schema: deleteFile.inputJsonSchema,
      },
    ]);

    const toolUses = first.content.filter((block) => block.type === 'tool_use');
    const results = await dispatchAll(tools, anthropicFormat, toolUses);
    expect(results).toEqual([
      {
        type: 'tool_result',
        tool_use_id: 'toolu_1',
        content: JSON.stringify(await getWeather.run({ city: 'Paris' })),
      },
      { type: 'tool_result', tool_use_id: 'toolu_2', content: 'deleted /tmp/x' },
    ]);

    await client.messages.create({
      model: 'claude-test',
      max_tokens: 100,
      messages: [
        { role: 'user', content: 'Weather in Paris' },
        { role: 'assistant', content: first.content },
        { role: 'user', content: results },
      ],
    });
    expect(JSON.stringify(bodies[1])).toContain('"tool_use_id":"toolu_1"');
  });

  it('replies with is_error and the shared payload on invalid input', async () => {
    const result = await dispatch(tools, anthropicFormat, {
      type: 'tool_use',
      id: 'toolu_3',
      name: 'get_weather',
      input: { city: 42 },
    });
    expect(result.is_error).toBe(true);
    expect(JSON.parse(result.content)).toMatchObject({
      error: { code: 'invalid_arguments', tool: 'get_weather', issues: [{ path: ['city'] }] },
    });
  });

  it('throws the typed error when asked to', async () => {
    const error = await captureRejection(
      dispatch(
        tools,
        anthropicFormat,
        { type: 'tool_use', id: 'toolu_4', name: 'get_weather', input: {} },
        { onError: 'throw' },
      ),
    );
    expect(error).toBeInstanceOf(ToolInputError);
  });
});
