import { SpanKind, SpanStatusCode, trace } from '@opentelemetry/api';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createOtelTracer, dispatch, noopTracer, type ToolCallFormat } from '../src/index.js';
import { anthropicFormat } from '../src/anthropic.js';
import { mcpFormat } from '../src/mcp.js';
import { openAIChatFormat } from '../src/openai.js';
import { deleteFile, getWeather } from './fixtures.js';

const tools = [getWeather, deleteFile];
const exporter = new InMemorySpanExporter();
trace.setGlobalTracerProvider(
  new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] }),
);

beforeEach(() => {
  exporter.reset();
});
afterAll(() => {
  trace.disable();
});

const anthropicCall = (name: string, input: unknown) => ({
  type: 'tool_use' as const,
  id: 'toolu_1',
  name,
  input,
});

describe('execute_tool spans (GenAI semantic conventions v0.1.0)', () => {
  it('records one INTERNAL span per call with the GenAI attributes', async () => {
    await dispatch(tools, anthropicFormat, anthropicCall('get_weather', { city: 'Paris' }));

    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(1);
    const [span] = spans;
    expect(span?.name).toBe('execute_tool get_weather');
    expect(span?.kind).toBe(SpanKind.INTERNAL);
    expect(span?.status.code).toBe(SpanStatusCode.UNSET);
    expect(span?.instrumentationScope.name).toBe('tool-once');
    expect(span?.attributes).toEqual({
      'gen_ai.operation.name': 'execute_tool',
      'gen_ai.tool.name': 'get_weather',
      'gen_ai.tool.type': 'function',
      'gen_ai.tool.call.id': 'toolu_1',
      'gen_ai.tool.description': 'Current temperature for a city.',
      'tool_once.call.format': 'anthropic',
      'tool_once.tool.destructive': false,
    });
  });

  it('never records arguments or results', async () => {
    await dispatch(tools, anthropicFormat, anthropicCall('get_weather', { city: 'SecretCity' }));
    expect(JSON.stringify(exporter.getFinishedSpans()[0]?.attributes)).not.toContain('SecretCity');
  });

  it('omits gen_ai.tool.call.id when the format has none', async () => {
    await dispatch(tools, mcpFormat, { name: 'delete_file', arguments: { path: '/tmp/a' } });
    const attributes = exporter.getFinishedSpans()[0]?.attributes ?? {};
    expect(attributes).not.toHaveProperty('gen_ai.tool.call.id');
    expect(attributes['tool_once.tool.destructive']).toBe(true);
    expect(attributes['tool_once.call.format']).toBe('mcp');
  });

  it('records one span per concurrent call', async () => {
    const format: ToolCallFormat<never, unknown> = openAIChatFormat;
    const call = (id: string) =>
      ({
        id,
        type: 'function',
        function: { name: 'get_weather', arguments: '{"city":"Oslo"}' },
      }) as never;
    await Promise.all([dispatch(tools, format, call('a')), dispatch(tools, format, call('b'))]);
    const ids = exporter.getFinishedSpans().map((s) => s.attributes['gen_ai.tool.call.id']);
    expect(ids.sort()).toEqual(['a', 'b']);
  });

  it.each([
    ['invalid_arguments', anthropicCall('get_weather', { city: '' }), {}],
    ['unknown_tool', anthropicCall('nope', {}), {}],
    ['denied', anthropicCall('delete_file', { path: '/x' }), { beforeRun: () => false }],
  ] as const)('marks %s as an error with error.type', async (code, call, options) => {
    await dispatch(tools, anthropicFormat, call, options);
    const [span] = exporter.getFinishedSpans();
    expect(span?.attributes['error.type']).toBe(code);
    expect(span?.status.code).toBe(SpanStatusCode.ERROR);
    expect(span?.status.message).toBeUndefined();
  });

  it('marks a throwing tool as execution_failed and still rejects with onError: throw', async () => {
    const { defineTool } = await import('../src/index.js');
    const z = await import('zod');
    const boom = defineTool({
      name: 'boom',
      description: 'Always fails.',
      input: z.object({}),
      execute: () => {
        throw new Error('secret detail');
      },
    });
    await expect(
      dispatch(boom, anthropicFormat, anthropicCall('boom', {}), { onError: 'throw' }),
    ).rejects.toThrow('secret detail');
    const [span] = exporter.getFinishedSpans();
    expect(span?.attributes['error.type']).toBe('execution_failed');
    expect(JSON.stringify([span?.attributes, span?.status, span?.events])).not.toContain('secret');
  });

  it('ends the span when a beforeRun hook throws', async () => {
    const hook = () => {
      throw new TypeError('hook broke');
    };
    await expect(
      dispatch(tools, anthropicFormat, anthropicCall('get_weather', { city: 'Rome' }), {
        beforeRun: hook,
      }),
    ).rejects.toThrow('hook broke');
    expect(exporter.getFinishedSpans()[0]?.attributes['error.type']).toBe('TypeError');
  });

  it('records nothing with the noop tracer', async () => {
    await dispatch(tools, anthropicFormat, anthropicCall('get_weather', { city: 'Paris' }), {
      tracer: noopTracer,
    });
    expect(exporter.getFinishedSpans()).toHaveLength(0);
  });
});

describe('without OpenTelemetry', () => {
  it('runs calls unchanged when @opentelemetry/api cannot be loaded, and tries once', async () => {
    let loads = 0;
    const tracer = createOtelTracer(() => {
      loads += 1;
      return Promise.reject(new Error('Cannot find package'));
    });
    for (const city of ['Paris', 'Rome']) {
      const reply = await dispatch(tools, anthropicFormat, anthropicCall('get_weather', { city }), {
        tracer,
      });
      expect(reply.is_error).toBeUndefined();
    }
    expect(loads).toBe(1);
    expect(exporter.getFinishedSpans()).toHaveLength(0);
  });

  it('records no spans when no tracer provider is registered', async () => {
    trace.disable();
    await dispatch(tools, anthropicFormat, anthropicCall('get_weather', { city: 'Paris' }));
    expect(exporter.getFinishedSpans()).toHaveLength(0);
  });
});
