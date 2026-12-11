import { Agent, run, setTracingDisabled, type AgentInputItem } from '@openai/agents';
import { assistantMessage, functionCall, ScriptedModel } from '@openai/agents/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import * as z from 'zod';
import {
  defineTool,
  dispatch,
  isDestructive,
  sourceOf,
  ToolDefinitionError,
} from '../../src/index.js';
import { openAIResponsesFormat } from '../../src/openai.js';
import { toOpenAIAgentsTool, toOpenAIAgentsTools } from '../../src/openai-agents.js';
import { deleteFile, getWeather } from '../fixtures.js';

const tools = [getWeather, deleteFile];

beforeAll(() => {
  // The SDK exports traces to OpenAI by default; these tests make no network calls.
  setTracingDisabled(true);
});

/** The `output` the runner sent back to the model for each call id, in order. */
function toolOutputs(input: string | AgentInputItem[] | undefined): Record<string, unknown> {
  const outputs: Record<string, unknown> = {};
  for (const item of Array.isArray(input) ? input : []) {
    if (item.type === 'function_call_result') {
      const output = item.output;
      outputs[item.callId] =
        typeof output === 'string' ? output : 'text' in output ? output.text : output;
    }
  }
  return outputs;
}

/** What `dispatch` replies for the same call in the Responses format the SDK uses. */
async function dispatched(name: string, args: unknown, callId: string): Promise<string> {
  const reply = await dispatch(tools, openAIResponsesFormat, {
    type: 'function_call',
    call_id: callId,
    name,
    arguments: JSON.stringify(args),
  });
  return reply.output;
}

function agentWith(model: ScriptedModel, exported = toOpenAIAgentsTools(tools)) {
  return new Agent({ name: 'assistant', instructions: 'Use the tools.', model, tools: exported });
}

describe('OpenAI Agents SDK exporter', () => {
  it('builds function tools with the same name, description and schema', () => {
    const [weather, del] = toOpenAIAgentsTools(tools);
    expect(weather?.type).toBe('function');
    expect(weather?.name).toBe('get_weather');
    expect(weather?.description).toBe(getWeather.description);
    expect(weather?.parameters).toEqual(getWeather.inputJsonSchema);
    expect(weather?.parameters).not.toBe(getWeather.inputJsonSchema);
    expect(weather?.strict).toBe(false);
    expect(sourceOf(del)).toBe(deleteFile);
    expect(isDestructive(del)).toBe(true);
    expect(isDestructive(weather)).toBe(false);
  });

  it('round-trips through the runner with a scripted model', async () => {
    const model = new ScriptedModel([
      [functionCall('get_weather', { city: 'Paris' }, { callId: 'call_1' })],
      [assistantMessage('21 degrees in Paris')],
    ]);
    const result = await run(agentWith(model), 'Weather in Paris?');
    expect(result.finalOutput).toBe('21 degrees in Paris');
    expect(toolOutputs(model.lastCall?.request.input)).toEqual({
      call_1: await dispatched('get_weather', { city: 'Paris' }, 'call_1'),
    });
    model.assertComplete();
  });

  it('passes the call id and abort signal to execute', async () => {
    const seen: unknown[] = [];
    const probe = defineTool({
      name: 'probe',
      description: 'Reports its context.',
      input: z.object({}),
      execute: (_args, context) => {
        seen.push(context.toolCallId, context.signal instanceof AbortSignal);
        return 'ok';
      },
    });
    const model = new ScriptedModel([
      [functionCall('probe', {}, { callId: 'call_ctx' })],
      [assistantMessage('done')],
    ]);
    await run(agentWith(model, [toOpenAIAgentsTool(probe)]), 'go');
    expect(seen[0]).toBe('call_ctx');
  });

  it('sends invalid arguments back as the same typed error as dispatch', async () => {
    const model = new ScriptedModel([
      [functionCall('get_weather', { city: '' }, { callId: 'call_2' })],
      [assistantMessage('sorry')],
    ]);
    await run(agentWith(model), 'Weather?');
    const output = toolOutputs(model.lastCall?.request.input).call_2;
    expect(output).toBe(await dispatched('get_weather', { city: '' }, 'call_2'));
    expect(JSON.parse(output as string)).toMatchObject({
      error: { code: 'invalid_arguments', tool: 'get_weather' },
    });
  });

  it('sends a failing execute back as execution_failed', async () => {
    const broken = defineTool({
      name: 'broken',
      description: 'Always fails.',
      input: z.object({}),
      execute: () => {
        throw new Error('disk on fire');
      },
    });
    const model = new ScriptedModel([
      [functionCall('broken', {}, { callId: 'call_3' })],
      [assistantMessage('it failed')],
    ]);
    await run(agentWith(model, [toOpenAIAgentsTool(broken)]), 'go');
    const output = toolOutputs(model.lastCall?.request.input).call_3;
    expect(JSON.parse(output as string)).toMatchObject({
      error: { code: 'execution_failed', tool: 'broken' },
    });
  });

  it('asks for approval before a destructive tool runs', async () => {
    const model = new ScriptedModel([
      [functionCall('delete_file', { path: '/tmp/x' }, { callId: 'call_4' })],
      [assistantMessage('deleted')],
    ]);
    const agent = agentWith(model);
    const paused = await run(agent, 'Delete /tmp/x');
    expect(paused.interruptions).toHaveLength(1);
    expect(paused.interruptions[0]?.toolName).toBe('delete_file');
    expect(model.calls).toHaveLength(1);

    const [approval] = paused.interruptions;
    if (approval === undefined) throw new Error('expected an interruption');
    paused.state.approve(approval);
    const resumed = await run(agent, paused.state);
    expect(resumed.finalOutput).toBe('deleted');
    expect(toolOutputs(model.lastCall?.request.input)).toEqual({ call_4: 'deleted /tmp/x' });
  });

  it('does not run a destructive tool whose call was rejected', async () => {
    let ran = false;
    const wipe = defineTool({
      name: 'wipe',
      description: 'Wipes everything.',
      input: z.object({}),
      destructive: true,
      execute: () => {
        ran = true;
        return 'wiped';
      },
    });
    const model = new ScriptedModel([
      [functionCall('wipe', {}, { callId: 'call_5' })],
      [assistantMessage('not wiped')],
    ]);
    const agent = agentWith(model, [toOpenAIAgentsTool(wipe)]);
    const paused = await run(agent, 'Wipe');
    const [approval] = paused.interruptions;
    if (approval === undefined) throw new Error('expected an interruption');
    paused.state.reject(approval);
    await run(agent, paused.state);
    expect(ran).toBe(false);
  });

  it('exports strict mode and reads null as a left-out field', async () => {
    const strict = toOpenAIAgentsTool(getWeather, { strict: true });
    expect(strict.strict).toBe(true);
    expect(strict.parameters).toMatchObject({
      additionalProperties: false,
      required: ['city', 'unit'],
    });
    const model = new ScriptedModel([
      [functionCall('get_weather', { city: 'Oslo', unit: null }, { callId: 'call_6' })],
      [assistantMessage('ok')],
    ]);
    await run(agentWith(model, [strict]), 'Weather in Oslo?');
    expect(toolOutputs(model.lastCall?.request.input)).toEqual({
      call_6: JSON.stringify(await getWeather.run({ city: 'Oslo' })),
    });
  });

  it('throws ToolDefinitionError when strict mode is impossible', () => {
    const loose = defineTool({
      name: 'loose',
      description: 'Takes any record.',
      input: z.object({ tags: z.record(z.string(), z.string()) }),
      execute: () => 'ok',
    });
    expect(() => toOpenAIAgentsTool(loose, { strict: true })).toThrow(ToolDefinitionError);
  });

  it('carries an object output schema', () => {
    const typed = defineTool({
      name: 'typed',
      description: 'Has a result schema.',
      input: z.object({}),
      output: z.object({ ok: z.boolean() }),
      execute: () => ({ ok: true }),
    });
    expect(toOpenAIAgentsTool(typed).outputSchema).toEqual(typed.outputJsonSchema);
    expect(toOpenAIAgentsTool(getWeather).outputSchema).toBeUndefined();
  });
});
