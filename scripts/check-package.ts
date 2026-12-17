// Checks the package as it would be published: packs it with `pnpm pack`, then lints the tarball
// with publint (warnings fail too) and checks the types of every `exports` entry point with
// @arethetypeswrong/cli. Run `pnpm build` first so dist/ is current.
//   node scripts/check-package.ts [package dir]   (defaults to this repository)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const BIN = join(ROOT, 'node_modules/.bin');
const dir = resolve(process.argv[2] ?? ROOT);

function run(command: string, args: string[], cwd = ROOT): boolean {
  try {
    execFileSync(command, args, { cwd, stdio: 'inherit' });
    return true;
  } catch {
    return false;
  }
}

function check(tarball: string): boolean {
  const lint = run(join(BIN, 'publint'), ['run', tarball, '--strict']);
  // The package ships ES modules only (`import` conditions, Node 22+), so CommonJS `require`
  // and the pre-`exports` node10 resolution are out of scope: the `esm-only` profile.
  const types = run(join(BIN, 'attw'), [
    tarball,
    '--profile',
    'esm-only',
    '--format',
    'table-flipped',
    '--no-emoji',
  ]);

  if (!lint || !types) {
    console.error(`Package check failed:${lint ? '' : ' publint'}${types ? '' : ' attw'}`);
    return false;
  }
  console.log('Package check passed: publint and attw found no errors.');
  return true;
}

const out = mkdtempSync(join(tmpdir(), 'tool-once-pack-'));
try {
  const packed = run('pnpm', ['pack', '--pack-destination', out], dir);
  const tarball = readdirSync(out).find((name) => name.endsWith('.tgz'));
  process.exitCode = packed && tarball && check(join(out, tarball)) ? 0 : 1;
} finally {
  rmSync(out, { recursive: true, force: true });
}
