import { AIMessage, ToolMessage } from '@langchain/core/messages';
import { ToolInputParsingException } from '@langchain/core/tools';
import { convertToOpenAITool } from '@langchain/core/utils/function_calling';
import { describe, expect, it } from 'vitest';
import * as z from 'zod';
import {
  defineTool,
  dispatch,
  dispatchAll,
  isDestructive,
  ToolInputError,
} from '../../src/index.js';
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

describe("LangChain exporter with validation: 'tool-once'", () => {
  const [weather, del] = toLangChainTools(tools, { validation: 'tool-once' });
  const passWeather = toLangChainTool(getWeather, { validation: 'tool-once' });
  const call = (id: string, name: string, args: Record<string, unknown>) =>
    ({ id, name, args, type: 'tool_call' }) as const;

  it('shows the model the same schema as the default export', () => {
    expect(weather?.name).toBe('get_weather');
    expect(convertToOpenAITool(passWeather)).toEqual(
      convertToOpenAITool(toLangChainTool(getWeather)),
    );
    expect(del?.metadata).toEqual({ destructive: true });
    expect(isDestructive(del)).toBe(true);
  });

  it('lets invalid args reach tool.run and replies with the shared error body', async () => {
    const bad = call('call_4', 'get_weather', { city: 3 });
    const message = new AIMessage({ content: '', tool_calls: [bad] });
    const [toolCall] = message.tool_calls ?? [];
    if (toolCall === undefined) throw new Error('expected a tool call');
    const reply = (await passWeather.invoke(toolCall)) as ToolMessage;
    expect(reply).toBeInstanceOf(ToolMessage);
    expect(reply.status).toBe('error');
    expect(reply.tool_call_id).toBe('call_4');
    expect(reply.name).toBe('get_weather');

    const dispatched = await dispatch(tools, langChainFormat, bad);
    expect(reply.content).toBe(dispatched.content);
    expect(JSON.parse(reply.text)).toMatchObject({
      error: { code: 'invalid_arguments', tool: 'get_weather', issues: [{ path: ['city'] }] },
    });
  });

  it('round-trips valid calls with defaults applied, like dispatch', async () => {
    const good = call('call_5', 'get_weather', { city: 'Paris' });
    const reply = (await passWeather.invoke(good)) as ToolMessage;
    expect(reply.status).toBe('success');
    expect(reply.content).toBe((await dispatch(tools, langChainFormat, good)).content);
    expect(JSON.parse(reply.text)).toEqual({ city: 'Paris', unit: 'celsius', temperature: 21 });
  });

  it('replies with execution_failed and invalid_output errors too', async () => {
    const failing = defineTool({
      name: 'fails',
      description: 'Always throws.',
      input: z.object({}),
      execute: () => {
        throw new Error('boom');
      },
    });
    const lying = defineTool({
      name: 'lies',
      description: 'Returns the wrong shape.',
      input: z.object({}),
      output: z.object({ n: z.number() }),
      execute: () => ({ n: 'one' }) as unknown as { n: number },
    });
    const f = toLangChainTool(failing, { validation: 'tool-once' });
    const l = toLangChainTool(lying, { validation: 'tool-once' });
    const failed = (await f.invoke(call('c1', 'fails', {}))) as ToolMessage;
    const lied = (await l.invoke(call('c2', 'lies', {}))) as ToolMessage;
    expect([failed.status, JSON.parse(failed.text)]).toMatchObject([
      'error',
      { error: { code: 'execution_failed', tool: 'fails' } },
    ]);
    expect([lied.status, JSON.parse(lied.text)]).toMatchObject([
      'error',
      { error: { code: 'invalid_output', tool: 'lies' } },
    ]);
  });

  it('throws the typed error when invoked with plain arguments', async () => {
    const error = await captureRejection(passWeather.invoke({ city: '' }));
    expect(error).toBeInstanceOf(ToolInputError);
    await expect(passWeather.invoke({ city: 'Oslo', unit: 'fahrenheit' })).resolves.toBe(
      JSON.stringify({ city: 'Oslo', unit: 'fahrenheit', temperature: 70 }),
    );
  });

  it('keeps the default export unchanged when validation is langchain', () => {
    const [explicit] = toLangChainTools(tools, { validation: 'langchain' });
    expect(explicit?.schema).toBe(getWeather.input);
  });
});
