import * as z from 'zod';
import { ToolDefinitionError, type ToolIssue } from './errors.js';

/**
 * A JSON Schema whose root is an object, the only root type every target
 * (Anthropic, OpenAI, Vercel AI SDK, LangChain, MCP) accepts for tool arguments.
 */
export interface JsonObjectSchema {
  readonly type: 'object';
  readonly properties?: Readonly<Record<string, unknown>>;
  readonly required?: readonly string[];
  readonly [keyword: string]: unknown;
}

/** Zod 4 schema whose parsed value is an arguments object. */
export type InputSchema = z.ZodType<Record<string, unknown>>;

/**
 * Converts the tool's input schema to JSON Schema (draft 2020-12, input side, so
 * defaults and transforms describe what the model must send). Throws a
 * `ToolDefinitionError` when the schema cannot be represented or is not an object.
 */
export function toJsonObjectSchema(toolName: string, input: unknown): JsonObjectSchema {
  if (!isZod4Schema(input)) {
    throw new ToolDefinitionError(toolName, '`input` must be a Zod 4 schema (import from "zod")');
  }
  const converted = convert(toolName, input);
  if (converted.type !== 'object') {
    throw new ToolDefinitionError(
      toolName,
      '`input` must be an object schema such as z.object({...}); providers only accept object arguments',
    );
  }
  delete converted.$schema;
  return converted as JsonObjectSchema;
}

/** Zod 4 schema for a tool's result. Any root type; MCP only carries object roots. */
export type OutputSchema<Output = unknown> = z.ZodType<Output>;

/**
 * Converts the tool's output schema to JSON Schema (draft 2020-12, output side, so it describes
 * the value the tool returns after parsing). Throws a `ToolDefinitionError` when the schema is
 * not a Zod 4 schema or cannot be represented.
 */
export function toOutputJsonSchema(toolName: string, output: unknown): Record<string, unknown> {
  if (!isZod4Schema(output)) {
    throw new ToolDefinitionError(toolName, '`output` must be a Zod 4 schema (import from "zod")');
  }
  try {
    const converted = z.toJSONSchema(output, { io: 'output', unrepresentable: 'throw' });
    delete converted.$schema;
    return converted;
  } catch (cause) {
    throw new ToolDefinitionError(
      toolName,
      '`output` contains a type JSON Schema cannot represent (e.g. z.date(), z.bigint(), z.custom())',
      { cause },
    );
  }
}

/** Maps a Zod error to provider-neutral issues. */
export function toIssues(error: z.ZodError): ToolIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map((key) => (typeof key === 'symbol' ? String(key) : key)),
    code: issue.code,
    message: issue.message,
  }));
}

function isZod4Schema(value: unknown): value is z.ZodType {
  return typeof value === 'object' && value !== null && '_zod' in value;
}

function convert(toolName: string, input: z.ZodType): Record<string, unknown> {
  try {
    return z.toJSONSchema(input, { io: 'input', unrepresentable: 'throw' });
  } catch (cause) {
    throw new ToolDefinitionError(
      toolName,
      '`input` contains a type JSON Schema cannot represent (e.g. z.date(), z.bigint(), z.custom())',
      { cause },
    );
  }
}

/** JSON Schema dialects a consumer may ask for (Standard JSON Schema targets). */
export type JsonSchemaTarget = 'draft-2020-12' | 'draft-07' | 'openapi-3.0';

const ZOD_TARGET = {
  'draft-2020-12': 'draft-2020-12',
  'draft-07': 'draft-7',
  'openapi-3.0': 'openapi-3.0',
} as const;

/** Converts an already-validated input schema to another dialect. */
export function toJsonSchemaFor(input: InputSchema, target: JsonSchemaTarget): JsonObjectSchema {
  const converted = z.toJSONSchema(input, { io: 'input', target: ZOD_TARGET[target] });
  delete converted.$schema;
  return converted as JsonObjectSchema;
}

/** Converts an already-validated output schema to another dialect. */
export function toOutputJsonSchemaFor(
  output: OutputSchema,
  target: JsonSchemaTarget,
): Record<string, unknown> {
  const converted = z.toJSONSchema(output, { io: 'output', target: ZOD_TARGET[target] });
  delete converted.$schema;
  return converted;
}

/** A mutable copy of an arguments schema, typed the way provider SDKs declare it. */
export interface ProviderJsonSchema {
  type: 'object';
  properties?: Record<string, unknown>;
  required?: string[];
  [keyword: string]: unknown;
}

/** A fresh deep copy per export, so an SDK that mutates its tool list cannot affect others. */
export function providerSchema(schema: JsonObjectSchema): ProviderJsonSchema {
  return structuredClone(schema) as ProviderJsonSchema;
}
