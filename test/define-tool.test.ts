import * as z from 'zod';
import { describe, expect, it } from 'vitest';
import { defineTool, ToolDefinitionError, ToolOnceError } from '../src/index.js';
import { deleteFile, getWeather } from './fixtures.js';

const noop = () => null;

describe('defineTool', () => {
  it('keeps name, description and input', () => {
    expect(getWeather.name).toBe('get_weather');
    expect(getWeather.description).toBe('Current temperature for a city.');
    expect(getWeather.input).toBeInstanceOf(z.ZodObject);
  });

  it('defaults destructive to false and carries it when set', () => {
    expect(getWeather.destructive).toBe(false);
    expect(deleteFile.destructive).toBe(true);
  });

  it('computes the input JSON Schema from the input side of the Zod schema', () => {
    expect(getWeather.inputJsonSchema).toEqual({
      type: 'object',
      properties: {
        city: { type: 'string', minLength: 1, description: 'City name, e.g. "Paris"' },
        unit: { type: 'string', enum: ['celsius', 'fahrenheit'], default: 'celsius' },
      },
      required: ['city'],
    });
  });

  it('forbids extra keys only when the Zod schema does', () => {
    const strict = defineTool({
      name: 'strict',
      description: 'Strict input.',
      input: z.strictObject({ a: z.string() }),
      execute: () => null,
    });
    expect(strict.inputJsonSchema.additionalProperties).toBe(false);
    expect(getWeather.inputJsonSchema).not.toHaveProperty('additionalProperties');
  });

  it('omits the $schema dialect keyword, which several providers reject', () => {
    expect(getWeather.inputJsonSchema).not.toHaveProperty('$schema');
  });

  it('returns an immutable tool', () => {
    expect(Object.isFrozen(getWeather)).toBe(true);
    expect(Object.isFrozen(getWeather.inputJsonSchema)).toBe(true);
    expect(Object.isFrozen(getWeather.inputJsonSchema.properties)).toBe(true);
  });

  it('accepts an empty object schema for tools without arguments', () => {
    const now = defineTool({
      name: 'now',
      description: 'Current time.',
      input: z.object({}),
      execute: () => '12:00',
    });
    expect(now.inputJsonSchema.type).toBe('object');
  });
});

describe('defineTool rejects definitions no provider would accept', () => {
  const valid = { description: 'd', input: z.object({}), execute: noop };

  it.each(['', 'has space', 'dotted.name', 'émoji', 'x'.repeat(65)])('name %j', (name) => {
    expect(() => defineTool({ ...valid, name })).toThrow(ToolDefinitionError);
  });

  it.each(['a', 'get_weather', 'kebab-case', 'Mixed09', 'x'.repeat(64)])(
    'accepts name %j',
    (name) => {
      expect(defineTool({ ...valid, name }).name).toBe(name);
    },
  );

  it('rejects an empty description', () => {
    expect(() => defineTool({ ...valid, name: 'n', description: '  ' })).toThrow(/description/);
  });

  it('rejects a non-object input schema', () => {
    const error = captureDefinitionError(() =>
      // @ts-expect-error a string schema is not an arguments object
      defineTool({ ...valid, name: 'n', input: z.string() }),
    );
    expect(error.message).toMatch(/object schema/);
  });

  it('rejects a union at the root, which has no top-level "type": "object"', () => {
    const input = z.union([z.object({ a: z.string() }), z.object({ b: z.string() })]);
    expect(() => defineTool({ ...valid, name: 'n', input })).toThrow(ToolDefinitionError);
  });

  it('rejects types JSON Schema cannot represent and keeps the cause', () => {
    const error = captureDefinitionError(() =>
      defineTool({ ...valid, name: 'n', input: z.object({ when: z.date() }) }),
    );
    expect(error.message).toMatch(/cannot represent/);
    expect(error.cause).toBeInstanceOf(Error);
  });

  it('rejects something that is not a Zod 4 schema', () => {
    const input = { type: 'object' } as unknown as z.ZodObject;
    expect(() => defineTool({ ...valid, name: 'n', input })).toThrow(/Zod 4/);
  });

  it('exposes a stable code and the tool name', () => {
    const error = captureDefinitionError(() => defineTool({ ...valid, name: 'bad name' }));
    expect(error).toBeInstanceOf(ToolOnceError);
    expect(error.code).toBe('invalid_definition');
    expect(error.toolName).toBe('bad name');
    expect(error.name).toBe('ToolDefinitionError');
  });
});

function captureDefinitionError(fn: () => unknown): ToolDefinitionError {
  try {
    fn();
  } catch (error) {
    if (error instanceof ToolDefinitionError) return error;
    throw error;
  }
  throw new Error('expected a ToolDefinitionError');
}
