# 5. OpenTelemetry `execute_tool` spans from dispatch

Status: accepted (backlog: OpenTelemetry spans)

## Context

STANDARDS 4.7 asks for OpenTelemetry with the GenAI semantic conventions and the span name
`execute_tool {tool}` for tool calls. `dispatch` is the one place every format passes through.
SPEC allows no runtime dependency other than Zod, and a library must not record anything unless
the application has set up OpenTelemetry.

## Decision

- Conventions pinned to **`open-telemetry/semantic-conventions-genai` v0.1.0**
  (`docs/gen-ai/execute-tool.md`, still marked Development). A new release is adopted by a new ADR.
- `dispatch` wraps each call in a `CallTracer` port (`src/application/tracing.ts`). The default
  adapter (`src/adapters/otel.ts`) imports `@opentelemetry/api` lazily on the first call, through
  a specifier bundlers are told to ignore, and caches the result. The package is an optional peer.
  - Not installed: the import fails once and calls run untraced.
  - Installed, no tracer provider: the API's no-op tracer; no spans are exported.
  - Installed with a provider: one span per call through `startActiveSpan`, so spans a tool
    starts (an LLM call, an HTTP request) become its children.
- `dispatch` imports this default adapter directly. It is the only import from `application`
  into `adapters`: a library has no composition root every caller goes through. `tracer` in
  `DispatchOptions` replaces it (`noopTracer` disables it).
- Span: name `execute_tool {gen_ai.tool.name}`, kind `INTERNAL`, scope `tool-once`. Attributes:
  `gen_ai.operation.name` = `execute_tool`, `gen_ai.tool.name`, `gen_ai.tool.type` = `function`,
  `gen_ai.tool.call.id` only when the format supplies one, `gen_ai.tool.description` when the
  tool is known, plus `tool_once.call.format` and `tool_once.tool.destructive`.
- Errors: status `ERROR` and `error.type` set to the tool-once error code (`invalid_arguments`,
  `unknown_tool`, `denied`, `execution_failed`), or the error's class name when a `beforeRun` hook
  throws. No status description, because an execution error message can carry user data.
- Not recorded: `gen_ai.tool.call.arguments` and `gen_ai.tool.call.result` (opt-in in the
  convention; prompts and results are off by default per STANDARDS 4.7). The
  `gen_ai.execute_tool.exception` log event and the `gen_ai.execute_tool.duration` metric are
  left for later.

## Consequences

- Applications that already run the OpenTelemetry SDK get tool spans with no code change.
- The first dispatch pays one dynamic import; later calls pay one resolved promise.
- `test/tracing.test.ts` checks the spans with an in-memory exporter, and the untraced paths
  with an injected loader that fails and with no registered provider.
