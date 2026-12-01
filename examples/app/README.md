# Example app

One tool file ([`tools.ts`](tools.ts)) used by four integrations, each run end to end:

| Integration | Code | What happens |
|---|---|---|
| Anthropic SDK | [`lib/run-anthropic.ts`](lib/run-anthropic.ts) | `toAnthropicTools` → `messages.create` → `tool_use` → `dispatchAll(anthropicFormat)` → second turn |
| OpenAI SDK (Responses) | [`lib/run-openai.ts`](lib/run-openai.ts) | `toOpenAIResponsesTools` → `responses.create` → `function_call` → `dispatchAll(openAIResponsesFormat)` → second turn |
| Vercel AI SDK | [`lib/run-ai-sdk.ts`](lib/run-ai-sdk.ts) | `toAiSdkTools` → `generateText` runs the tool itself |
| MCP | [`lib/mcp.ts`](lib/mcp.ts), [`mcp-server.ts`](mcp-server.ts) | `serveMcpTools` on an `McpServer`; an MCP client lists and calls the tool |

With no API key set, the Anthropic, OpenAI and AI SDK runs use deterministic fake providers
([`lib/fake-providers.ts`](lib/fake-providers.ts)) passed to the official clients as `fetch`, so
the SDK code path is the real one and nothing is spent. Set `ANTHROPIC_API_KEY` and/or
`OPENAI_API_KEY` (and optionally `*_BASE_URL`, `*_MODEL`) to run against the real APIs.

```sh
pnpm install && pnpm build          # from the repository root
pnpm --filter tool-once-example-app demo     # terminal: four SDKs, one result
pnpm --filter tool-once-example-app dev      # the Next.js page on http://localhost:3000
node examples/app/mcp-server.ts              # the same tool over MCP stdio
docker compose up                            # the page, in a container
```

To use the stdio server from Claude Code: `claude mcp add once -- node /path/to/examples/app/mcp-server.ts`.
