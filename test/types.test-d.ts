import * as z from 'zod';
import { describe, expectTypeOf, it } from 'vitest';
import {
  defineTool,
  type AnyTool,
  type Tool,
  type ToolArgs,
  type ToolCallArgs,
  type ToolResult,
} from '../src/index.js';
import { deleteFile, getWeather } from './fixtures.js';

describe('defineTool types', () => {
  it('infers parsed arguments for execute', () => {
    defineTool({
      name: 't',
      description: 'd',
      input: z.object({ n: z.number(), tag: z.string().optional() }),
      execute: (args) => {
        expectTypeOf(args).toEqualTypeOf<{ n: number; tag?: string | undefined }>();
      },
    });
  });

  it('exposes input, parsed args and result types', () => {
    type Weather = typeof getWeather;
    expectTypeOf<ToolCallArgs<Weather>>().toEqualTypeOf<{
      city: string;
      unit?: 'celsius' | 'fahrenheit' | undefined;
    }>();
    expectTypeOf<ToolArgs<Weather>>().toEqualTypeOf<{
      city: string;
      unit: 'celsius' | 'fahrenheit';
    }>();
    expectTypeOf<ToolResult<typeof deleteFile>>().toEqualTypeOf<string>();
  });

  it('run resolves to the awaited result', () => {
    expectTypeOf(deleteFile.run).returns.resolves.toEqualTypeOf<string>();
  });

  it('every tool is assignable to AnyTool, so tools can be collected', () => {
    const tools: AnyTool[] = [getWeather, deleteFile];
    expectTypeOf(tools).items.toExtend<Tool>();
  });

  it('rejects a non-object input schema at compile time', () => {
    defineTool({
      name: 't',
      description: 'd',
      // @ts-expect-error input must parse to an object
      input: z.number(),
      execute: () => null,
    });
  });

  it('types run from the output schema and checks execute against it', () => {
    const withOutput = defineTool({
      name: 't',
      description: 'd',
      input: z.object({}),
      output: z.object({ n: z.number(), unit: z.string().default('m') }),
      execute: () => ({ n: 1 }),
    });
    expectTypeOf(withOutput.run).returns.resolves.toEqualTypeOf<{ n: number; unit: string }>();
    // @ts-expect-error execute must return what the output schema accepts
    defineTool({
      name: 't',
      description: 'd',
      input: z.object({}),
      output: z.object({ n: z.number() }),
      execute: () => ({ n: 'one' }),
    });
  });
});
