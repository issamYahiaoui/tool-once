import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const LIVE_SITE = 'https://tool-once.mr-issam-yahiaoui.workers.dev';
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('live site URL', () => {
  it('is the package homepage', () => {
    const pkg = JSON.parse(read('package.json')) as { homepage?: string };
    expect(pkg.homepage).toBe(LIVE_SITE);
  });

  it('is linked from the README beside the demo and from the playground link', () => {
    const readme = read('README.md');
    expect(readme).toContain(`](${LIVE_SITE})`);
    expect(readme).toContain(`](${LIVE_SITE}/playground/)`);
  });
});
