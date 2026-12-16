import Anthropic from '@anthropic-ai/sdk';
import { beforeAll, describe, expect, it } from 'vitest';
import { dispatch, dispatchAll } from '../../src/index.js';
import { anthropicFormat, toAnthropicTools } from '../../src/anthropic.js';
import { deleteFile, getWeather } from '../fixtures.js';
import { live, PROMPT } from './env.js';

const tools = [getWeather, deleteFile];

describe.skipIf(!live.anthropic.enabled)('live: Anthropic Messages API', () => {
  let client: Anthropic;
  const { model } = live.anthropic;
  let first: Anthropic.Messages.Message;
  let toolUses: Anthropic.Messages.ToolUseBlock[];

  beforeAll(async () => {
    client = new Anthropic();
    first = await client.messages.create({
      model,
      max_tokens: 512,
      tools: toAnthropicTools(tools),
      tool_choice: { type: 'tool', name: 'get_weather', disable_parallel_tool_use: true },
      messages: [{ role: 'user', content: PROMPT }],
    });
    toolUses = first.content.filter((block) => block.type === 'tool_use');
  });

  it('accepts the exported tools and returns a call that dispatches', async () => {
    expect(toolUses.map((block) => block.name)).toEqual(['get_weather']);
    const results = await dispatchAll(tools, anthropicFormat, toolUses);
    expect(results[0]?.is_error).toBeUndefined();
    expect(results[0]?.content).toMatch(/paris/i);

    const second = await client.messages.create({
      model,
      max_tokens: 512,
      tools: toAnthropicTools(tools),
      messages: [
        { role: 'user', content: PROMPT },
        { role: 'assistant', content: first.content },
        { role: 'user', content: results },
      ],
    });
    expect(second.content.some((block) => block.type === 'text')).toBe(true);
  });

  it('accepts the shared error body as a tool_result', async () => {
    const [toolUse] = toolUses;
    if (!toolUse) throw new Error('no tool_use block');
    const result = await dispatch(tools, anthropicFormat, { ...toolUse, input: { city: 42 } });
    expect(result.is_error).toBe(true);
    expect(JSON.parse(result.content)).toMatchObject({ error: { code: 'invalid_arguments' } });

    const second = await client.messages.create({
      model,
      max_tokens: 512,
      tools: toAnthropicTools(tools),
      messages: [
        { role: 'user', content: PROMPT },
        { role: 'assistant', content: first.content },
        { role: 'user', content: [result] },
      ],
    });
    expect(second.stop_reason).not.toBeNull();
  });
});
