import { generateText, type ModelMessage, type ToolSet } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { dispatchAll, isDestructive, ToolInputError } from '../../src/index.js';
import { aiSdkFormat, toAiSdkTool, toAiSdkTools } from '../../src/ai.js';
import { deleteFile, getWeather } from '../fixtures.js';

const tools = [getWeather, deleteFile];
const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

function modelCalling(calls: { id: string; name: string; input: unknown }[]) {
  return new MockLanguageModelV4({
    doGenerate: [
      {
        content: calls.map((call) => ({
          type: 'tool-call' as const,
          toolCallId: call.id,
          toolName: call.name,
          input: JSON.stringify(call.input),
        })),
        finishReason: { unified: 'tool-calls', raw: 'tool_use' },
        usage,
        warnings: [],
      },
    ],
  });
}

describe('Vercel AI SDK exporter', () => {
  it('builds a ToolSet keyed by name, with destructive in metadata', () => {
    const toolSet = toAiSdkTools(tools) satisfies ToolSet;
    expect(Object.keys(toolSet)).toEqual(['get_weather', 'delete_file']);
    expect(toolSet.delete_file?.metadata).toEqual({ destructive: true });
    expect(isDestructive(toolSet.delete_file)).toBe(true);
    expect(isDestructive(toAiSdkTool(getWeather))).toBe(false);
  });

  it('round-trips through generateText: export, tool call, execute, tool result', async () => {
    const model = modelCalling([
      { id: 'call_1', name: 'get_weather', input: { city: 'Paris' } },
      { id: 'call_2', name: 'delete_file', input: { path: '/tmp/x' } },
    ]);
    const result = await generateText({
      model,
      tools: toAiSdkTools(tools),
      prompt: 'Weather in Paris, then delete /tmp/x',
    });

    const sentTools = model.doGenerateCalls[0]?.tools ?? [];
    expect(sentTools.map((tool) => tool.type === 'function' && tool.name)).toEqual([
      'get_weather',
      'delete_file',
    ]);
    const weatherSchema = sentTools[0]?.type === 'function' ? sentTools[0].inputSchema : undefined;
    expect(weatherSchema).toMatchObject({
      type: 'object',
      properties: { city: { type: 'string' } },
      required: ['city'],
    });

    expect(result.toolResults.map((part) => [part.toolCallId, part.output])).toEqual([
      ['call_1', await getWeather.run({ city: 'Paris' })],
      ['call_2', 'deleted /tmp/x'],
    ]);
  });

  it('raises the shared ToolInputError for invalid input', async () => {
    const result = await generateText({
      model: modelCalling([{ id: 'call_1', name: 'get_weather', input: { city: 7 } }]),
      tools: toAiSdkTools(tools),
      prompt: 'Weather',
    });
    const errors = result.content.filter((part) => part.type === 'tool-error');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.error).toBeInstanceOf(ToolInputError);
  });

  it('dispatches tool-call parts into tool-result parts for a tool message', async () => {
    const results = await dispatchAll(tools, aiSdkFormat, [
      { type: 'tool-call', toolCallId: 'c1', toolName: 'get_weather', input: { city: 'Oslo' } },
      { type: 'tool-call', toolCallId: 'c2', toolName: 'delete_file', input: { path: '/a' } },
      { type: 'tool-call', toolCallId: 'c3', toolName: 'get_weather', input: {} },
    ]);
    const message = { role: 'tool', content: results } satisfies ModelMessage;
    expect(message.content.map((part) => part.output.type)).toEqual(['json', 'text', 'error-json']);
    expect(results[0]?.output).toEqual({
      type: 'json',
      value: await getWeather.run({ city: 'Oslo' }),
    });
    expect(results[2]?.output.value).toMatchObject({ error: { code: 'invalid_arguments' } });
  });
});
