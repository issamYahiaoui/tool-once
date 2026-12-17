import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = new URL('../scripts/check-package.ts', import.meta.url).pathname;
const dirs: string[] = [];

// A tiny ESM package with a root and a `./sub` entry point, built by hand so each case can break
// one thing the way a wrong `exports` map or a missing declaration file would.
function fixture(exports: Record<string, Record<string, string>>, files: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'tool-once-fixture-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'dist'));
  for (const file of files) {
    const body = file.endsWith('.d.ts')
      ? 'export declare const x: number;\n'
      : 'export const x = 1;\n';
    writeFileSync(join(dir, 'dist', file), body);
  }
  const pkg = { name: 'fixture', version: '1.0.0', type: 'module', exports, files: ['dist'] };
  writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg, null, 2));
  return dir;
}

function check(dir: string) {
  const result = spawnSync(process.execPath, [SCRIPT, dir], {
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

const entry = (name: string) => ({
  types: `./dist/${name}.d.ts`,
  import: `./dist/${name}.js`,
});
const ALL_FILES = ['index.js', 'index.d.ts', 'sub.js', 'sub.d.ts'];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('package check', () => {
  it('passes a package whose entry points all resolve with types', () => {
    const result = check(fixture({ '.': entry('index'), './sub': entry('sub') }, ALL_FILES));
    expect(result.output).toContain('Package check passed');
    expect(result.status).toBe(0);
  }, 60_000);

  it('fails when an entry point has no declaration file', () => {
    const files = ALL_FILES.filter((file) => file !== 'sub.d.ts');
    const result = check(fixture({ '.': entry('index'), './sub': entry('sub') }, files));
    expect(result.output).toMatch(/Package check failed: publint attw/);
    expect(result.status).toBe(1);
  }, 60_000);

  it('fails when the types condition comes after import', () => {
    const late = { import: './dist/sub.js', types: './dist/sub.d.ts' };
    const result = check(fixture({ '.': entry('index'), './sub': late }, ALL_FILES));
    expect(result.output).toMatch(/Package check failed: publint/);
    expect(result.status).toBe(1);
  }, 60_000);
});
