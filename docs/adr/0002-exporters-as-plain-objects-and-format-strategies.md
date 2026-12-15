# 2. Exporters return plain objects; dispatch uses one strategy per format

Status: accepted (M2)

## Context

The library needs exporters to five targets, reverse dispatch from each target's call shape,
the same typed error everywhere, and no runtime dependency other than Zod. The SDKs change
monthly (Anthropic SDK 1.x, OpenAI SDK 7.x and AI SDK 7.x at the time of writing), so the less
of their surface this library touches at runtime, the less breaks.

## Decision

- **Adapter pattern, no SDK import where none is needed.** Anthropic, OpenAI (Chat Completions
  and Responses) and the Vercel AI SDK only need plain objects. Their exporters return objects
  typed structurally to match the SDK types; tests assert assignability with `satisfies` against
  the installed SDKs and drive the real clients with a fake `fetch` or the AI SDK mock model.
  Only LangChain (`tool()`, `ToolMessage`), MCP (request schemas) and the OpenAI Agents SDK
  (`tool()`) are imported, from their own entry points (`tool-once/langchain`, `tool-once/mcp`,
  `tool-once/openai-agents`), as optional peers. An Agents SDK function tool carries runtime
  behaviour (`invoke`, `needsApproval`, `isEnabled`, timeouts) that changes between releases, so
  it is built with the SDK's own `tool()` rather than copied as a plain object.
- **Strategy pattern for dispatch.** A `ToolCallFormat<Call, Reply>` port has two functions:
  `parse` a provider call into `{ id, name, args }` and `reply` with an outcome in the provider's
  shape. One `dispatch()` use case does lookup, JSON decoding, validation and execution for all
  of them, so error behaviour cannot drift between formats.
- **One error body.** Failures reply with `{"error":{"code","tool","message","issues"?}}` in every
  format (`is_error` on Anthropic, `isError` on MCP, `error-json` on the AI SDK, a `status:
"error"` `ToolMessage` on LangChain). `onError: 'throw'` raises the typed error instead.
- **The destructive flag travels with the export.** Where the format has a field for it, it is
  used: MCP `annotations.destructiveHint`, AI SDK and LangChain `metadata.destructive`, and
  `needsApproval` on the OpenAI Agents SDK, which pauses the run before the tool executes. Every
  export also carries its source tool under the `Symbol.for('tool-once.source')` key, which
  `JSON.stringify` skips (never sent to a provider) and object spread keeps;
  `isDestructive(exported)` and `inspect(...)` read it before anything runs.
- **AI SDK validation goes through `run`.** The AI SDK accepts any Standard Schema with a
  Standard JSON Schema converter. The exporter passes a schema that converts to the tool's JSON
  Schema (in the dialect the SDK asks for) and lets every value through, and `execute` calls
  `tool.run`, so invalid input becomes the library's own `ToolInputError` in a `tool-error` part.
- **The OpenAI Agents SDK validates through `run`.** Its runner executes tools itself, so the
  exported tool takes the JSON Schema non-strict (the SDK then only decodes the JSON) and calls
  `tool.run`; its `errorFunction` returns the shared error body for every library error, so the
  model reads the same text it would get from `dispatch`.
- **The Claude Agent SDK gets an in-process MCP server, served by `dispatch`.** The SDK takes
  tools as in-process MCP servers. Its `tool()` helper wants a Zod object shape and registers it
  with the MCP server, which then validates arguments before the handler runs and answers bad
  ones with its own error. `toClaudeAgentServer` instead creates the server with
  `createSdkMcpServer()` and no tools, and sets the `tools/list` and `tools/call` handlers on it,
  as `serveMcpTools` does: the model sees the exact JSON Schema, `destructiveHint` is set, and
  every failure is the shared error body. The SDK bundles its own MCP server class, so only its
  documented `instance` is used, through the MCP request handler API.
- **Gemini gets its schema subset, and a refusal instead of a lossy copy.** The Gemini API
  takes `parameters` as a restricted OpenAPI 3.0 `Schema` (upper-case types, int64 counts as
  strings, string enums only, no exclusive bounds, `multipleOf`, `$ref` or open maps). The
  exporter converts Zod's OpenAPI 3.0 output keyword by keyword and throws `ToolDefinitionError`
  for anything outside the subset, naming the keyword and the field: dropping a constraint would
  let the model send calls the tool then rejects. `{ schema: 'json-schema' }` sends the full JSON
  Schema as `parametersJsonSchema` for callers who want it. The schema types come from
  `@google/genai` as types only, because its `Type` is an enum that plain strings cannot satisfy;
  nothing from the SDK is loaded at runtime.
- **OpenAI `strict` is off by default, and opt-in.** Strict mode requires every property to be
  required and every object closed, which changes the schema the model sees. With
  `{ strict: true }` the exporter rewrites the schema (optional properties become nullable,
  `oneOf` becomes `anyOf`, `additionalProperties: false` everywhere) and throws
  `ToolDefinitionError` for what strict mode cannot express. The strict formats read `null` for an
  optional, non-nullable field as "left out" through the `normalizeArgs` step of the format port,
  so the Zod schema, defaults included, still decides what the tool receives.

## Consequences

- Exporting needs none of the SDKs installed; users install only the ones they use.
- Each export gets a fresh deep copy of the schema, so an SDK mutating its tool list cannot
  affect another export.
- LangChain and MCP servers that validate with the Zod schema themselves report their own error
  for arguments that fail before the tool runs; dispatching through `tool-once` gives the shared
  error body (see ADR 3).
