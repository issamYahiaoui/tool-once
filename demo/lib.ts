// Shared helpers for the demo and walkthrough recordings.
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';

export const ROOT = new URL('..', import.meta.url).pathname;
export const SIZE = { width: 1280, height: 720 };

/** Starts the built example app (`pnpm example:app` first) and resolves its URL. */
export async function startApp(port = 3311): Promise<{ url: string; stop: () => void }> {
  const child: ChildProcess = spawn('pnpm', ['exec', 'next', 'start', '-p', String(port)], {
    cwd: join(ROOT, 'examples/app'),
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, ANTHROPIC_API_KEY: '', OPENAI_API_KEY: '' },
  });
  const url = `http://127.0.0.1:${String(port)}`;
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(url)).ok) return { url, stop: () => child.kill() };
    } catch (error) {
      if (process.env.DEMO_DEBUG) console.error(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  child.kill();
  throw new Error(`example app did not start on ${url}`);
}

/** A browser context that records a WebM video of everything it shows. */
export async function recorder(): Promise<{
  browser: Browser;
  context: BrowserContext;
  page: Page;
  finish: () => Promise<string>;
}> {
  const dir = mkdtempSync(join(tmpdir(), 'once-video-'));
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: SIZE,
    recordVideo: { dir, size: SIZE },
    colorScheme: 'light',
  });
  const page = await context.newPage();
  const finish = async () => {
    await context.close();
    await browser.close();
    const file = readdirSync(dir).find((name) => name.endsWith('.webm'));
    if (!file) throw new Error('no video recorded');
    return join(dir, file);
  };
  return { browser, context, page, finish };
}

/** Shows a caption bar at the bottom of the page (re-applied after each navigation). */
export async function caption(page: Page, text: string): Promise<void> {
  await page.evaluate((value) => {
    let bar = document.getElementById('demo-caption');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'demo-caption';
      bar.setAttribute(
        'style',
        'position:fixed;left:0;right:0;bottom:0;padding:18px 32px;background:rgba(10,10,10,.94);color:#f5f5f5;border-top:1px solid #2e2e2e;font:500 24px/1.35 "DM Sans",system-ui,sans-serif;z-index:99999;text-align:center',
      );
      document.body.appendChild(bar);
    }
    bar.textContent = value;
  }, text);
}

export const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function ffmpeg(args: string[]): void {
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' });
}

/** The site stylesheet with its fonts inlined, for slides rendered with page.setContent. */
export function inkStyles(): string {
  return readFileSync(join(ROOT, 'site/ink.css'), 'utf8').replaceAll(
    /url\("fonts\/([\w-]+\.woff2)"\)/g,
    (_, file: string) =>
      `url("data:font/woff2;base64,${readFileSync(join(ROOT, 'site/fonts', file)).toString('base64')}")`,
  );
}
