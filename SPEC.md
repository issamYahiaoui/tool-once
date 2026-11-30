# Spec: tool-once

Read `STANDARDS.md` first; it applies to everything here.

## `tool-once` — 🧰 Once

**Pitch.** Define an agent tool once in TypeScript; use it in every SDK and over MCP.

**Why it exists.** In Python, FastMCP already is the hub. In TypeScript, the main adapter
library was archived in February 2026, and three private codebases reviewed for this plan
each duplicated tool definitions across their agent, MCP and API layers.

**Stack.** TypeScript library, Zod, pnpm, Vitest.

**Scope.**
- `defineTool({ name, description, input: zodSchema, execute })`.
- Exporters: Anthropic SDK, OpenAI SDK (Responses and Chat Completions), Vercel AI SDK, LangChain JS, MCP tool definition.
- Reverse dispatch: take a tool call in any of those formats, validate the arguments, run the function, return the result in that format.
- A `destructive` flag carried into every export, for `agent-tool-confirm` to act on.
- Example: one tool file used by three SDKs and an MCP server, with a small Next.js page that calls each and shows the same result.

**Out of scope.** Python (use FastMCP), tool discovery or search, an agent loop.

**Acceptance.**
- Round-trip test per target format: export, simulate the provider's call shape, dispatch, compare.
- Invalid arguments produce the same typed error in every format.
- No runtime dependency other than Zod; each SDK is an optional peer.

**Milestones**
- [ ] M1 `defineTool`, types, CI, package skeleton
- [ ] M2 Exporters for Anthropic, OpenAI and Vercel AI SDK with round-trip tests
- [ ] M3 LangChain JS and MCP exporters, reverse dispatch, typed errors
- [ ] M4 Example app (three SDKs + MCP server + Next.js page)
- [ ] M5 README per the standard, logo and banner, ADRs
