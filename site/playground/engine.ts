// The playground's logic, kept free of the DOM so it runs (and is tested) in Node as well as in
// the browser. Everything here calls the library itself: the definition goes through
// `defineTool`, every export through the real exporters, every call through `dispatch`.
import * as z from 'zod';
import {
  defineTool,
  dispatch,
  ToolOnceError,
  type AnyTool,
  type CallTracer,
  type ToolCallFormat,
  type ToolErrorCode,
} from '../../src/index.js';
import { aiSdkFormat, toAiSdkTool, type AiSdkToolCall } from '../../src/ai.js';
import { anthropicFormat, toAnthropicTool, type AnthropicToolUse } from '../../src/anthropic.js';
import {
  geminiFormat,
  toGeminiFunctionDeclaration,
  type GeminiFunctionCall,
} from '../../src/gemini.js';
import { langChainFormat, toLangChainTool, type LangChainToolCall } from '../../src/langchain.js';
import { mcpFormat, toMcpTool, type McpToolCall } from '../../src/mcp.js';
import {
  openAIChatFormat,
  openAIResponsesFormat,
  toOpenAIChatTool,
  toOpenAIResponsesTool,
  type OpenAIChatToolCall,
  type OpenAIResponsesFunctionCall,
} from '../../src/openai.js';

/** How long one call may run before the playground stops waiting for it. */
export const CALL_TIMEOUT_MS = 3000;

const CALL_ID = 'call_01';

export type Compiled =
  { readonly ok: true; readonly tool: AnyTool } | { readonly ok: false; readonly message: string };

export type ParsedArgs =
  { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly message: string };

/** One SDK or protocol: how a definition is exported and what a call and its reply look like. */
export interface Target {
  readonly id: string;
  readonly label: string;
  readonly exportView: (tool: AnyTool) => unknown;
  readonly callFor: (name: string, args: unknown) => unknown;
  readonly run: (tool: AnyTool, call: unknown, options: RunOptions) => Promise<RunResult>;
}

export interface RunOptions {
  /** Deny destructive calls through the `beforeRun` hook, as a confirmation layer would. */
  readonly denyDestructive: boolean;
  readonly timeoutMs?: number;
}

export type RunResult =
  | { readonly status: 'ok'; readonly reply: unknown }
  | { readonly status: 'error'; readonly code: ToolErrorCode; readonly reply: unknown }
  | { readonly status: 'timeout' };

/**
 * Evaluates a `defineTool({ ... })` expression with `z` and `defineTool` in scope. The code is
 * what the visitor typed into their own browser tab; it is never sent anywhere.
 */
export function compileDefinition(source: string): Compiled {
  let value: unknown;
  try {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval -- running the visitor's own definition is the point of the playground.
    const evaluate = new Function('z', 'defineTool', `"use strict";\nreturn (${source}\n);`) as (
      zod: typeof z,
      define: typeof defineTool,
    ) => unknown;
    value = evaluate(z, defineTool);
  } catch (error) {
    return { ok: false, message: describeError(error) };
  }
  if (!isTool(value)) {
    return { ok: false, message: 'The definition must be a defineTool({ ... }) expression.' };
  }
  return { ok: true, tool: value };
}

export function parseArgs(text: string): ParsedArgs {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch (error) {
    return { ok: false, message: `Arguments are not valid JSON: ${describeError(error)}` };
  }
}

/** Plain JSON view of a value: symbols, functions and class prototypes dropped. */
export function toJson(value: unknown): unknown {
  // `JSON.stringify` returns undefined for undefined and functions, despite its declared type.
  const text = JSON.stringify(value) as string | undefined;
  return text === undefined ? null : (JSON.parse(text) as unknown);
}

function format<Call, Reply>(
  id: string,
  label: string,
  exportView: (tool: AnyTool) => unknown,
  callFor: (name: string, args: unknown) => Call,
  callFormat: ToolCallFormat<Call, Reply>,
  replyView: (reply: Reply) => unknown = toJson,
): Target {
  return {
    id,
    label,
    exportView,
    callFor,
    run: (tool, call, options) => runCall(tool, callFormat, call as Call, replyView, options),
  };
}

export const TARGETS: readonly Target[] = [
  format(
    'anthropic',
    'Anthropic Messages',
    (tool) => toJson(toAnthropicTool(tool)),
    (name, input): AnthropicToolUse => ({ type: 'tool_use', id: CALL_ID, name, input }),
    anthropicFormat,
  ),
  format(
    'openai-chat',
    'OpenAI Chat Completions',
    (tool) => toJson(toOpenAIChatTool(tool)),
    (name, args): OpenAIChatToolCall => ({
      id: CALL_ID,
      type: 'function',
      function: { name, arguments: JSON.stringify(args) },
    }),
    openAIChatFormat,
  ),
  format(
    'openai-responses',
    'OpenAI Responses',
    (tool) => toJson(toOpenAIResponsesTool(tool)),
    (name, args): OpenAIResponsesFunctionCall => ({
      type: 'function_call',
      call_id: CALL_ID,
      name,
      arguments: JSON.stringify(args),
    }),
    openAIResponsesFormat,
  ),
  format(
    'ai-sdk',
    'Vercel AI SDK',
    (tool) => {
      const exported = toAiSdkTool(tool);
      return {
        description: exported.description,
        // What the SDK sends to the model, read through the Standard JSON Schema interface.
        inputSchema: exported.inputSchema['~standard'].jsonSchema.input({ target: 'draft-07' }),
        metadata: exported.metadata,
      };
    },
    (toolName, input): AiSdkToolCall => ({
      type: 'tool-call',
      toolCallId: CALL_ID,
      toolName,
      input,
    }),
    aiSdkFormat,
  ),
  format(
    'langchain',
    'LangChain JS',
    (tool) => {
      const exported = toLangChainTool(tool);
      return {
        name: exported.name,
        description: exported.description,
        // LangChain keeps the Zod schema itself; shown here as the JSON Schema it binds.
        schema: tool.inputJsonSchema,
        metadata: exported.metadata,
      };
    },
    (name, args): LangChainToolCall => ({ type: 'tool_call', id: CALL_ID, name, args }),
    langChainFormat,
    (message) => ({
      role: 'tool',
      tool_call_id: message.tool_call_id,
      name: message.name,
      content: message.content,
      status: message.status,
    }),
  ),
  format(
    'mcp',
    'MCP',
    (tool) => toJson(toMcpTool(tool)),
    (name, args): McpToolCall => ({ name, arguments: args as Record<string, unknown> }),
    mcpFormat,
  ),
  format(
    'gemini',
    'Google Gemini',
    geminiExportView,
    (name, args): GeminiFunctionCall => ({
      id: CALL_ID,
      name,
      args: args as Record<string, unknown>,
    }),
    geminiFormat,
  ),
];

/**
 * The Gemini declaration in its default schema subset. A definition the subset cannot express
 * shows the export error instead, since that is what the exporter would throw.
 */
function geminiExportView(tool: AnyTool): unknown {
  try {
    return toJson(toGeminiFunctionDeclaration(tool));
  } catch (error) {
    if (!(error instanceof ToolOnceError)) throw error;
    return { error: { code: error.code, message: error.message } };
  }
}

async function runCall<Call, Reply>(
  tool: AnyTool,
  callFormat: ToolCallFormat<Call, Reply>,
  call: Call,
  replyView: (reply: Reply) => unknown,
  options: RunOptions,
): Promise<RunResult> {
  let error: ToolOnceError | undefined;
  // Records how the call ended, so the page can show the error code next to the reply.
  const tracer: CallTracer = {
    trace: async (_call, fn) => {
      const outcome = await fn();
      if (!outcome.ok) error = outcome.error;
      return outcome;
    },
  };
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? CALL_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<RunResult>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ status: 'timeout' });
    }, timeoutMs);
  });
  const reply = dispatch([tool], callFormat, call, {
    tracer,
    signal: controller.signal,
    beforeRun: (inspected) => !(options.denyDestructive && inspected.destructive),
  }).then((value): RunResult =>
    error
      ? { status: 'error', code: error.code, reply: replyView(value) }
      : { status: 'ok', reply: replyView(value) },
  );
  try {
    return await Promise.race([reply, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function isTool(value: unknown): value is AnyTool {
  return (
    typeof value === 'object' &&
    value !== null &&
    'name' in value &&
    'run' in value &&
    'inputJsonSchema' in value &&
    typeof value.run === 'function'
  );
}

function describeError(error: unknown): string {
  if (error instanceof ToolOnceError) return error.message;
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}
