// OpenTelemetry (`@opentelemetry/api`), an optional peer loaded on first use. Spans follow the
// GenAI semantic conventions v0.1.0 `execute_tool` span (see docs/adr/0005).
import type * as OtelApi from '@opentelemetry/api';
import type { CallTracer, TracedCall, TracedOutcome } from '../application/tracing.js';

type Api = typeof OtelApi;

/** Instrumentation scope name for every span this library starts. */
export const TRACER_NAME = 'tool-once';

/** Tool calls run client-side in the caller's process: GenAI `gen_ai.tool.type` "function". */
const TOOL_TYPE = 'function';

// A variable specifier with ignore hints keeps bundlers from requiring the optional peer.
const API_MODULE = '@opentelemetry/api';

const importApi = (): Promise<unknown> =>
  import(/* webpackIgnore: true */ /* turbopackIgnore: true */ /* @vite-ignore */ API_MODULE);

/**
 * A `CallTracer` that wraps each call in an `execute_tool {tool}` span through the global
 * OpenTelemetry API. When `@opentelemetry/api` is not installed it records nothing; when it is
 * installed but no tracer provider is registered, the API hands out non-recording spans.
 * `load` exists for tests.
 */
export function createOtelTracer(load: () => Promise<unknown> = importApi): CallTracer {
  let api: Promise<Api | undefined> | undefined;
  const getApi = () =>
    (api ??= load().then(
      (module) => module as Api,
      () => undefined,
    ));
  return {
    trace: async (call, fn) => {
      const otel = await getApi();
      if (!otel) return fn();
      return otel.trace
        .getTracer(TRACER_NAME)
        .startActiveSpan(
          `execute_tool ${call.name}`,
          { kind: otel.SpanKind.INTERNAL, attributes: spanAttributes(call) },
          (span) => runInSpan(otel, span, fn),
        );
    },
  };
}

async function runInSpan<T extends TracedOutcome>(
  otel: Api,
  span: OtelApi.Span,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    const outcome = await fn();
    if (!outcome.ok) markFailed(otel, span, outcome.error.code);
    return outcome;
  } catch (error) {
    // Only a throwing `beforeRun` hook gets here; dispatch turns every other failure into an outcome.
    markFailed(otel, span, error instanceof Error ? error.name : 'Error');
    throw error;
  } finally {
    span.end();
  }
}

/**
 * GenAI v0.1.0 attributes. Arguments and results (`gen_ai.tool.call.arguments` / `.result`) are
 * opt-in in the convention and never recorded here.
 */
function spanAttributes(call: TracedCall): OtelApi.Attributes {
  return {
    'gen_ai.operation.name': 'execute_tool',
    'gen_ai.tool.name': call.name,
    'gen_ai.tool.type': TOOL_TYPE,
    ...(call.id === undefined ? {} : { 'gen_ai.tool.call.id': call.id }),
    ...(call.tool ? { 'gen_ai.tool.description': call.tool.description } : {}),
    'tool_once.call.format': call.format,
    ...(call.tool ? { 'tool_once.tool.destructive': call.tool.destructive } : {}),
  };
}

/**
 * `error.type` is the tool-once error code (`invalid_arguments`, `unknown_tool`, `denied`,
 * `execution_failed`, `invalid_output`). No status description: an execution error message can
 * carry user data.
 */
function markFailed(otel: Api, span: OtelApi.Span, errorType: string): void {
  span.setAttribute('error.type', errorType);
  span.setStatus({ code: otel.SpanStatusCode.ERROR });
}

/** The default tracer `dispatch` uses. */
export const otelTracer: CallTracer = createOtelTracer();
