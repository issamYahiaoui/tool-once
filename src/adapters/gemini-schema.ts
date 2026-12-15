// Converts an OpenAPI 3.0 JSON Schema to the subset Google's Gemini API takes as `Schema`.
import type { Schema as GeminiSchema, Type as GeminiType } from '@google/genai';
import { ToolDefinitionError } from '../core/errors.js';

/**
 * The Gemini `Schema` and its `Type` enum, taken from the SDK as types only (nothing is loaded
 * at runtime), so an export can be passed to `config.tools` without a cast.
 */
export type { Schema as GeminiSchema, Type as GeminiType } from '@google/genai';

/** Gemini parameter names: a letter or underscore, then letters, digits or underscores. */
export const GEMINI_PARAMETER_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

/** JSON Schema type names; the SDK's `Type` enum holds the same names in upper case. */
const TYPE_NAMES = new Set(['string', 'number', 'integer', 'boolean', 'array', 'object', 'null']);

/** Kept as they are. */
const PLAIN = ['description', 'title', 'format', 'nullable', 'default', 'example', 'pattern'];
const NUMBERS = ['minimum', 'maximum'];
/** int64 in the API, so the SDK types them as strings. */
const COUNTS = ['minLength', 'maxLength', 'minItems', 'maxItems', 'minProperties', 'maxProperties'];
const HANDLED = new Set([
  ...PLAIN,
  ...NUMBERS,
  ...COUNTS,
  'type',
  'enum',
  'items',
  'anyOf',
  'properties',
  'required',
  'additionalProperties',
]);

type Path = readonly string[];

/**
 * Rewrites an OpenAPI 3.0 schema (as Zod emits it) into a Gemini `Schema`. Throws a
 * `ToolDefinitionError` naming the keyword and its location when the schema uses anything
 * the Gemini subset cannot express, rather than dropping a constraint silently.
 */
export function toGeminiSchema(toolName: string, schema: unknown, path: Path = []): GeminiSchema {
  const fail = (message: string): never => {
    const where = path.length === 0 ? 'the root' : `"${path.join('.')}"`;
    throw new ToolDefinitionError(
      toolName,
      `${message} at ${where}; the Gemini schema subset cannot express it ` +
        "(export with { schema: 'json-schema' } to send full JSON Schema instead)",
    );
  };
  if (!isRecord(schema)) return fail('a schema must be an object');
  const out: GeminiSchema = {};
  const target = out as Record<string, unknown>;
  for (const [key, value] of Object.entries(schema)) {
    if (!HANDLED.has(key)) fail(`unsupported keyword "${key}"`);
    if (PLAIN.includes(key) || NUMBERS.includes(key)) target[key] = value;
    else if (COUNTS.includes(key)) target[key] = String(value);
  }
  if (schema.type !== undefined) out.type = toType(schema.type, fail);
  if (schema.enum !== undefined) out.enum = toEnum(schema.enum, fail);
  if (schema.items !== undefined) {
    out.items = toGeminiSchema(toolName, schema.items, [...path, '[]']);
  }
  if (schema.anyOf !== undefined) {
    if (!Array.isArray(schema.anyOf)) fail('"anyOf" must be an array');
    out.anyOf = (schema.anyOf as unknown[]).map((branch, index) =>
      toGeminiSchema(toolName, branch, [...path, `anyOf[${String(index)}]`]),
    );
  }
  if (schema.properties !== undefined) {
    out.properties = toProperties(toolName, schema.properties, path, fail);
  }
  if (schema.required !== undefined) out.required = [...(schema.required as string[])];
  // A closed object (`additionalProperties: false`) is how Gemini treats every object already;
  // an open map of values (`z.record`) has no Gemini equivalent.
  if (schema.additionalProperties !== undefined && schema.additionalProperties !== false) {
    fail('"additionalProperties" (a map such as z.record) is not supported');
  }
  return out;
}

/** Checks the top-level parameter names Gemini accepts for a function. */
export function checkParameterNames(toolName: string, parameters: GeminiSchema): void {
  for (const name of Object.keys(parameters.properties ?? {})) {
    if (!GEMINI_PARAMETER_PATTERN.test(name)) {
      throw new ToolDefinitionError(
        toolName,
        `parameter "${name}" is not a valid Gemini parameter name ` +
          '(a letter or underscore, then letters, digits or underscores, at most 64)',
      );
    }
  }
}

function toType(type: unknown, fail: (message: string) => never): GeminiType {
  if (typeof type !== 'string' || !TYPE_NAMES.has(type)) {
    return fail(`unsupported type ${JSON.stringify(type)}`);
  }
  // The SDK's `Type` is a string enum whose values are exactly these names in upper case; it is
  // imported as a type only, so its members cannot be referenced at runtime.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-enum-assignment
  return type.toUpperCase() as GeminiType;
}

function toEnum(values: unknown, fail: (message: string) => never): string[] {
  if (!Array.isArray(values) || !values.every((value) => typeof value === 'string')) {
    return fail('only string enums are supported');
  }
  return [...values];
}

function toProperties(
  toolName: string,
  properties: unknown,
  path: Path,
  fail: (message: string) => never,
): Record<string, GeminiSchema> {
  if (!isRecord(properties)) return fail('"properties" must be an object');
  return Object.fromEntries(
    Object.entries(properties).map(([name, value]) => [
      name,
      toGeminiSchema(toolName, value, [...path, name]),
    ]),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
