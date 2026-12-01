import { AIMessage, ToolMessage } from '@langchain/core/messages';
import { ToolInputParsingException } from '@langchain/core/tools';
import { describe, expect, it } from 'vitest';
import { dispatchAll, isDestructive } from '../../src/index.js';
import { langChainFormat, toLangChainTool, toLangChainTools } from '../../src/langchain.js';
import { deleteFile, getWeather } from '../fixtures.js';
import { captureRejection } from '../helpers.js';

const tools = [getWeather, deleteFile];

describe('LangChain exporter', () => {
  it('builds structured tools with name, description, schema and destructive metadata', () => {
    const [weather, del] = toLangChainTools(tools);
    expect(weather?.name).toBe('get_weather');
    expect(weather?.description).toBe(getWeather.description);
    expect(weather?.schema).toBe(getWeather.input);
    expect(del?.metadata).toEqual({ destructive: true });
    expect(isDestructive(del)).toBe(true);
  });

  it('round-trips: AIMessage tool_calls, tool.invoke, ToolMessage', async () => {
    const message = new AIMessage({
      content: '',
      tool_calls: [
        { id: 'call_1', name: 'get_weather', args: { city: 'Paris' }, type: 'tool_call' },
        { id: 'call_2', name: 'delete_file', args: { path: '/tmp/x' }, type: 'tool_call' },
      ],
    });
    const byName = new Map(toLangChainTools(tools).map((tool) => [tool.name, tool]));
    const invoked: unknown[] = [];
    for (const call of message.tool_calls ?? []) {
      invoked.push(await byName.get(call.name)?.invoke(call));
    }
    const expected = JSON.stringify(await getWeather.run({ city: 'Paris' }));
    expect(invoked[0]).toBeInstanceOf(ToolMessage);
    expect((invoked[0] as ToolMessage).content).toBe(expected);
    expect((invoked[0] as ToolMessage).tool_call_id).toBe('call_1');
    expect((invoked[1] as ToolMessage).content).toBe('deleted /tmp/x');

    const dispatched = await dispatchAll(tools, langChainFormat, message.tool_calls ?? []);
    expect(dispatched.map((reply) => [reply.tool_call_id, reply.content, reply.status])).toEqual([
      ['call_1', expected, 'success'],
      ['call_2', 'deleted /tmp/x', 'success'],
    ]);
  });

  it('dispatch replies with an error ToolMessage carrying the shared payload', async () => {
    const [reply] = await dispatchAll(tools, langChainFormat, [
      { id: 'call_3', name: 'get_weather', args: { city: '' } },
    ]);
    expect(reply?.status).toBe('error');
    expect(JSON.parse(reply?.text ?? '')).toMatchObject({
      error: { code: 'invalid_arguments', tool: 'get_weather' },
    });
  });

  it('LangChain itself rejects invalid args before the tool runs', async () => {
    const error = await captureRejection(toLangChainTool(getWeather).invoke({ city: 3 }));
    expect(error).toBeInstanceOf(ToolInputParsingException);
  });
});
