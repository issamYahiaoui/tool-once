import { describe, expect, it } from 'vitest';
import { ToolDefinitionError } from '../../src/index.js';
import { checkParameterNames, toGeminiSchema } from '../../src/adapters/gemini-schema.js';

describe('toGeminiSchema', () => {
  it('keeps annotations and writes counts as strings', () => {
    expect(
      toGeminiSchema('t', {
        type: 'string',
        title: 'Name',
        format: 'email',
        example: 'a@b.c',
        minLength: 2,
        maxLength: 9,
      }),
    ).toEqual({
      type: 'STRING',
      title: 'Name',
      format: 'email',
      example: 'a@b.c',
      minLength: '2',
      maxLength: '9',
    });
    expect(toGeminiSchema('t', { type: 'object', minProperties: 1, maxProperties: 3 })).toEqual({
      type: 'OBJECT',
      minProperties: '1',
      maxProperties: '3',
    });
    expect(toGeminiSchema('t', {})).toEqual({});
  });

  it.each([
    ['a non-object schema', true, /a schema must be an object at the root/],
    ['a type list', { type: ['string', 'null'] }, /unsupported type \["string","null"\]/],
    ['an unknown type', { type: 'date' }, /unsupported type "date"/],
    ['anyOf that is not a list', { anyOf: {} }, /"anyOf" must be an array/],
    ['properties that are not an object', { properties: [] }, /"properties" must be an object/],
    ['a $ref', { properties: { a: { $ref: '#/x' } } }, /"\$ref" at "a"/],
    ['a nested item keyword', { items: { const: 1 } }, /"const" at "\[\]"/],
    ['an anyOf branch keyword', { anyOf: [{ not: {} }] }, /"not" at "anyOf\[0\]"/],
  ])('rejects %s', (_label, schema, message) => {
    expect(() => toGeminiSchema('t', schema)).toThrow(ToolDefinitionError);
    expect(() => toGeminiSchema('t', schema)).toThrow(message);
  });

  it('accepts parameter names Gemini allows', () => {
    expect(() => {
      checkParameterNames('t', { properties: { _a: {}, b2: {} } });
      checkParameterNames('t', {});
    }).not.toThrow();
    expect(() => {
      checkParameterNames('t', { properties: { ['x'.repeat(65)]: {} } });
    }).toThrow(/not a valid Gemini parameter name/);
  });
});
