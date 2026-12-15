import { describe, expect, it } from 'vitest';
import {
  compileDefinition,
  parseArgs,
  TARGETS,
  type Compiled,
  type RunResult,
} from '../site/playground/engine.js';
import { PRESETS } from '../site/playground/presets.js';

function compiled(source: string) {
  const result: Compiled = compileDefinition(source);
  if (!result.ok) throw new Error(result.message);
  return result.tool;
}

async function runEverywhere(source: string, args: unknown, denyDestructive = false) {
  const tool = compiled(source);
  return Promise.all(
    TARGETS.map((target) => target.run(tool, target.callFor(tool.name, args), { denyDestructive })),
  );
}

const statusOf = (result: RunResult) => (result.status === 'error' ? result.code : result.status);

describe('playground engine', () => {
  it('covers the seven call formats', () => {
    expect(TARGETS.map((target) => target.id)).toEqual([
      'anthropic',
      'openai-chat',
      'openai-responses',
      'ai-sdk',
      'langchain',
      'mcp',
      'gemini',
    ]);
  });

  it.each(PRESETS)(
    'runs the $label preset with the same status in every format',
    async (preset) => {
      const args = parseArgs(preset.args);
      if (!args.ok) throw new Error(args.message);
      const results = await runEverywhere(preset.definition, args.value);
      const expected = preset.id === 'invalid' ? 'invalid_arguments' : 'ok';
      expect(results.map(statusOf)).toEqual(Array(TARGETS.length).fill(expected));
    },
  );

  it('exports plain JSON with the destructive flag carried through', () => {
    const destructive = PRESETS.find((preset) => preset.id === 'destructive');
    const tool = compiled(destructive?.definition ?? '');
    const views = Object.fromEntries(TARGETS.map((target) => [target.id, target.exportView(tool)]));
    expect(views.mcp).toMatchObject({ annotations: { destructiveHint: true } });
    expect(views['ai-sdk']).toMatchObject({ metadata: { destructive: true } });
    expect(views.langchain).toMatchObject({ name: 'delete_file', metadata: { destructive: true } });
    expect(views.anthropic).toMatchObject({ input_schema: { required: ['path'] } });
    expect(views.gemini).toMatchObject({ parameters: { type: 'OBJECT', required: ['path'] } });
    expect(JSON.parse(JSON.stringify(views))).toEqual(views);
  });

  it('denies destructive calls through beforeRun', async () => {
    const destructive = PRESETS.find((preset) => preset.id === 'destructive');
    const results = await runEverywhere(destructive?.definition ?? '', { path: '/a' }, true);
    expect(results.map(statusOf)).toEqual(Array(TARGETS.length).fill('denied'));
  });

  it('returns replies in each provider shape', async () => {
    const weather = PRESETS[0]?.definition ?? '';
    const [anthropic, , , , langchain, mcp] = await runEverywhere(weather, { city: 'Oslo' });
    expect(anthropic).toMatchObject({ status: 'ok', reply: { type: 'tool_result' } });
    expect(langchain).toMatchObject({ status: 'ok', reply: { role: 'tool', status: 'success' } });
    expect(mcp).toMatchObject({
      reply: { structuredContent: { city: 'Oslo', unit: 'celsius', temperature: 21 } },
    });
  });

  it('reports execution errors and stops waiting for a tool that never finishes', async () => {
    const throwing = await runEverywhere(
      "defineTool({ name: 'boom', description: 'Fails.', input: z.object({}), execute: () => { throw new Error('nope'); } })",
      {},
    );
    expect(throwing.map(statusOf)).toEqual(Array(TARGETS.length).fill('execution_failed'));

    const tool = compiled(
      "defineTool({ name: 'hang', description: 'Never returns.', input: z.object({}), execute: () => new Promise(() => {}) })",
    );
    const target = TARGETS[0];
    if (!target) throw new Error('no targets');
    const result = await target.run(tool, target.callFor('hang', {}), {
      denyDestructive: false,
      timeoutMs: 20,
    });
    expect(result).toEqual({ status: 'timeout' });
  });

  it('shows the Gemini export error for a schema outside its subset', () => {
    const tool = compiled(
      "defineTool({ name: 'repeat', description: 'Repeats.', input: z.object({ times: z.number().positive() }), execute: () => 'ok' })",
    );
    const gemini = TARGETS.find((target) => target.id === 'gemini');
    expect(gemini?.exportView(tool)).toMatchObject({
      error: {
        code: 'invalid_definition',
        message: expect.stringContaining('exclusiveMinimum') as unknown,
      },
    });
  });

  it('explains definition and argument errors', () => {
    expect(compileDefinition('defineTool({')).toMatchObject({
      ok: false,
      message: expect.stringContaining('SyntaxError') as unknown,
    });
    expect(compileDefinition('42')).toMatchObject({
      ok: false,
      message: 'The definition must be a defineTool({ ... }) expression.',
    });
    expect(
      compileDefinition("defineTool({ name: 'a b', description: 'x', input: z.object({}) })"),
    ).toMatchObject({ ok: false, message: expect.stringContaining('name must match') as unknown });
    expect(parseArgs('{')).toMatchObject({
      ok: false,
      message: expect.stringContaining('not valid JSON') as unknown,
    });
  });
});
