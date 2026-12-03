// Builds the static site deployed to Cloudflare: docs summary, the demo, the walkthrough
// video, the latest numbers and the browser playground. Output: site/dist. Run with `make site`.
import { execSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = join(ROOT, 'site/dist');

interface Bench {
  commit: string;
  date: string;
  machine: string;
  rows: { group: string; name: string; p50_us: number; p95_us: number }[];
}
interface Stats {
  source: { code: number };
  tests: { count: number; coverage_lines_pct: number };
  dependencies: { runtime: number };
  bundle: { index: { gzip_bytes: number } };
}

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };
const stats = JSON.parse(readFileSync(join(ROOT, 'stats.json'), 'utf8')) as Stats;
const bench = JSON.parse(readFileSync(join(ROOT, 'bench/results.json'), 'utf8')) as Bench;
const commit = process.env.GITHUB_SHA ?? execSync('git rev-parse HEAD').toString().trim();

const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const rows = bench.rows
  .filter((row) => row.group !== 'baseline')
  .map(
    (row) =>
      `<tr><td>${escape(row.group)}</td><td>${escape(row.name)}</td><td>${row.p50_us.toFixed(2)}</td><td>${row.p95_us.toFixed(2)}</td></tr>`,
  )
  .join('\n');

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Once (tool-once)</title>
<meta name="description" content="Define an agent tool once in TypeScript; use it in every SDK and over MCP.">
<link rel="icon" href="logo-light.svg">
<style>
  :root{--bg:#fff;--fg:#1f2328;--muted:#59636e;--accent:#0e8a6a;--line:#d1d9e0;--code:#f6f8fa}
  @media (prefers-color-scheme: dark){:root{--bg:#0d1117;--fg:#e6edf3;--muted:#9198a1;--accent:#3fcf9f;--line:#30363d;--code:#161b22}}
  body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.6 -apple-system,Segoe UI,Helvetica,Arial,sans-serif}
  main{max-width:960px;margin:0 auto;padding:32px 16px 64px}
  h1{font-size:40px;margin:0} h2{margin-top:40px} .muted{color:var(--muted)}
  img,video{max-width:100%;border:1px solid var(--line);border-radius:8px}
  pre{background:var(--code);padding:16px;border-radius:8px;overflow-x:auto}
  table{border-collapse:collapse;width:100%} td,th{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line)}
  a{color:var(--accent)}
</style>
</head>
<body><main>
<h1>🧰 Once</h1>
<p class="muted">Define an agent tool once in TypeScript; use it in the Anthropic, OpenAI, Vercel AI SDK and LangChain SDKs and over MCP.</p>
<p><a href="playground/"><strong>Try it in your browser</strong></a>: edit a tool definition, see every export, dispatch a call in each format.</p>
<p><img src="demo.gif" alt="The example page sends one prompt through four SDKs and shows the same get_weather result in each."></p>
<h2>Walkthrough</h2>
<video src="walkthrough.mp4" controls preload="metadata" poster="demo.png" width="960"></video>
<h2>Use it</h2>
<pre><code>import * as z from 'zod';
import { defineTool, dispatchAll } from 'tool-once';
import { anthropicFormat, toAnthropicTools } from 'tool-once/anthropic';

const getWeather = defineTool({
  name: 'get_weather',
  description: 'Current weather for a city.',
  input: z.object({ city: z.string() }),
  execute: ({ city }) =&gt; ({ city, temperature: 21 }),
});

const message = await anthropic.messages.create({ ..., tools: toAnthropicTools([getWeather]) });
const results = await dispatchAll([getWeather], anthropicFormat,
  message.content.filter((block) =&gt; block.type === 'tool_use'));</code></pre>
<h2>By the numbers</h2>
<table>
<tr><td>Library source</td><td>${String(stats.source.code)} lines of TypeScript</td></tr>
<tr><td>Runtime dependencies</td><td>${String(stats.dependencies.runtime)} (Zod is the only required peer)</td></tr>
<tr><td>Core bundle</td><td>${(stats.bundle.index.gzip_bytes / 1024).toFixed(1)} kB gzip</td></tr>
<tr><td>Tests</td><td>${String(stats.tests.count)}, ${stats.tests.coverage_lines_pct.toFixed(1)} % line coverage</td></tr>
</table>
<h3>Latest benchmark (µs per call)</h3>
<p class="muted">${escape(bench.machine)}, commit <code>${escape(bench.commit)}</code>, ${escape(bench.date)}</p>
<table><tr><th>Group</th><th>Target</th><th>p50</th><th>p95</th></tr>
${rows}
</table>
<p class="muted">Version ${escape(pkg.version)} · <span id="build">${escape(commit.slice(0, 7))}</span> · MIT</p>
</main></body></html>
`;

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'index.html'), html);
writeFileSync(
  join(OUT, '404.html'),
  '<!doctype html><meta charset="utf-8"><title>Not found</title><p>Not found. <a href="/">Home</a></p>',
);
writeFileSync(
  join(OUT, 'health.json'),
  JSON.stringify({ name: 'tool-once', version: pkg.version, commit }) + '\n',
);
for (const [from, to] of [
  ['assets/demo.gif', 'demo.gif'],
  ['assets/demo.png', 'demo.png'],
  ['assets/logo-light.svg', 'logo-light.svg'],
  ['docs/walkthrough.mp4', 'walkthrough.mp4'],
]) {
  copyFileSync(join(ROOT, from ?? ''), join(OUT, to ?? ''));
}
await buildPlayground();
console.log(`site/dist built for ${commit.slice(0, 7)}`);

/** Bundles the library and the playground UI for the browser into site/dist/playground. */
async function buildPlayground(): Promise<void> {
  const source = join(ROOT, 'site/playground');
  const out = join(OUT, 'playground');
  mkdirSync(out, { recursive: true });
  await build({
    entryPoints: [join(source, 'main.ts')],
    outfile: join(out, 'app.js'),
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    minify: true,
    legalComments: 'external',
    logLevel: 'warning',
  });
  const page = readFileSync(join(source, 'index.html'), 'utf8')
    .replaceAll('{{VERSION}}', escape(pkg.version))
    .replaceAll('{{COMMIT}}', escape(commit.slice(0, 7)));
  writeFileSync(join(out, 'index.html'), page);
  copyFileSync(join(source, 'style.css'), join(out, 'style.css'));
}
