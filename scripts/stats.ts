// Generates the README "By the numbers" table.
//   node scripts/stats.ts          measure everything, write stats.json, rewrite the README table
//   node scripts/stats.ts --check  re-measure the deterministic numbers and fail if stats.json or
//                                  the README table is out of date (used in CI)
// Timings (test wall time, benchmark) are not deterministic, so --check reads them from the
// committed stats.json and bench/results.json instead of re-measuring them.
import { execFileSync, execSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';

const ROOT = new URL('..', import.meta.url).pathname;
const STATS = join(ROOT, 'stats.json');
const README = join(ROOT, 'README.md');
const BENCH = join(ROOT, 'bench/results.json');
const START = '<!-- STATS:START -->';
const END = '<!-- STATS:END -->';
const ENTRIES = [
  'index',
  'anthropic',
  'openai',
  'ai',
  'langchain',
  'mcp',
  'openai-agents',
  'claude-agent',
  'gemini',
] as const;

interface Deterministic {
  source: { files: number; code: number };
  tests: { files: number; code: number; count: number; coverage_lines_pct: number };
  example: { files: number; code: number };
  dependencies: { runtime: number; required_peers: string[]; optional_peers: string[] };
  bundle: Record<(typeof ENTRIES)[number], { bytes: number; gzip_bytes: number }>;
}

interface Stats extends Deterministic {
  test_wall_time_s: number;
  docker_image_mb: number | null;
}

interface Bench {
  commit: string;
  date: string;
  node: string;
  machine: string;
  method: { warmup_runs: number; measured_runs: number; calls_per_run: number };
  rows: { group: string; name: string; p50_us: number; p95_us: number }[];
}

/**
 * Counts tracked TypeScript files only, so generated files (`next-env.d.ts`, build output) never
 * make the numbers depend on what happened to be built before the count ran.
 */
function cloc(paths: string[], exclude: string[] = []): { files: number; code: number } {
  const files = execFileSync('git', ['ls-files', '--', ...paths], { cwd: ROOT })
    .toString()
    .split('\n')
    .filter((file) => /\.tsx?$/.test(file))
    .filter((file) => !exclude.some((dir) => file.split('/').includes(dir)));
  if (files.length === 0) return { files: 0, code: 0 };
  const listFile = join(mkdtempSync(join(tmpdir(), 'stats-')), 'files.txt');
  writeFileSync(listFile, files.join('\n') + '\n');
  const args = ['exec', 'cloc', '--json', '--quiet', '--include-lang=TypeScript'];
  const out = JSON.parse(
    execFileSync('pnpm', [...args, `--list-file=${listFile}`], { cwd: ROOT }).toString(),
  ) as { SUM?: { nFiles: number; code: number } };
  return { files: out.SUM?.nFiles ?? 0, code: out.SUM?.code ?? 0 };
}

function runTests(): { count: number; coverage: number; seconds: number } {
  const start = performance.now();
  execSync('pnpm exec vitest run --coverage --reporter=json --outputFile=coverage/vitest.json', {
    cwd: ROOT,
    stdio: 'ignore',
  });
  const seconds = (performance.now() - start) / 1000;
  const report = JSON.parse(readFileSync(join(ROOT, 'coverage/vitest.json'), 'utf8')) as {
    numTotalTests: number;
    numFailedTests: number;
  };
  if (report.numFailedTests > 0) throw new Error(`${String(report.numFailedTests)} tests failed`);
  const coverage = JSON.parse(
    readFileSync(join(ROOT, 'coverage/coverage-summary.json'), 'utf8'),
  ) as {
    total: { lines: { pct: number } };
  };
  return { count: report.numTotalTests, coverage: coverage.total.lines.pct, seconds };
}

/** Bytes of an entry point plus every relative module it imports (peers excluded). */
function bundleSize(entry: string): { bytes: number; gzip_bytes: number } {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const code = readFileSync(file, 'utf8');
    for (const match of code.matchAll(/from\s+'(\.[^']+)'/g)) {
      visit(join(dirname(file), match[1] ?? ''));
    }
  };
  visit(join(ROOT, 'dist', `${entry}.js`));
  const code = [...seen]
    .sort()
    .map((file) => readFileSync(file, 'utf8'))
    .join('\n');
  return { bytes: Buffer.byteLength(code), gzip_bytes: gzipSync(code).length };
}

function dependencies(): Deterministic['dependencies'] {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  };
  const peers = Object.keys(pkg.peerDependencies ?? {});
  const optional = (name: string) => pkg.peerDependenciesMeta?.[name]?.optional === true;
  return {
    runtime: Object.keys(pkg.dependencies ?? {}).length,
    required_peers: peers.filter((name) => !optional(name)),
    optional_peers: peers.filter(optional),
  };
}

function dockerImageMb(): number | null {
  try {
    const bytes = execSync("docker image inspect tool-once-example --format '{{.Size}}'", {
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return Math.round(Number(bytes.toString().trim()) / 1e5) / 10;
  } catch {
    return null;
  }
}

function measureDeterministic(tests: { count: number; coverage: number }): Deterministic {
  const testsLoc = cloc(['test', 'examples/app/test']);
  return {
    source: cloc(['src']),
    tests: { ...testsLoc, count: tests.count, coverage_lines_pct: tests.coverage },
    example: cloc(['examples'], ['test']),
    dependencies: dependencies(),
    bundle: Object.fromEntries(
      ENTRIES.map((entry) => [entry, bundleSize(entry)]),
    ) as Deterministic['bundle'],
  };
}

const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} kB`;
const range = (values: number[]) =>
  `${Math.min(...values).toFixed(2)}–${Math.max(...values).toFixed(2)}`;

function render(stats: Stats, bench: Bench): string {
  const rows = (group: string) => bench.rows.filter((row) => row.group === group);
  const exportRows = rows('export');
  const dispatchRows = rows('dispatch');
  const run = rows('baseline').find((row) => row.name.startsWith('tool.run'));
  const { bundle, dependencies: deps } = stats;
  const method = `${String(bench.method.measured_runs)} runs × ${String(bench.method.calls_per_run)} calls after ${String(bench.method.warmup_runs)} warm-up runs`;
  const table = [
    '| Metric | Value | How it was measured |',
    '|---|---|---|',
    `| Library source | ${String(stats.source.code)} lines of TypeScript in ${String(stats.source.files)} files | \`cloc\` on tracked files in \`src/\` (code lines, no blanks or comments) |`,
    `| Tests | ${String(stats.tests.count)} tests in ${String(stats.tests.code)} lines | Vitest, \`test/\` and \`examples/app/test/\` |`,
    `| Line coverage | ${stats.tests.coverage_lines_pct.toFixed(1)} % of \`src/\` | \`vitest run --coverage\` (v8) |`,
    `| Test suite wall time | ${stats.test_wall_time_s.toFixed(1)} s | \`make stats\`, including type tests and the example's end-to-end test |`,
    `| Example app | ${String(stats.example.code)} lines in ${String(stats.example.files)} files | \`cloc\` on tracked files in \`examples/\`, without tests |`,
    `| Runtime dependencies | ${String(deps.runtime)} direct; ${String(deps.required_peers.length)} required peer (${deps.required_peers.join(', ')}) | \`package.json\`; ${deps.optional_peers.join(', ')} are optional peers, loaded only by the entry point or feature that uses them |`,
    `| Bundle size, core | ${kb(bundle.index.bytes)} (${kb(bundle.index.gzip_bytes)} gzip) | \`dist/index.js\` and its relative imports, unminified |`,
    `| Bundle size, per target | ${ENTRIES.filter((e) => e !== 'index')
      .map((e) => `${e} ${kb(bundle[e].gzip_bytes)}`)
      .join(', ')} gzip | each entry point with the core it imports |`,
    `| Example app image | ${stats.docker_image_mb === null ? 'not measured' : `${String(stats.docker_image_mb)} MB`} | \`docker image inspect\` on \`examples/app/Dockerfile\` (node:22-slim) |`,
    `| Dispatch time per call | p50 ${range(dispatchRows.map((r) => r.p50_us))} µs, p95 ${range(dispatchRows.map((r) => r.p95_us))} µs across ${String(dispatchRows.length)} formats | \`make bench\`: ${method}; \`tool.run\` alone is p50 ${run ? run.p50_us.toFixed(2) : '?'} µs |`,
    `| Export time per tool | p50 ${range(exportRows.map((r) => r.p50_us))} µs, p95 ${range(exportRows.map((r) => r.p95_us))} µs across ${String(exportRows.length)} targets | \`make bench\`, same method |`,
    '',
    `Benchmark machine: ${bench.machine}, Node ${bench.node}, commit \`${bench.commit}\`, ${bench.date}. Raw results: [\`bench/results.json\`](bench/results.json).`,
    '',
    '| Target | Export p50 / p95 (µs) | Dispatch p50 / p95 (µs) |',
    '|---|---|---|',
    ...exportRows.map((row) => {
      const d = dispatchRows.find((r) => r.name === row.name);
      return `| ${row.name} | ${row.p50_us.toFixed(2)} / ${row.p95_us.toFixed(2)} | ${d ? `${d.p50_us.toFixed(2)} / ${d.p95_us.toFixed(2)}` : '–'} |`;
    }),
  ];
  return `${START}\n${table.join('\n')}\n${END}`;
}

function replaceTable(readme: string, table: string): string {
  const start = readme.indexOf(START);
  const end = readme.indexOf(END);
  if (start < 0 || end < 0) throw new Error(`README.md needs ${START} and ${END} markers`);
  return readme.slice(0, start) + table + readme.slice(end + END.length);
}

const check = process.argv.includes('--check');
const bench = JSON.parse(readFileSync(BENCH, 'utf8')) as Bench;
const readme = readFileSync(README, 'utf8');

if (check) {
  if (!existsSync(STATS)) throw new Error('stats.json is missing; run `make stats`');
  const committed = JSON.parse(readFileSync(STATS, 'utf8')) as Stats;
  const fresh = measureDeterministic({
    ...(() => {
      const t = runTests();
      return { count: t.count, coverage: t.coverage };
    })(),
  });
  const problems: string[] = [];
  for (const key of Object.keys(fresh) as (keyof Deterministic)[]) {
    if (JSON.stringify(fresh[key]) !== JSON.stringify(committed[key])) {
      problems.push(
        `${key}: committed ${JSON.stringify(committed[key])}, measured ${JSON.stringify(fresh[key])}`,
      );
    }
  }
  if (replaceTable(readme, render(committed, bench)) !== readme)
    problems.push('README table differs from stats.json');
  if (problems.length > 0) {
    console.error(
      `Numbers are out of date; run \`make stats\` and commit.\n- ${problems.join('\n- ')}`,
    );
    process.exit(1);
  }
  console.log('README numbers are up to date.');
} else {
  const tests = runTests();
  const previous = existsSync(STATS)
    ? (JSON.parse(readFileSync(STATS, 'utf8')) as Stats)
    : undefined;
  const stats: Stats = {
    ...measureDeterministic(tests),
    test_wall_time_s: Math.round(tests.seconds * 10) / 10,
    docker_image_mb: dockerImageMb() ?? previous?.docker_image_mb ?? null,
  };
  writeFileSync(STATS, JSON.stringify(stats, null, 2) + '\n');
  writeFileSync(README, replaceTable(readme, render(stats, bench)));
  console.log(`Wrote ${relative(ROOT, STATS)} and the README table.`);
}
