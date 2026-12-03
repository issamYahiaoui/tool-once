// Builds the static site deployed to Cloudflare: docs summary, the demo, the walkthrough
// video, the latest numbers and the browser playground. Output: site/dist. Run with `make site`.
import { execSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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
      `<tr><td>${escape(row.group)}</td><td>${escape(row.name)}</td><td class="num">${row.p50_us.toFixed(2)}</td><td class="num">${row.p95_us.toFixed(2)}</td></tr>`,
  )
  .join('\n');

const REPO = 'https://github.com/issamYahiaoui/tool-once';
const ALL_PROJECTS = 'https://agent-stack.mr-issam-yahiaoui.workers.dev';

/** The page shell shared by the home page and the 404 page. */
function page(title: string, description: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="icon" href="/icon.svg">
<link rel="preload" href="/fonts/dm-sans-400.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/ink.css">
<link rel="stylesheet" href="/site.css">
<script src="/theme.js"></script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap">
<a class="brand" href="/">Once</a>
<nav aria-label="Site">
<a href="/playground/">Playground</a>
<a href="${REPO}" data-keep>GitHub</a>
<a href="${ALL_PROJECTS}" data-keep>All projects</a>
</nav>
<button class="theme" type="button" data-theme-toggle aria-pressed="false">Light theme</button>
</div></header>
<main id="main" class="wrap">
${body}
</main>
<footer class="foot"><div class="wrap">
<span>Version ${escape(pkg.version)} · <span id="build">${escape(commit.slice(0, 7))}</span> · MIT</span>
<a href="${REPO}">Source on GitHub</a>
</div></footer>
</body>
</html>
`;
}

const PITCH = 'Define an agent tool once in TypeScript; use it in every SDK and over MCP.';

const html = page(
  'Once (tool-once)',
  PITCH,
  `<div class="hero">
<p class="eyebrow">tool-once</p>
<h1>Define a tool once. <span class="fade">Use it in every SDK.</span></h1>
<p class="lead">One Zod tool definition for the Anthropic, OpenAI, Vercel AI SDK and LangChain SDKs and for MCP, with one dispatcher for calls in any of those formats and one typed error body.</p>
<div class="actions">
<a class="btn arrow" href="/playground/">Try it in your browser</a>
<a class="btn outline" href="${REPO}">View on GitHub</a>
</div>
</div>
<img class="media demo" src="/demo.gif" width="960" height="540" alt="The example page sends one prompt through four SDKs and shows the same get_weather result in each.">
<section aria-labelledby="walkthrough">
<h2 id="walkthrough">Walkthrough</h2>
<video class="media" src="/walkthrough.mp4" controls preload="metadata" poster="/demo.png" width="1280" height="720"></video>
</section>
<section aria-labelledby="use">
<h2 id="use">Use it</h2>
<pre class="out" tabindex="0"><code>import * as z from 'zod';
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
</section>
<section aria-labelledby="numbers">
<h2 id="numbers">By the numbers</h2>
<div class="scroll"><table>
<tr><td>Library source</td><td>${String(stats.source.code)} lines of TypeScript</td></tr>
<tr><td>Runtime dependencies</td><td>${String(stats.dependencies.runtime)} (Zod is the only required peer)</td></tr>
<tr><td>Core bundle</td><td>${(stats.bundle.index.gzip_bytes / 1024).toFixed(1)} kB gzip</td></tr>
<tr><td>Tests</td><td>${String(stats.tests.count)}, ${stats.tests.coverage_lines_pct.toFixed(1)} % line coverage</td></tr>
</table></div>
<h3>Latest benchmark (µs per call)</h3>
<p class="meta">${escape(bench.machine)}, commit <code>${escape(bench.commit)}</code>, ${escape(bench.date)}</p>
<div class="scroll"><table><tr><th>Group</th><th>Target</th><th class="num">p50</th><th class="num">p95</th></tr>
${rows}
</table></div>
</section>`,
);

const notFound = page(
  'Not found · Once',
  'This page does not exist.',
  `<div class="missing">
<p class="state fail">404</p>
<h1>Page not found.</h1>
<p class="lead">There is nothing at this address.</p>
<div class="actions"><a class="btn" href="/">Home</a><a class="btn outline" href="/playground/">Playground</a></div>
</div>`,
);

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'index.html'), html);
writeFileSync(join(OUT, '404.html'), notFound);
writeFileSync(
  join(OUT, 'health.json'),
  JSON.stringify({ name: 'tool-once', version: pkg.version, commit }) + '\n',
);
for (const [from, to] of [
  ['assets/demo.gif', 'demo.gif'],
  ['assets/demo.png', 'demo.png'],
  ['site/icon.svg', 'icon.svg'],
  ['site/ink.css', 'ink.css'],
  ['site/site.css', 'site.css'],
  ['site/theme.js', 'theme.js'],
  ['docs/walkthrough.mp4', 'walkthrough.mp4'],
]) {
  copyFileSync(join(ROOT, from ?? ''), join(OUT, to ?? ''));
}
mkdirSync(join(OUT, 'fonts'));
for (const font of readdirSync(join(ROOT, 'site/fonts'))) {
  copyFileSync(join(ROOT, 'site/fonts', font), join(OUT, 'fonts', font));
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
