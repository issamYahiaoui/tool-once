<p align="center">
  <img src="assets/banner-light.svg#gh-light-mode-only" alt="Once: define an agent tool once in TypeScript; use it in every SDK and over MCP." width="100%">
  <img src="assets/banner-dark.svg#gh-dark-mode-only" alt="Once: define an agent tool once in TypeScript; use it in every SDK and over MCP." width="100%">
</p>

# 🧰 Once

Define an agent tool once in TypeScript; use it in the Anthropic, OpenAI, OpenAI Agents, Claude Agent, Google Gemini, Vercel AI SDK and LangChain SDKs and over MCP.

**[Try it in your browser](https://tool-once.mr-issam-yahiaoui.workers.dev/playground/)**: edit a
tool definition, see what each SDK receives, and dispatch a call in every format. No install, no
key; nothing you type leaves the page.

[![CI](https://github.com/issamYahiaoui/tool-once/actions/workflows/ci.yml/badge.svg)](https://github.com/issamYahiaoui/tool-once/actions/workflows/ci.yml)
![Node 22+](https://img.shields.io/badge/node-%E2%89%A522-339933)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

<p align="center">
  <img src="assets/demo.gif" alt="The example page sends 'What is the weather in Tokyo?' through the Anthropic SDK, the OpenAI SDK, the Vercel AI SDK and MCP; all four cards show the same get_weather result." width="100%">
</p>

[Walkthrough video (1.5 min)](docs/walkthrough.mp4) · [Still image](assets/demo.png) ·
Live site: [tool-once.mr-issam-yahiaoui.workers.dev](https://tool-once.mr-issam-yahiaoui.workers.dev),
deployed to Cloudflare by CI after each release ([`site/`](site/)).

## Quickstart

```sh
git clone https://github.com/issamYahiaoui/tool-once && cd tool-once
pnpm install
pnpm demo   # one tool file, four SDKs, one result; no API keys needed
```

Then, in your own code:

```ts
import * as z from 'zod';
import { defineTool, dispatchAll } from 'tool-once';
import { anthropicFormat, toAnthropicTools } from 'tool-once/anthropic';

const getWeather = defineTool({
  name: 'get_weather',
  description: 'Current weather for a city.',
  input: z.object({ city: z.string(), unit: z.enum(['celsius', 'fahrenheit']).default('celsius') }),
  execute: ({ city, unit }) => ({ city, unit, temperature: 21 }),
});

const message = await anthropic.messages.create({ model, max_tokens: 1024, messages, tools: toAnthropicTools([getWeather]) });
const toolUses = message.content.filter((block) => block.type === 'tool_use');
const results = await dispatchAll([getWeather], anthropicFormat, toolUses); // tool_result blocks
```

| Target | Export | Reverse dispatch (call in, reply out) |
|---|---|---|
| Anthropic Messages | `toAnthropicTools` from `tool-once/anthropic` | `anthropicFormat`: `tool_use` → `tool_result` |
| OpenAI Chat Completions | `toOpenAIChatTools` from `tool-once/openai` | `openAIChatFormat`: `tool_calls[]` → `role: "tool"` message |
| OpenAI Responses | `toOpenAIResponsesTools` from `tool-once/openai` | `openAIResponsesFormat`: `function_call` → `function_call_output` |
| Vercel AI SDK | `toAiSdkTools` from `tool-once/ai` (a `ToolSet`) | `aiSdkFormat`: `tool-call` part → `tool-result` part |
| LangChain JS | `toLangChainTools` from `tool-once/langchain` | `langChainFormat`: `AIMessage.tool_calls[]` → `ToolMessage` |
| MCP | `toMcpTools`, `serveMcpTools(server, tools)` from `tool-once/mcp` | `mcpFormat`: `tools/call` params → `CallToolResult` |
| OpenAI Agents SDK | `toOpenAIAgentsTools` from `tool-once/openai-agents` | Run by the SDK's runner; its calls are Responses `function_call` items |
| Claude Agent SDK | `toClaudeAgentServer(tools)` from `tool-once/claude-agent` | An in-process MCP server; its calls are answered by `mcpFormat` |
| Google Gemini | `toGeminiTool(tools)` (`functionDeclarations`) from `tool-once/gemini` | `geminiFormat`: `functionCall` part → `functionResponse` part |

Every export carries the `destructive` flag (`annotations.destructiveHint` on MCP and the Claude Agent SDK, `metadata` on
the AI SDK and LangChain, `needsApproval` on the OpenAI Agents SDK, and a non-serialised marker
everywhere, read with `isDestructive()`).
`inspect(tools, format, call)` reads a call without running it. To confirm inside `dispatch`
instead, pass a `beforeRun` hook: it receives the same inspected call after the arguments are
validated, and returning `false` skips the tool and replies with a `denied` error in that format.

```ts
const reply = await dispatch(tools, anthropicFormat, toolUse, {
  beforeRun: (call) => !call.destructive || askUser(call.name, call.args),
});
```

OpenAI exports are non-strict by default. Pass `{ strict: true }` to turn on OpenAI strict mode,
so the model's arguments always match the schema: every property becomes required, a property
that was optional becomes nullable, and every object gets `additionalProperties: false`. Dispatch
those calls with `openAIChatStrictFormat` or `openAIResponsesStrictFormat`, which read `null` for
an optional field as "left out", so Zod defaults still apply. A schema strict mode cannot express
(records, open objects, tuples) throws `ToolDefinitionError` at export.

```ts
const tools = toOpenAIChatTools([getWeather], { strict: true }); // unit: ["string", "null"]
const replies = await dispatchAll([getWeather], openAIChatStrictFormat, toolCalls);
```

Give a tool an `output` schema and every run checks its result against it, so a client can
trust the shape. A result that does not match fails with `ToolOutputError` (code
`invalid_output`, with issues, in the same error body as everything else) instead of reaching the
model. The schema is exported as MCP `outputSchema` (object roots only, as MCP requires; replies
then carry a matching `structuredContent`), as the AI SDK `outputSchema`, and as OpenAI Responses
`output_schema` and as Gemini `response`. Chat Completions and Anthropic have no field for it.

```ts
const forecast = defineTool({
  name: 'forecast',
  description: 'Daily highs for a city.',
  input: z.object({ city: z.string() }),
  output: z.object({ city: z.string(), highs: z.array(z.number()) }),
  execute: async ({ city }) => ({ city, highs: await highsFor(city) }),
});
```

LangChain agents run exported tools themselves, and by default LangChain validates the
arguments first, raising its own `ToolInputParsingException`. Export with
`{ validation: 'tool-once' }` and LangChain passes the arguments through to `tool.run` instead:
an invalid call, a failure or a bad result comes back to the agent as a `ToolMessage` with
`status: "error"` and the shared error body, exactly what `dispatch` replies. The model sees the
same schema in both modes.

```ts
const tools = toLangChainTools([getWeather], { validation: 'tool-once' });
const reply = await tools[0].invoke(aiMessage.tool_calls[0]); // ToolMessage, success or error
```

The OpenAI Agents SDK runs tools inside its own agent loop, so `toOpenAIAgentsTools` returns
function tools built with the SDK's `tool()`. tool-once validates the arguments, and an invalid
call, a failure or a bad result goes back to the model as the shared error body, the same text
`dispatch` replies. A destructive tool gets `needsApproval: true`, so the run stops with an
interruption before it executes. `{ strict: true }` works as for the other OpenAI exports, and an
object `output` schema is sent as the Responses `output_schema`.

```ts
import { Agent, run } from '@openai/agents';
import { toOpenAIAgentsTools } from 'tool-once/openai-agents';

const agent = new Agent({ name: 'files', tools: toOpenAIAgentsTools([getWeather, deleteFile]) });
const result = await run(agent, 'Delete /tmp/report.txt');
for (const call of result.interruptions) result.state.approve(call); // after asking a person
const resumed = await run(agent, result.state);
```

The Claude Agent SDK takes tools as in-process MCP servers. `toClaudeAgentServer(tools)` builds
one with the SDK's `createSdkMcpServer()` and answers `tools/list` and `tools/call` the same way
`serveMcpTools` does, so the model gets the tool's JSON Schema and an invalid call, a failure or
a bad result comes back as the shared error body (the SDK's own `tool()` helper would reject bad
arguments with an MCP validation error first). Destructive tools carry `destructiveHint`. The
model sees each tool as `mcp__<server name>__<tool>`; the server name defaults to `tool-once`.
Pass `{ alwaysLoad: true }` to keep the tools in the prompt instead of behind tool search.

```ts
import { query } from '@anthropic-ai/claude-agent-sdk';
import { toClaudeAgentServer } from 'tool-once/claude-agent';

for await (const message of query({
  prompt: 'What is the weather in Paris?',
  options: {
    mcpServers: { weather: toClaudeAgentServer([getWeather], { name: 'weather' }) },
    allowedTools: ['mcp__weather__get_weather'],
  },
})) {
  if (message.type === 'result' && message.subtype === 'success') console.log(message.result);
}
```

Gemini takes function declarations whose `parameters` use its own subset of the OpenAPI 3.0
schema (upper-case types, no `exclusiveMinimum`, `multipleOf`, `$ref` or open maps, string enums
only). `toGeminiTool(tools)` converts each tool's Zod schema to that subset and throws
`ToolDefinitionError` at export, naming the keyword and the field, when it cannot be expressed, so
a constraint is never dropped silently. Export with `{ schema: 'json-schema' }` to send the full
JSON Schema as `parametersJsonSchema` instead. An `output` schema goes out as `response` (or
`responseJsonSchema`). `geminiFormat` replies with `{ output }` on success and the shared error
body (`{ error }`) on failure, the two keys the Gemini API reads.

```ts
import { GoogleGenAI } from '@google/genai';
import { geminiFormat, toGeminiTool } from 'tool-once/gemini';

const config = { tools: [toGeminiTool([getWeather])] };
const response = await ai.models.generateContent({ model, contents, config });
const replies = await dispatchAll([getWeather], geminiFormat, response.functionCalls ?? []);
contents.push(response.candidates[0].content, {
  role: 'user',
  parts: replies.map((functionResponse) => ({ functionResponse })),
});
```

Every `dispatch` is traced as an OpenTelemetry `execute_tool {tool}` span (GenAI semantic
conventions v0.1.0) when `@opentelemetry/api` is installed and a tracer provider is registered.
The span carries `gen_ai.tool.name`, `gen_ai.tool.call.id`, `gen_ai.tool.description` and, on
failure, `error.type` set to the error code; arguments and results are never recorded. Without
the package nothing is loaded and nothing is recorded; pass `tracer: noopTracer` to opt out per
call.

## Headline number

Dispatching a call costs about 2 µs per call on top of the tool itself, in every format
(validation included; `tool.run` alone is about 1 µs). Reproduce with `make bench`; the full
table, machine and commit are below.

## By the numbers

Generated by `make stats` from [`stats.json`](stats.json) and [`bench/results.json`](bench/results.json);
CI fails when they are out of date.

<!-- STATS:START -->
| Metric | Value | How it was measured |
|---|---|---|
| Library source | 1715 lines of TypeScript in 28 files | `cloc` on tracked files in `src/` (code lines, no blanks or comments) |
| Tests | 200 tests in 3163 lines | Vitest, `test/` and `examples/app/test/` |
| Line coverage | 98.9 % of `src/` | `vitest run --coverage` (v8) |
| Test suite wall time | 7.7 s | `make stats`, including type tests and the example's end-to-end test |
| Example app | 703 lines in 23 files | `cloc` on tracked files in `examples/`, without tests |
| Runtime dependencies | 0 direct; 1 required peer (zod) | `package.json`; @anthropic-ai/claude-agent-sdk, @google/genai, @langchain/core, @modelcontextprotocol/sdk, @openai/agents, @opentelemetry/api are optional peers, loaded only by the entry point or feature that uses them |
| Bundle size, core | 20.1 kB (5.7 kB gzip) | `dist/index.js` and its relative imports, unminified |
| Bundle size, per target | anthropic 2.8 kB, openai 5.6 kB, ai 3.2 kB, langchain 2.5 kB, mcp 5.9 kB, openai-agents 5.7 kB, claude-agent 6.4 kB, gemini 4.7 kB gzip | each entry point with the core it imports |
| Example app image | 409.8 MB | `docker image inspect` on `examples/app/Dockerfile` (node:22-slim) |
| Dispatch time per call | p50 2.57–3.02 µs, p95 3.75–7.97 µs across 7 formats | `make bench`: 50 runs × 1000 calls after 5 warm-up runs; `tool.run` alone is p50 0.91 µs |
| Export time per tool | p50 0.20–63.61 µs, p95 0.51–80.16 µs across 9 targets | `make bench`, same method |

Benchmark machine: Intel(R) Xeon(R) Processor @ 2.10GHz (4 cores), linux x64, Node v22.23.5, commit `160af69`, 2026-12-15. Raw results: [`bench/results.json`](bench/results.json).

| Target | Export p50 / p95 (µs) | Dispatch p50 / p95 (µs) |
|---|---|---|
| Anthropic | 2.65 / 3.71 | 2.78 / 7.11 |
| OpenAI Chat | 2.75 / 3.28 | 2.57 / 3.99 |
| OpenAI Responses | 2.92 / 3.24 | 2.59 / 3.75 |
| Vercel AI SDK | 0.20 / 0.51 | 2.85 / 3.92 |
| LangChain | 0.28 / 0.67 | 2.60 / 3.83 |
| MCP | 2.78 / 3.19 | 3.02 / 4.35 |
| OpenAI Agents SDK | 4.10 / 9.35 | – |
| Claude Agent SDK | 63.61 / 80.16 | – |
| Gemini | 9.53 / 10.71 | 2.86 / 7.97 |
<!-- STATS:END -->

## How it works

```mermaid
flowchart LR
  D["defineTool()<br>name, description,<br>Zod input, execute"] --> T["Tool<br>inputJsonSchema<br>run() / runParsed()"]
  T --> E["Exporters<br>(adapters)"]
  E --> A[Anthropic] & O[OpenAI] & V[AI SDK] & L[LangChain] & M[MCP] & G[Gemini]
  A & O & V & L & M & G -- "tool call" --> F["ToolCallFormat.parse<br>(strategy per format)"]
  F --> X["dispatch()<br>lookup, decode JSON,<br>validate, execute"]
  X --> R["ToolCallFormat.reply<br>result or shared error body"]
  R -- "tool result" --> A & O & V & L & M & G
```

- `src/core` is the domain: `defineTool`, typed errors, the JSON Schema conversion (Zod 4's own
  `z.toJSONSchema`) and result encoding. No SDK imports.
- `src/application` holds the toolbox and the `dispatch` use case, which reads calls through a
  `ToolCallFormat` port.
- `src/adapters` has one file per SDK. Anthropic, OpenAI, Gemini and the AI SDK need no import at all
  (plain objects, checked against the SDK types in tests); LangChain, MCP and the OpenAI and Claude
  Agent SDKs import their SDK from their own entry points, so a user who never imports `tool-once/mcp`
  never loads it.

## Design decisions and tradeoffs

- **Zod 4 is the only peer.** Schemas are written once in Zod; JSON Schema is derived once at
  definition time and copied per export ([ADR 1](docs/adr/0001-zod-as-the-only-runtime-dependency.md)).
- **Plain objects and one dispatcher.** Exporters return the provider's own shapes, and every
  format goes through the same `dispatch`, so error behaviour cannot drift between SDKs
  ([ADR 2](docs/adr/0002-exporters-as-plain-objects-and-format-strategies.md)).
- **One error body.** Invalid arguments, unknown tools, denied calls, failures and results that
  break the output schema reply with the same
  `{"error":{"code","tool","message","issues"}}` in every format, or throw the same typed error
  with `onError: 'throw'` ([ADR 3](docs/adr/0003-typed-errors-and-reverse-dispatch.md)).
- **OpenAI `strict` is opt-in.** Strict mode forces every field to be required, so optional
  fields are exported as nullable and a matching format maps `null` back to "left out" before Zod
  validates. It stays off by default because it rejects records and open objects, and because the
  non-strict schema is the tool's exact contract.
- **Releases and numbers are generated.** semantic-release cuts versions below 1.0.0 from
  conventional commits; the README numbers come from scripts
  ([ADR 4](docs/adr/0004-generated-numbers-and-releases.md)).
- **Tracing through an optional peer.** `@opentelemetry/api` is imported lazily on the first
  dispatch, so the one-runtime-dependency rule holds; the pinned convention version is recorded in
  [ADR 5](docs/adr/0005-opentelemetry-execute-tool-spans.md).
- **ES modules only, checked as packed.** Every entry point has `types` and `import` conditions
  and nothing for `require`, since Node 22 and every supported SDK load ES modules. CI packs the
  package and runs [publint](https://publint.dev) and
  [Are the types wrong?](https://github.com/arethetypeswrong/arethetypeswrong.github.io) with its
  `esm-only` profile on the tarball, so a broken `exports` map or a missing declaration file
  fails a pull request instead of a release.
- **The playground runs the library, not a copy.** The browser page bundles `src/` with esbuild
  and calls the real exporters and `dispatch`; no model is called and nothing typed leaves the
  tab ([ADR 6](docs/adr/0006-browser-playground.md)).

## Comparison

| Tool | What it does well | Where tool-once differs |
|---|---|---|
| [OpenAI `zodFunction`](https://github.com/openai/openai-node/blob/master/helpers.md) | Strict-mode function tools with parsed arguments, for OpenAI only | One definition for eight targets; strict mode is opt-in and turns optional fields into nullable ones instead of rejecting them |
| [Anthropic `betaZodTool`](https://github.com/anthropics/anthropic-sdk-typescript) | Zod tools for the Anthropic tool runner | Works with plain `messages.create` and the other targets |
| [Vercel AI SDK `tool()`](https://ai-sdk.dev/docs/foundations/tools) | Tools for any model the AI SDK supports, with approvals and streaming | Exports to the AI SDK too, but also to raw SDKs and MCP |
| [OpenAI Agents SDK `tool()`](https://openai.github.io/openai-agents-js/guides/tools/) | Function tools with approvals, guardrails and timeouts inside the SDK's agent loop | Exports to it with `needsApproval` from `destructive`, and the same tool also serves the raw SDKs and MCP |
| [Claude Agent SDK `tool()` and `createSdkMcpServer()`](https://code.claude.com/docs/en/agent-sdk/custom-tools) | In-process MCP tools for the Claude Code agent loop, with permissions and hooks | Builds the same in-process server from a tool-once tool, with the shared error body instead of the MCP validation error |
| [Google Gen AI SDK function calling](https://ai.google.dev/gemini-api/docs/function-calling) | Function declarations written by hand, or `mcpToTool()` to call an MCP client's tools | Generates the declarations from Zod, rejects what the schema subset cannot express, and validates each call before it runs |
| [LangChain `tool()`](https://js.langchain.com/docs/how_to/custom_tools/) | Tools inside LangChain and LangGraph agents, with conversion to OpenAI format | Not tied to a framework; same error body everywhere |
| [MCP TypeScript SDK `registerTool`](https://github.com/modelcontextprotocol/typescript-sdk) | The reference way to write an MCP server | Serves the same tools over MCP that your agent calls in process |
| [FastMCP](https://github.com/jlowin/fastmcp) (Python) | The hub for Python tools, consumed over MCP | TypeScript only; use FastMCP in Python |

If you only ever target one SDK, its own helper is the better choice.

## When not to use this

- You use one SDK and do not plan to add another or expose tools over MCP.
- You need Anthropic `strict` tool inputs: only the OpenAI exports have a strict mode.
- Your tool takes non-object arguments, or types JSON Schema cannot express (`z.date()`, `z.bigint()`); these are rejected at definition time.
- You write Python (use FastMCP), or you need tool discovery, search or an agent loop: out of scope.

> [!WARNING]
> LangChain tools exported with the default settings are validated by LangChain, which raises its
> own error for bad arguments. Export with `{ validation: 'tool-once' }` to get the shared error
> body there too.

## Development

`make lint typecheck test` runs everything CI runs, with no API keys. `make stats` and
`make bench` regenerate the numbers; `make demo-assets` re-records the demo GIF and the
walkthrough video; `make check-package` packs the package and checks its `exports` and types
for every entry point; `make playground` builds the site and drives the browser playground
([`site/playground`](site/playground)) in Chromium; `docker compose up` serves the example page
on port 3000.
See [`examples/app`](examples/app) for the example and [`CHANGELOG.md`](CHANGELOG.md) for releases.

The fakes in `test/` prove the shapes the SDK types allow, not what the APIs accept.
`make test-live` (`pnpm test:live`) checks that against the real APIs: for Anthropic, OpenAI
(Chat Completions in strict mode, and Responses) and Gemini it sends the exported tools with the
tool choice forced, dispatches the call the model makes, and sends back both a result and the
shared error body. Each provider runs only when its key is set (`ANTHROPIC_API_KEY`,
`OPENAI_API_KEY`, `GEMINI_API_KEY` or `GOOGLE_API_KEY`) and is skipped otherwise. The usual base
URL variables point it at a gateway, and `TOOL_ONCE_LIVE_ANTHROPIC_MODEL`,
`TOOL_ONCE_LIVE_OPENAI_MODEL` and `TOOL_ONCE_LIVE_GEMINI_MODEL` pick the models. CI runs it on
`main` for the providers whose key is set as a secret.

## Contributing

Bug reports and ideas are welcome in [issues](https://github.com/issamYahiaoui/tool-once/issues). Changes per release are in [`CHANGELOG.md`](CHANGELOG.md).

## License

[MIT](LICENSE)

<!-- SERIES:START -->
## Part of a series

Small, measured pieces of the agent stack. Each works alone and plugs into the next.

| | Repo | What it is |
|---|---|---|
| 📼 Tape | [`llm-replay-proxy`](https://github.com/issamYahiaoui/llm-replay-proxy) | Record real LLM API traffic once, replay it byte for byte in tests, in any language. |
| **🧰 Once** | [`tool-once`](https://github.com/issamYahiaoui/tool-once) | Define an agent tool once in TypeScript; use it in every SDK and over MCP. |
| 🤺 Shootout | [`agent-harness-shootout`](https://github.com/issamYahiaoui/agent-harness-shootout) | The same ten agent tasks run through five harnesses, with trajectories, tokens, latency and success side by side. |
| 👣 Trail | [`agent-trajectory-evals`](https://github.com/issamYahiaoui/agent-trajectory-evals) | pytest assertions for what an agent did, not just what it said, with the score change posted on every pull request. |
| 📒 Ledger | [`agent-memory-ledger`](https://github.com/issamYahiaoui/agent-memory-ledger) | A memory service for agents where every write records why it happened and every recall shows its score. |
| 🎧 Callsift | [`callsift`](https://github.com/issamYahiaoui/callsift) | Classify call recordings into a strict QA schema using several engines fused by deterministic rules, with reproducible evals. |
| 🚧 Gatekeeper | [`rag-pr-gate`](https://github.com/issamYahiaoui/rag-pr-gate) | A RAG service where no retrieval change merges without its effect on recall and citation correctness showing up on the pull request. |
| ✍️ Countersign | [`agent-tool-confirm`](https://github.com/issamYahiaoui/agent-tool-confirm) | Human approval for destructive agent tool calls, as a small library: the model cannot change the arguments between preview and execution. |
| ⏱️ Stopwatch | [`voice-latency-bench`](https://github.com/issamYahiaoui/voice-latency-bench) | How much latency does your voice agent framework add, and how do Arabic and English compare? |
| 📞 Caller | [`voice-agent-evals`](https://github.com/issamYahiaoui/voice-agent-evals) | Regression tests for voice agents with pre-recorded callers, so the same call is placed the same way every time. |
| 🔦 Beacon | [`agent-observability-grafana`](https://github.com/issamYahiaoui/agent-observability-grafana) | One Grafana stack for agents built on any SDK: collector rules that normalise each SDK's telemetry to the OpenTelemetry GenAI conventions, and dashboards built only on those names. |
| ✂️ Tailor | [`llm-context-fit`](https://github.com/issamYahiaoui/llm-context-fit) | Fit a conversation into a token budget without breaking it: tool results are cut by whole records, stay valid JSON, and say how much was removed. |
| 🧹 Thrift | [`prompt-cache-lint`](https://github.com/issamYahiaoui/prompt-cache-lint) | Find what breaks your prompt cache, offline, in CI, and put a price on it. |
| ⚖️ Verdict | [`llm-decide`](https://github.com/issamYahiaoui/llm-decide) | Ask a model a typed question and get probabilities, not prose. |
| 🚪 Open Door | [`ai-crawl-readiness`](https://github.com/issamYahiaoui/ai-crawl-readiness) | Can AI crawlers and answer engines actually read your site? One binary, one score, with evidence. |
| 🧱 Stack | [`agent-stack`](https://github.com/issamYahiaoui/agent-stack) | The whole series running together from one compose file. |
<!-- SERIES:END -->
