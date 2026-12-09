import * as z from 'zod';
import { describe, expect, it } from 'vitest';
import {
  createToolbox,
  defineTool,
  dispatch,
  inspect,
  ToolDefinitionError,
  ToolDeniedError,
  ToolExecutionError,
  ToolInputError,
  ToolNotFoundError,
  ToolOutputError,
  type InspectedCall,
  type ToolCallFormat,
  type ToolOnceError,
} from '../src/index.js';
import { aiSdkFormat } from '../src/ai.js';
import { anthropicFormat } from '../src/anthropic.js';
import { langChainFormat } from '../src/langchain.js';
import { mcpFormat } from '../src/mcp.js';
import {
  openAIChatFormat,
  openAIChatStrictFormat,
  openAIResponsesFormat,
  openAIResponsesStrictFormat,
} from '../src/openai.js';
import { deleteFile, getWeather } from './fixtures.js';
import { captureRejection } from './helpers.js';

const tools = [getWeather, deleteFile];

/** One call per format, all naming `name` with `args`; plus a way to read the error text back. */
interface Case {
  readonly format: ToolCallFormat<never, unknown>;
  readonly call: (name: string, args: unknown) => unknown;
  readonly errorText: (reply: never) => string;
}

const cases: Record<string, Case> = {
  anthropic: {
    format: anthropicFormat,
    call: (name, input) => ({ type: 'tool_use', id: 'id1', name, input }),
    errorText: (reply: { content: string }) => reply.content,
  },
  'openai-chat': {
    format: openAIChatFormat,
    call: (name, args) => ({
      id: 'id1',
      type: 'function',
      function: { name, arguments: JSON.stringify(args) },
    }),
    errorText: (reply: { content: string }) => reply.content,
  },
  'openai-responses': {
    format: openAIResponsesFormat,
    call: (name, args) => ({
      type: 'function_call',
      call_id: 'id1',
      name,
      arguments: JSON.stringify(args),
    }),
    errorText: (reply: { output: string }) => reply.output,
  },
  'openai-chat-strict': {
    format: openAIChatStrictFormat,
    call: (name, args) => ({
      id: 'id1',
      type: 'function',
      function: { name, arguments: JSON.stringify(args) },
    }),
    errorText: (reply: { content: string }) => reply.content,
  },
  'openai-responses-strict': {
    format: openAIResponsesStrictFormat,
    call: (name, args) => ({
      type: 'function_call',
      call_id: 'id1',
      name,
      arguments: JSON.stringify(args),
    }),
    errorText: (reply: { output: string }) => reply.output,
  },
  'ai-sdk': {
    format: aiSdkFormat,
    call: (toolName, input) => ({ type: 'tool-call', toolCallId: 'id1', toolName, input }),
    errorText: (reply: { output: { value: unknown } }) => JSON.stringify(reply.output.value),
  },
  langchain: {
    format: langChainFormat,
    call: (name, args) => ({ id: 'id1', name, args }),
    errorText: (reply: { content: string }) => reply.content,
  },
  mcp: {
    format: mcpFormat,
    call: (name, args) => ({ name, arguments: args }),
    errorText: (reply: { content: { text: string }[] }) => reply.content[0]?.text ?? '',
  },
};

const entries = Object.entries(cases);

describe('the same typed error in every format', () => {
  const invalid = { city: '', unit: 'kelvin' };

  it('throws an identical ToolInputError from every format', async () => {
    const errors = await Promise.all(
      entries.map(([, c]) =>
        captureRejection(
          dispatch(tools, c.format, c.call('get_weather', invalid) as never, { onError: 'throw' }),
        ),
      ),
    );
    for (const error of errors) expect(error).toBeInstanceOf(ToolInputError);
    const shapes = errors.map((error) => {
      const e = error as ToolInputError;
      return { code: e.code, tool: e.toolName, issues: e.issues, message: e.message };
    });
    expect(new Set(shapes.map((shape) => JSON.stringify(shape))).size).toBe(1);
  });

  it('replies with byte-identical error bodies in every format', async () => {
    const texts = await Promise.all(
      entries.map(async ([, c]) =>
        c.errorText(
          (await dispatch(tools, c.format, c.call('get_weather', invalid) as never)) as never,
        ),
      ),
    );
    expect(new Set(texts).size).toBe(1);
    expect(JSON.parse(texts[0] ?? '')).toEqual({
      error: {
        code: 'invalid_arguments',
        tool: 'get_weather',
        message: expect.stringContaining('Invalid arguments for tool "get_weather"') as string,
        issues: [
          { path: ['city'], code: 'too_small', message: expect.any(String) as string },
          { path: ['unit'], code: 'invalid_value', message: expect.any(String) as string },
        ],
      },
    });
  });

  it('replies with the same invalid_output body in every format', async () => {
    const broken = defineTool({
      name: 'broken_result',
      description: 'Returns a result that does not match its output schema.',
      input: z.object({}),
      output: z.object({ count: z.number() }),
      // Deliberately wrong at runtime; the cast stands in for an untyped implementation.
      execute: () => ({ count: 'three' }) as unknown as { count: number },
    });
    const texts = await Promise.all(
      entries.map(async ([, c]) =>
        c.errorText(
          (await dispatch(broken, c.format, c.call('broken_result', {}) as never)) as never,
        ),
      ),
    );
    expect(new Set(texts).size).toBe(1);
    expect(JSON.parse(texts[0] ?? '')).toEqual({
      error: {
        code: 'invalid_output',
        tool: 'broken_result',
        message: expect.stringContaining('Invalid result from tool "broken_result"') as string,
        issues: [{ path: ['count'], code: 'invalid_type', message: expect.any(String) as string }],
      },
    });
    const errors = await Promise.all(
      entries.map(([, c]) =>
        captureRejection(
          dispatch(broken, c.format, c.call('broken_result', {}) as never, { onError: 'throw' }),
        ),
      ),
    );
    for (const error of errors) expect(error).toBeInstanceOf(ToolOutputError);
  });

  it.each(entries)('%s: unknown tools reply with unknown_tool', async (_name, c) => {
    const reply = await dispatch(tools, c.format, c.call('nope', {}) as never);
    expect(JSON.parse(c.errorText(reply as never))).toMatchObject({
      error: { code: 'unknown_tool', tool: 'nope' },
    });
  });
});

describe('dispatch', () => {
  it('maps a throwing tool to execution_failed and keeps the cause when thrown', async () => {
    const cause = new Error('disk full');
    const failing = defineTool({
      name: 'failing',
      description: 'Always fails.',
      input: z.object({}),
      execute: () => {
        throw cause;
      },
    });
    const reply = await dispatch([failing], mcpFormat, { name: 'failing' });
    expect(reply.isError).toBe(true);
    const error = await captureRejection(
      dispatch(failing, mcpFormat, { name: 'failing' }, { onError: 'throw' }),
    );
    expect(error).toBeInstanceOf(ToolExecutionError);
    expect((error as ToolOnceError).cause).toBe(cause);
  });

  it('passes the call id and abort signal to execute', async () => {
    const seen: unknown[] = [];
    const probe = defineTool({
      name: 'probe',
      description: 'Records its context.',
      input: z.object({}),
      execute: (_args, context) => {
        seen.push(context);
        return 'ok';
      },
    });
    const controller = new AbortController();
    await dispatch(
      probe,
      anthropicFormat,
      { type: 'tool_use', id: 't1', name: 'probe', input: {} },
      {
        signal: controller.signal,
      },
    );
    expect(seen).toEqual([{ toolCallId: 't1', signal: controller.signal }]);
  });
});

describe('createToolbox', () => {
  it('rejects duplicate names', () => {
    expect(() => createToolbox([getWeather, getWeather])).toThrow(ToolDefinitionError);
  });

  it('throws ToolNotFoundError listing the available names', () => {
    const toolbox = createToolbox(tools);
    expect(toolbox.names).toEqual(['get_weather', 'delete_file']);
    expect(() => toolbox.get('x')).toThrow(ToolNotFoundError);
    expect(() => toolbox.get('x')).toThrow('Available: get_weather, delete_file');
  });
});

describe('inspect', () => {
  it('reads a call without running it, with the destructive flag', () => {
    const inspected = inspect(tools, openAIChatFormat, {
      id: 'c1',
      type: 'function',
      function: { name: 'delete_file', arguments: '{"path":"/etc"}' },
    });
    expect(inspected).toEqual({
      id: 'c1',
      name: 'delete_file',
      tool: deleteFile,
      destructive: true,
      args: { path: '/etc' },
    });
  });

  it('reports unknown tools as non-destructive with no tool', () => {
    const inspected = inspect(tools, mcpFormat, { name: 'nope', arguments: {} });
    expect(inspected.tool).toBeUndefined();
    expect(inspected.destructive).toBe(false);
  });
});

describe('beforeRun', () => {
  const deletePath = { path: '/etc/hosts' };

  it.each(entries)('%s: a denied call replies with denied and never runs', async (_name, c) => {
    let ran = false;
    const guarded = defineTool({
      name: 'delete_file',
      description: 'Delete a file permanently.',
      input: z.object({ path: z.string() }),
      destructive: true,
      execute: () => {
        ran = true;
        return 'deleted';
      },
    });
    const seen: InspectedCall[] = [];
    const reply = await dispatch([guarded], c.format, c.call('delete_file', deletePath) as never, {
      beforeRun: (call) => {
        seen.push(call);
        return !call.destructive;
      },
    });
    expect(ran).toBe(false);
    expect(seen).toEqual([
      {
        id: c.format === mcpFormat ? undefined : 'id1',
        name: 'delete_file',
        tool: guarded,
        destructive: true,
        args: deletePath,
      },
    ]);
    expect(JSON.parse(c.errorText(reply as never))).toEqual({
      error: {
        code: 'denied',
        tool: 'delete_file',
        message: 'Tool "delete_file" was not run: the call was denied before execution.',
      },
    });
  });

  it('replies with byte-identical denied bodies in every format', async () => {
    const texts = await Promise.all(
      entries.map(async ([, c]) =>
        c.errorText(
          (await dispatch(tools, c.format, c.call('delete_file', deletePath) as never, {
            beforeRun: () => Promise.resolve(false),
          })) as never,
        ),
      ),
    );
    expect(new Set(texts).size).toBe(1);
  });

  it('runs the tool when the hook returns true, undefined or a resolved true', async () => {
    for (const answer of [true, undefined, Promise.resolve(true)]) {
      const reply = await dispatch(
        tools,
        mcpFormat,
        { name: 'delete_file', arguments: deletePath },
        { beforeRun: () => answer },
      );
      expect(reply.isError).toBeUndefined();
      expect(reply.content).toEqual([{ type: 'text', text: 'deleted /etc/hosts' }]);
    }
  });

  it('throws ToolDeniedError with onError: throw', async () => {
    const error = await captureRejection(
      dispatch(
        tools,
        anthropicFormat,
        { type: 'tool_use', id: 't1', name: 'delete_file', input: deletePath },
        { beforeRun: () => false, onError: 'throw' },
      ),
    );
    expect(error).toBeInstanceOf(ToolDeniedError);
    expect((error as ToolOnceError).code).toBe('denied');
  });

  it('is not asked about unknown tools or invalid arguments', async () => {
    let asked = 0;
    const beforeRun = () => {
      asked += 1;
      return false;
    };
    const unknown = await dispatch(
      tools,
      mcpFormat,
      { name: 'nope', arguments: {} },
      { beforeRun },
    );
    const invalid = await dispatch(
      tools,
      mcpFormat,
      { name: 'get_weather', arguments: { city: '' } },
      { beforeRun },
    );
    expect(asked).toBe(0);
    expect(JSON.stringify(unknown.content)).toContain('unknown_tool');
    expect(JSON.stringify(invalid.content)).toContain('invalid_arguments');
  });

  it('rejects with the error the hook throws', async () => {
    const boom = new Error('confirmation service down');
    const error = await captureRejection(
      dispatch(
        tools,
        mcpFormat,
        { name: 'delete_file', arguments: deletePath },
        {
          beforeRun: () => {
            throw boom;
          },
        },
      ),
    );
    expect(error).toBe(boom);
  });
});
