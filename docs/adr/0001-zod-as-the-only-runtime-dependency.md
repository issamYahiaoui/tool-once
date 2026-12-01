# 1. Zod 4 as the only runtime dependency, as a peer

Status: accepted (M1)

## Context

The spec allows one runtime dependency: Zod. Every SDK (Anthropic, OpenAI, Vercel AI SDK,
LangChain JS, MCP) is an optional peer. Tool input schemas are written by the user with their
own copy of Zod, and Zod 4 ships `z.toJSONSchema`, so no converter library is needed.

## Decision

- `zod` `^4.0.0` is a `peerDependency`, not a `dependency`, so the user's schemas and ours come
  from the same installation.
- The arguments JSON Schema is produced once in `defineTool` with
  `z.toJSONSchema(input, { io: 'input' })`: the input side is what the model must send
  (fields with defaults are optional). `$schema` is dropped because several providers reject it.
- Definitions are validated eagerly. A name must match `^[a-zA-Z0-9_-]{1,64}$`, the
  intersection of Anthropic (`{1,128}`), OpenAI (`{1,64}`) and MCP (also allows `.`). The input
  must convert to a JSON Schema whose root is `"type": "object"`. Failures throw
  `ToolDefinitionError` at definition time rather than at the first provider call.

## Consequences

- Zod 3 schemas are rejected with a clear error.
- Types JSON Schema cannot express (`z.date()`, `z.bigint()`, `z.custom()`) cannot be tool
  inputs; use `z.iso.datetime()` or strings instead.
- Exporters (M2, M3) adapt `inputJsonSchema` per target instead of re-running conversion.
