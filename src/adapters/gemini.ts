// Google Gemini API (`@google/genai`). Plain objects only; the SDK is not imported.
import type { CallOutcome, ParsedCall, ToolCallFormat } from '../application/dispatch.js';
import type { AnyTool } from '../core/define-tool.js';
import { toJsonValue, type JsonValue } from '../core/encode.js';
import { toErrorPayload, ToolDefinitionError, type ToolErrorPayload } from '../core/errors.js';
import { tagExport, type Exported } from '../core/marker.js';
import {
  providerSchema,
  toJsonSchemaFor,
  toOutputJsonSchemaFor,
  type ProviderJsonSchema,
} from '../core/schema.js';
import { checkParameterNames, toGeminiSchema, type GeminiSchema } from './gemini-schema.js';

export type { GeminiSchema, GeminiType } from './gemini-schema.js';

export interface GeminiExportOptions {
  /**
   * `openapi` (default): `parameters` and `response` in the Gemini `Schema` subset of OpenAPI
   * 3.0, which every Gemini model and Vertex AI accept. A keyword outside the subset throws
   * `ToolDefinitionError` at export instead of being dropped.
   * `json-schema`: `parametersJsonSchema` and `responseJsonSchema` with the tool's full JSON
   * Schema, for models that accept it.
   * @default 'openapi'
   */
  readonly schema?: 'openapi' | 'json-schema';
}

/** Structurally compatible with `FunctionDeclaration` from `@google/genai`. */
export interface GeminiFunctionDeclaration {
  name: string;
  description: string;
  parameters?: GeminiSchema;
  response?: GeminiSchema;
  parametersJsonSchema?: ProviderJsonSchema;
  responseJsonSchema?: Record<string, unknown>;
}

/** Structurally compatible with the `Tool` entry of `config.tools` in `@google/genai`. */
export interface GeminiTool {
  functionDeclarations: Exported<GeminiFunctionDeclaration>[];
}

/** The part of `FunctionCall` from `@google/genai` the dispatcher reads. */
export interface GeminiFunctionCall {
  readonly id?: string;
  readonly name?: string;
  readonly args?: Record<string, unknown>;
}

/**
 * Structurally compatible with `FunctionResponse` from `@google/genai`: the value under
 * `response.output`, or the shared error body (`{ "error": { ... } }`) as `response`.
 */
export interface GeminiFunctionResponse {
  id?: string;
  name: string;
  response: { output: JsonValue } | { error: ToolErrorPayload['error'] };
}

/** Gemini function names: a letter or underscore first, at most 128 characters. */
const GEMINI_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_.:-]{0,127}$/;

export function toGeminiFunctionDeclaration(
  tool: AnyTool,
  options: GeminiExportOptions = {},
): Exported<GeminiFunctionDeclaration> {
  if (!GEMINI_NAME_PATTERN.test(tool.name)) {
    throw new ToolDefinitionError(
      tool.name,
      'Gemini function names must start with a letter or underscore',
    );
  }
  const declaration =
    options.schema === 'json-schema' ? withJsonSchema(tool) : withOpenApiSchema(tool);
  return tagExport(declaration, tool);
}

export function toGeminiFunctionDeclarations(
  tools: readonly AnyTool[],
  options: GeminiExportOptions = {},
): Exported<GeminiFunctionDeclaration>[] {
  return tools.map((tool) => toGeminiFunctionDeclaration(tool, options));
}

/** One `Tool` for `config.tools`, holding a function declaration per tool. */
export function toGeminiTool(
  tools: readonly AnyTool[],
  options: GeminiExportOptions = {},
): GeminiTool {
  return { functionDeclarations: toGeminiFunctionDeclarations(tools, options) };
}

/** Reads `functionCall` parts and writes `functionResponse` parts. */
export const geminiFormat: ToolCallFormat<GeminiFunctionCall, GeminiFunctionResponse> = {
  name: 'gemini',
  parse: (call) => ({
    id: call.id,
    name: call.name ?? '',
    args: call.args ?? {},
    argsEncoding: 'value',
  }),
  reply: (call: ParsedCall, outcome: CallOutcome) => ({
    ...(call.id === undefined ? {} : { id: call.id }),
    name: call.name,
    response: outcome.ok
      ? { output: toJsonValue(outcome.value) }
      : { error: toErrorPayload(outcome.error).error },
  }),
};

function withOpenApiSchema(tool: AnyTool): GeminiFunctionDeclaration {
  // `AnyTool` types `input` as `any` (see its definition); every tool's input is an InputSchema.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
  const parameters = toGeminiSchema(tool.name, toJsonSchemaFor(tool.input, 'openapi-3.0'));
  checkParameterNames(tool.name, parameters);
  const output = tool.output;
  return {
    name: tool.name,
    description: tool.description,
    parameters,
    ...(output === undefined
      ? {}
      : { response: toGeminiSchema(tool.name, toOutputJsonSchemaFor(output, 'openapi-3.0')) }),
  };
}

function withJsonSchema(tool: AnyTool): GeminiFunctionDeclaration {
  const output = tool.outputJsonSchema;
  return {
    name: tool.name,
    description: tool.description,
    parametersJsonSchema: providerSchema(tool.inputJsonSchema),
    ...(output === undefined ? {} : { responseJsonSchema: structuredClone(output) }),
  };
}
