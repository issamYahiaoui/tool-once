# 3. Typed errors and reverse dispatch for LangChain and MCP

Status: accepted (M3)

## Context

Invalid arguments must produce the same typed error in every
format. LangChain's `tool()` and the MCP SDK's `McpServer.registerTool` both validate
arguments with the Zod schema themselves and report failures in their own way
(`ToolInputParsingException`; an `isError` result with a free-text message).

## Decision

- Four error classes share `ToolOnceError` and a stable `code`: `invalid_definition`,
  `invalid_arguments`, `execution_failed` and `unknown_tool` (new in M3, raised by the toolbox).
  `toErrorPayload` turns any of them into the one JSON body every format sends back.
- Malformed JSON arguments (OpenAI sends a string) and empty strings are handled in the
  dispatcher, not per format: `""` means `{}`, anything unparsable is `invalid_arguments` with
  a single issue of code `invalid_json`.
- MCP: `serveMcpTools(server, tools)` answers `tools/list` and `tools/call` itself through the
  dispatcher on an `McpServer` (or the low-level `Server`), instead of `registerTool`. The JSON
  Schema served is exactly the exported one and failures carry the shared body. Every tool sets
  `destructiveHint` explicitly, since MCP reads a missing hint as destructive.
- LangChain: `toLangChainTool` uses the official `tool()` factory with the Zod schema, so agents
  built on LangChain see a normal structured tool; LangChain parses first and then calls
  `tool.runParsed`. Dispatching `AIMessage.tool_calls` through `langChainFormat` instead gives
  `ToolMessage`s with `status: "error"` and the shared body.
- `inspect(tools, format, call)` returns `{ name, args, tool, destructive }` without running
  anything, the hook a confirmation layer (`agent-tool-confirm`) needs.
- `dispatch(..., { beforeRun })` runs that check inside dispatch without parsing the call twice.
  The hook gets the `InspectedCall` after the tool is found and the arguments validate, so it is
  never asked about a call that would fail anyway; returning `false` replies with a fifth code,
  `denied` (`ToolDeniedError`). Errors the hook throws are not mapped to `execution_failed`,
  because the tool never ran; `dispatch` rejects with them.

- An optional `output` schema on `defineTool` is checked inside `runParsed`, the path every
  format and every SDK-run export goes through, so a result that does not match raises a sixth
  code, `invalid_output` (`ToolOutputError`, with issues like `invalid_arguments`). The parsed
  result is what callers get, so unknown keys never reach a client that trusts the schema.

## Consequences

- Running tools through `dispatch` is the only path where every format behaves identically; the
  README says so, and the test `test/dispatch.test.ts` checks that the thrown errors and the
  reply bodies are identical across all six formats.
- A LangChain agent executing exported tools directly still gets LangChain's own parsing error.
