// Walkthrough video (1–3 min, captioned): define once, export everywhere, dispatch, same errors,
// MCP, numbers. Every code sample and output shown is read or computed when the script runs.
// Needs the built library and example app: `pnpm example:app && node demo/record-walkthrough.ts`.
// Writes docs/walkthrough.mp4.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { dispatch, type ToolCallFormat } from 'tool-once';
import { anthropicFormat } from 'tool-once/anthropic';
import { mcpFormat } from 'tool-once/mcp';
import { openAIChatFormat } from 'tool-once/openai';
import { getWeather, tools } from '../examples/app/tools.ts';
import { caption, ffmpeg, inkStyles, pause, recorder, ROOT, startApp } from './lib.ts';
import type { Page } from 'playwright';

const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const STYLE = `${inkStyles()}
  body{height:100vh;display:flex;flex-direction:column;justify-content:center;gap:20px;
    padding:32px 72px 110px;font-size:22px}
  h1{font-size:64px} h2{font-size:34px}
  .block pre{max-height:none;font-size:18px;line-height:1.55;white-space:pre-wrap;font-variant-ligatures:none}
  .block.small pre{font-size:14px;line-height:1.35}
  .block code{font-size:inherit}
  .data{font-size:22px} .data th{font-size:16px}`;

async function slide(page: Page, html: string, text: string, ms: number): Promise<void> {
  await page.setContent(
    `<!doctype html><html><head><style>${STYLE}</style></head><body>${html}<script>${INK_JS}</script></body></html>`,
  );
  await caption(page, text);
  await pause(ms);
}

/** A shared code block: a title, then the source; ink.js highlights it and adds Copy. */
const code = (title: string, lang: string, source: string, size = '') =>
  `<figure class="block ${size}"><figcaption>${escape(title)}</figcaption><pre><code data-lang="${lang}">${escape(source.trim())}</code></pre></figure>`;
const INK_JS = readFileSync(join(ROOT, 'site/ink.js'), 'utf8');

// ---- content computed up front -------------------------------------------------------
const toolsSource = readFileSync(join(ROOT, 'examples/app/tools.ts'), 'utf8')
  .split('\n')
  .filter((line) => !line.startsWith('//'))
  .join('\n');

const exportSnippet = `
import { toAnthropicTools } from 'tool-once/anthropic';
import { toOpenAIResponsesTools } from 'tool-once/openai';
import { toAiSdkTools } from 'tool-once/ai';
import { serveMcpTools } from 'tool-once/mcp';
import { tools } from './tools';

anthropic.messages.create({ tools: toAnthropicTools(tools), ... });
openai.responses.create({ tools: toOpenAIResponsesTools(tools), ... });
generateText({ tools: toAiSdkTools(tools), ... });
serveMcpTools(new McpServer({ name: 'once', version: '1.0.0' }), tools);`;

const invalid = { city: '', unit: 'kelvin' };
const errorBodies = await Promise.all(
  (
    [
      [
        'Anthropic',
        anthropicFormat,
        { type: 'tool_use', id: 't1', name: 'get_weather', input: invalid },
        (r: { content: string }) => r.content,
      ],
      [
        'OpenAI',
        openAIChatFormat,
        {
          id: 't1',
          type: 'function',
          function: { name: 'get_weather', arguments: JSON.stringify(invalid) },
        },
        (r: { content: string }) => r.content,
      ],
      [
        'MCP',
        mcpFormat,
        { name: 'get_weather', arguments: invalid },
        (r: { content: { text: string }[] }) => r.content[0]?.text ?? '',
      ],
    ] as const
  ).map(async ([name, format, call, read]) => {
    const reply = await dispatch(tools, format as ToolCallFormat<never, unknown>, call as never);
    return `${name.padEnd(10)} ${(read as (r: never) => string)(reply as never)}`;
  }),
);

const stats = JSON.parse(readFileSync(join(ROOT, 'stats.json'), 'utf8')) as {
  source: { code: number };
  tests: { count: number; coverage_lines_pct: number };
  dependencies: { runtime: number };
  bundle: { index: { gzip_bytes: number } };
};
const bench = JSON.parse(readFileSync(join(ROOT, 'bench/results.json'), 'utf8')) as {
  rows: { group: string; p50_us: number }[];
};
const dispatchP50 = bench.rows.filter((row) => row.group === 'dispatch').map((row) => row.p50_us);

// ---- recording -----------------------------------------------------------------------
const app = await startApp(3312);
const { page, finish } = await recorder();
try {
  await slide(
    page,
    `<h1>Once</h1><p class="muted" style="font-size:30px">Define an agent tool once in TypeScript;<br>use it in every SDK and over MCP.</p>`,
    'tool-once: one tool definition for Anthropic, OpenAI, the Vercel AI SDK, LangChain and MCP',
    6000,
  );
  await slide(
    page,
    `<h2>1. Define the tool once</h2>${code('examples/app/tools.ts', 'ts', toolsSource, 'small')}`,
    'A name, a description, a Zod schema for the arguments, and the function. That is the whole definition.',
    11000,
  );
  await slide(
    page,
    `<h2>2. Export it to each SDK</h2>${code('export.ts', 'ts', exportSnippet)}`,
    'Each exporter turns the same definition into the shape that SDK expects. No SDK is a runtime dependency.',
    11000,
  );

  await page.goto(`${app.url}/?prompt=${encodeURIComponent('What is the weather in Paris?')}`);
  await caption(page, '3. The example app sends one prompt through four integrations');
  await pause(5000);
  const input = page.getByLabel('Prompt');
  await input.fill('');
  await input.pressSequentially('What is the weather in Tokyo?', { delay: 55 });
  await page.getByRole('button', { name: 'Run' }).click();
  await page.waitForURL(/Tokyo/);
  await caption(
    page,
    'Anthropic, OpenAI and the AI SDK each call get_weather, and MCP calls it directly: the same result everywhere',
  );
  await pause(6000);
  await page.mouse.wheel(0, 420);
  await pause(3000);
  await page.getByText('Definition sent to the SDK').nth(3).scrollIntoViewIfNeeded();
  await caption(
    page,
    'MCP receives the same JSON Schema, plus destructiveHint so clients can ask before risky calls',
  );
  await pause(6000);
  await page.getByText('Tool call').nth(1).scrollIntoViewIfNeeded();
  await caption(
    page,
    'OpenAI sends arguments as a JSON string; dispatch decodes, validates and runs it the same way',
  );
  await pause(6000);

  await slide(
    page,
    `<h2>4. Bad arguments, same typed error in every format</h2>${code('Error bodies', 'ts', `dispatch(tools, format, call)  // arguments: ${JSON.stringify(invalid)}\n\n${errorBodies.join('\n\n')}`, 'small')}`,
    'Invalid arguments produce one ToolInputError and one error body, whichever SDK the call came from',
    13000,
  );
  await slide(
    page,
    `<h2>5. Serve it over MCP</h2>${code('Terminal', 'sh', `node examples/app/mcp-server.ts\n\n# Claude Code\nclaude mcp add once -- node examples/app/mcp-server.ts\n\n# tools/list\n${JSON.stringify({ name: getWeather.name, annotations: { destructiveHint: getWeather.destructive } })}`)}`,
    'The same tools.ts is an MCP server over stdio, for Claude Code, Claude Desktop or any MCP client',
    9000,
  );
  await slide(
    page,
    `<h2>6. By the numbers</h2><figure class="block"><figcaption>Generated by make stats and make bench</figcaption><div class="scroll"><table class="data">
      <thead><tr><th>Measure</th><th>Value</th></tr></thead><tbody>
      <tr><td>Library source</td><td>${String(stats.source.code)} lines of TypeScript</td></tr>
      <tr><td>Runtime dependencies</td><td>${String(stats.dependencies.runtime)} (Zod is a peer)</td></tr>
      <tr><td>Core bundle</td><td>${(stats.bundle.index.gzip_bytes / 1024).toFixed(1)} kB gzip</td></tr>
      <tr><td>Tests</td><td>${String(stats.tests.count)}, ${stats.tests.coverage_lines_pct.toFixed(1)} % line coverage</td></tr>
      <tr><td>Dispatch overhead</td><td>p50 ${Math.min(...dispatchP50).toFixed(1)}–${Math.max(...dispatchP50).toFixed(1)} µs per call</td></tr>
    </tbody></table></div></figure>`,
    'Every number is generated by make stats and make bench, and checked in CI',
    9000,
  );
  await slide(
    page,
    `<h1>Once</h1><p class="muted" style="font-size:28px">github.com/issamYahiaoui/tool-once</p>`,
    'Define it once. Use it everywhere.',
    4000,
  );
} finally {
  const video = await finish();
  app.stop();
  const out = join(ROOT, 'docs/walkthrough.mp4');
  ffmpeg([
    '-i',
    video,
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    '28',
    '-preset',
    'slow',
    '-movflags',
    '+faststart',
    out,
  ]);
  console.log(`docs/walkthrough.mp4: ${(statSync(out).size / 1e6).toFixed(2)} MB`);
}
