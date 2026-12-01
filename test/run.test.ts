import * as z from 'zod';
import { describe, expect, it } from 'vitest';
import { defineTool, ToolExecutionError, ToolInputError, ToolOnceError } from '../src/index.js';
import { deleteFile, getWeather } from './fixtures.js';

describe('tool.run', () => {
  it('validates, applies defaults, and executes', async () => {
    await expect(getWeather.run({ city: 'Paris' })).resolves.toEqual({
      city: 'Paris',
      unit: 'celsius',
      temperature: 21,
    });
  });

  it('awaits async implementations', async () => {
    await expect(deleteFile.run({ path: '/tmp/a' })).resolves.toBe('deleted /tmp/a');
  });

  it('passes the call context through', async () => {
    const controller = new AbortController();
    const echo = defineTool({
      name: 'echo_context',
      description: 'Returns its context.',
      input: z.object({}),
      execute: (_args, context) => context,
    });
    const context = { toolCallId: 'call_1', signal: controller.signal };
    await expect(echo.run({}, context)).resolves.toBe(context);
    await expect(echo.run({})).resolves.toEqual({});
  });

  it('throws ToolInputError with provider-neutral issues on bad arguments', async () => {
    const error = await captureRejection(getWeather.run({ city: '', unit: 'kelvin' }));
    expect(error).toBeInstanceOf(ToolInputError);
    expect(error).toBeInstanceOf(ToolOnceError);
    const inputError = error as ToolInputError;
    expect(inputError.code).toBe('invalid_arguments');
    expect(inputError.toolName).toBe('get_weather');
    expect(inputError.issues.map((issue) => [issue.path, issue.code])).toEqual([
      [['city'], 'too_small'],
      [['unit'], 'invalid_value'],
    ]);
    expect(inputError.message).toMatch(/^Invalid arguments for tool "get_weather": city: /);
  });

  it.each([null, undefined, 'Paris', 42, []])('rejects non-object arguments %j', async (args) => {
    const error = await captureRejection(getWeather.run(args));
    expect(error).toBeInstanceOf(ToolInputError);
    expect((error as ToolInputError).issues[0]?.path).toEqual([]);
  });

  it('wraps errors thrown by execute in ToolExecutionError, keeping the cause', async () => {
    const cause = new Error('upstream down');
    const failing = defineTool({
      name: 'failing',
      description: 'Always fails.',
      input: z.object({}),
      execute: () => {
        throw cause;
      },
    });
    const error = await captureRejection(failing.run({}));
    expect(error).toBeInstanceOf(ToolExecutionError);
    expect((error as ToolExecutionError).code).toBe('execution_failed');
    expect((error as ToolExecutionError).cause).toBe(cause);
    expect((error as ToolExecutionError).message).toBe('Tool "failing" failed: upstream down');
  });

  it('wraps non-Error throws too', async () => {
    const failing = defineTool({
      name: 'failing',
      description: 'Rejects with a string.',
      input: z.object({}),
      execute: () => Promise.reject(new Error('nope')),
    });
    await expect(failing.run({})).rejects.toThrow('Tool "failing" failed: nope');
  });

  it('does not double-wrap a ToolOnceError raised inside execute', async () => {
    const outer = defineTool({
      name: 'outer',
      description: 'Calls another tool with bad arguments.',
      input: z.object({}),
      execute: () => getWeather.run({}),
    });
    const error = await captureRejection(outer.run({}));
    expect(error).toBeInstanceOf(ToolInputError);
    expect((error as ToolInputError).toolName).toBe('get_weather');
  });

  it('supports async refinements in the input schema', async () => {
    const reserved = defineTool({
      name: 'reserve',
      description: 'Reserve a username.',
      input: z.object({
        username: z.string().refine(async (name) => Promise.resolve(name !== 'admin'), {
          error: 'taken',
        }),
      }),
      execute: ({ username }) => username,
    });
    await expect(reserved.run({ username: 'ada' })).resolves.toBe('ada');
    await expect(reserved.run({ username: 'admin' })).rejects.toThrow(/username: taken/);
  });
});

async function captureRejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected a rejection');
}
