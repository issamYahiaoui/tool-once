// Benchmark: export time and dispatch time per call, for every target.
// Run with `make bench` (builds first). Writes bench/results.json.
//
// Method: each case runs BATCH calls per measured run; the per-call time of a run is its
// duration / BATCH. WARMUP runs are discarded, then RUNS runs are measured with the monotonic
// clock (performance.now) and reported as p50 and p95. The tool is a fake whose execute has a
// known fixed delay of zero (it returns synchronously), so the numbers are tool-once's own
// overhead; a direct `execute` call is measured as the baseline.
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import os from 'node:os';
import * as z from 'zod';
import { defineTool, dispatch, type AnyTool, type ToolCallFormat } from 'tool-once';
import { aiSdkFormat, toAiSdkTool } from 'tool-once/ai';
import { anthropicFormat, toAnthropicTool } from 'tool-once/anthropic';
import { langChainFormat, toLangChainTool } from 'tool-once/langchain';
import { mcpFormat, toMcpTool } from 'tool-once/mcp';
import { toOpenAIAgentsTool } from 'tool-once/openai-agents';
import { toClaudeAgentServer } from 'tool-once/claude-agent';
import { geminiFormat, toGeminiFunctionDeclaration } from 'tool-once/gemini';
import {
  openAIChatFormat,
  openAIResponsesFormat,
  toOpenAIChatTool,
  toOpenAIResponsesTool,
} from 'tool-once/openai';

const WARMUP = 5;
const RUNS = 50;
const BATCH = 1000;

const tool = defineTool({
  name: 'get_weather',
  description: 'Current weather for a city.',
  input: z.object({
    city: z.string().min(1),
    unit: z.enum(['celsius', 'fahrenheit']).default('celsius'),
  }),
  execute: ({ city, unit }) => ({ city, unit, temperature: 21 }),
});
const tools = [tool];
const args = { city: 'Paris' };

interface Row {
  readonly group: 'baseline' | 'export' | 'dispatch';
  readonly name: string;
  readonly p50_us: number;
  readonly p95_us: number;
}

function percentile(sorted: readonly number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)] ?? Number.NaN;
}

async function measure(group: Row['group'], name: string, once: () => unknown): Promise<Row> {
  const perCall: number[] = [];
  for (let run = 0; run < WARMUP + RUNS; run++) {
    const start = performance.now();
    for (let i = 0; i < BATCH; i++) await once();
    const micros = ((performance.now() - start) * 1000) / BATCH;
    if (run >= WARMUP) perCall.push(micros);
  }
  perCall.sort((a, b) => a - b);
  const round = (value: number) => Math.round(value * 100) / 100;
  return {
    group,
    name,
    p50_us: round(percentile(perCall, 50)),
    p95_us: round(percentile(perCall, 95)),
  };
}

const exporters: [string, (t: AnyTool) => unknown][] = [
  ['Anthropic', toAnthropicTool],
  ['OpenAI Chat', toOpenAIChatTool],
  ['OpenAI Responses', toOpenAIResponsesTool],
  ['Vercel AI SDK', toAiSdkTool],
  ['LangChain', toLangChainTool],
  ['MCP', toMcpTool],
  ['OpenAI Agents SDK', toOpenAIAgentsTool],
  ['Claude Agent SDK', (t) => toClaudeAgentServer(t)],
  ['Gemini', toGeminiFunctionDeclaration],
];

const calls: [string, ToolCallFormat<never, unknown>, unknown][] = [
  ['Anthropic', anthropicFormat, { type: 'tool_use', id: 't', name: 'get_weather', input: args }],
  [
    'OpenAI Chat',
    openAIChatFormat,
    {
      id: 't',
      type: 'function',
      function: { name: 'get_weather', arguments: JSON.stringify(args) },
    },
  ],
  [
    'OpenAI Responses',
    openAIResponsesFormat,
    { type: 'function_call', call_id: 't', name: 'get_weather', arguments: JSON.stringify(args) },
  ],
  [
    'Vercel AI SDK',
    aiSdkFormat,
    { type: 'tool-call', toolCallId: 't', toolName: 'get_weather', input: args },
  ],
  ['LangChain', langChainFormat, { id: 't', name: 'get_weather', args }],
  ['MCP', mcpFormat, { name: 'get_weather', arguments: args }],
  ['Gemini', geminiFormat, { id: 't', name: 'get_weather', args }],
];

const rows: Row[] = [];
rows.push(
  await measure('baseline', 'direct execute (no validation)', () =>
    tool.execute({ city: 'Paris', unit: 'celsius' }, {}),
  ),
);
rows.push(await measure('baseline', 'tool.run (validate + execute)', () => tool.run(args)));
for (const [name, exportTool] of exporters)
  rows.push(await measure('export', name, () => exportTool(tool)));
for (const [name, format, call] of calls) {
  rows.push(await measure('dispatch', name, () => dispatch(tools, format, call as never)));
}

const commit = execSync('git rev-parse --short HEAD').toString().trim();
const results = {
  commit,
  date: new Date().toISOString().slice(0, 10),
  node: process.version,
  machine: `${os.cpus()[0]?.model ?? 'unknown CPU'} (${String(os.cpus().length)} cores), ${os.platform()} ${os.arch()}`,
  method: {
    warmup_runs: WARMUP,
    measured_runs: RUNS,
    calls_per_run: BATCH,
    clock: 'performance.now',
  },
  rows,
};
writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(results, null, 2) + '\n');
console.table(rows);
