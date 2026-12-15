// Drives the playground in Chromium: the default example, an edited input, an edited definition,
// a definition error, a phone-sized viewport, the theme switch, and the colours of every page.
//   node site/playground/e2e.ts         serves site/dist locally (run `make site` first)
//   node site/playground/e2e.ts <url>   tests a deployed site, e.g. after a release
import assert from 'node:assert/strict';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium, type Browser, type Page } from 'playwright';

const DIST = new URL('../dist', import.meta.url).pathname;
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

let server: Server | undefined;
let browser: Browser;
let base = process.argv[2] ?? '';

/** Minimal static server for site/dist, with the trailing-slash handling Workers assets uses. */
function serve(): Promise<string> {
  server = createServer((request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url ?? '/', 'http://x').pathname));
    let file = join(DIST, path);
    if (!file.startsWith(DIST)) return response.writeHead(403).end();
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) {
      response.writeHead(404, { 'content-type': TYPES['.html'] });
      return createReadStream(join(DIST, '404.html')).pipe(response);
    }
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
    createReadStream(file).pipe(response);
  });
  return new Promise((resolve) => {
    server?.listen(0, '127.0.0.1', () => {
      const address = server?.address();
      resolve(`http://127.0.0.1:${String(typeof address === 'object' ? address?.port : 0)}`);
    });
  });
}

async function open(viewport = { width: 1280, height: 900 }): Promise<Page> {
  const page = await browser.newPage({ viewport });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(new URL('/playground/', base).toString());
  await page.getByRole('status').filter({ hasText: 'formats' }).waitFor();
  assert.deepEqual(errors, []);
  return page;
}

async function statusText(page: Page, expected: string): Promise<void> {
  await page.getByRole('status').filter({ hasText: expected }).waitFor({ timeout: 5000 });
}

before(async () => {
  if (!base) {
    if (!existsSync(join(DIST, 'playground/index.html'))) {
      throw new Error('site/dist/playground is missing; run `make site` first');
    }
    base = await serve();
  }
  browser = await chromium.launch();
});

after(async () => {
  await browser.close();
  server?.close();
});

void test('the default example shows a result in every format', async () => {
  const page = await open();
  await statusText(page, 'All 7 formats: ok.');
  assert.equal(await page.locator('#calls [data-target]').count(), 7);
  assert.equal(await page.locator('#exports [data-target]').count(), 7);
  const anthropic = page.locator('#calls [data-target="anthropic"]');
  assert.match(await anthropic.innerText(), /tool_result[\s\S]*Tokyo/);
  // Results are folding JSON trees from the shared blocks, each with a Copy button.
  assert.equal(await page.locator('#exports .block .tree').count(), 7);
  assert.equal(await page.locator('#calls .block .copy').count(), 14);
  const mcp = page.locator('#exports [data-target="mcp"]');
  assert.match(await mcp.innerText(), /destructiveHint: false/);
  const gemini = page.locator('#calls [data-target="gemini"]');
  assert.match(await gemini.innerText(), /name: "get_weather"[\s\S]*output/);
  await page.close();
});

void test('edited arguments get the same typed error in every format', async () => {
  const page = await open();
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.getByLabel('Arguments the model sends (JSON)').fill('{ "city": "" }');
  await statusText(page, 'All 7 formats: invalid_arguments.');
  const badges = await page.locator('#calls [data-status]').allInnerTexts();
  assert.deepEqual(badges, Array(7).fill('invalid_arguments'));
  // Nothing typed leaves the page.
  assert.deepEqual(requests, []);
  await page.close();
});

void test('an edited definition changes the exports and the results', async () => {
  const page = await open();
  const editor = page.getByLabel(/Tool definition/);
  const source = await editor.inputValue();
  await editor.fill(source.replace("'get_weather'", "'get_forecast'").replace('? 21', '? 30'));
  await page.locator('#calls [data-target="mcp"]').filter({ hasText: '30' }).waitFor();
  assert.match(await page.locator('#exports').innerText(), /get_forecast/);
  await statusText(page, 'All 7 formats: ok.');

  await editor.fill("defineTool({ name: 'bad name', description: 'x', input: z.object({}) })");
  const alert = page.getByRole('alert');
  await alert.filter({ hasText: 'Definition error' }).waitFor();
  assert.match(await alert.innerText(), /name must match/);
  await page.close();
});

void test('the destructive preset is denied by the beforeRun hook', async () => {
  const page = await open();
  await page.getByRole('button', { name: 'Destructive tool' }).click();
  await statusText(page, 'All 7 formats: denied.');
  await page.getByLabel(/Deny destructive calls/).uncheck();
  await statusText(page, 'All 7 formats: ok.');
  await page.close();
});

void test('it fits a phone screen and works by keyboard', async () => {
  const page = await open({ width: 390, height: 844 });
  await statusText(page, 'All 7 formats: ok.');
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.equal(overflow, 0);
  await page.getByRole('button', { name: 'Invalid arguments' }).focus();
  await page.keyboard.press('Enter');
  await statusText(page, 'All 7 formats: invalid_arguments.');
  await page.close();
});

void test('it is dark by default and remembers the light theme', async () => {
  const context = await browser.newContext({ colorScheme: 'light' });
  const page = await context.newPage();
  await page.goto(new URL('/playground/', base).toString());
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme ?? 'dark');
  assert.equal(await theme(), 'dark');
  // The switch is an icon with a label, never the words.
  const button = page.getByRole('button', { name: 'Light theme' });
  assert.equal((await button.innerText()).trim(), '');
  assert.equal(await button.getAttribute('aria-pressed'), 'false');
  await button.click();
  assert.equal(await theme(), 'light');
  await page.goto(new URL('/', base).toString());
  assert.equal(await theme(), 'light');
  await page.getByRole('button', { name: 'Light theme', pressed: true }).click();
  assert.equal(await theme(), 'dark');
  await context.close();
});

// The one accent the shared design system allows; every other colour stays grey.
const ACCENT = ['167, 139, 250', '196, 181, 253', '109, 40, 217', '91, 33, 182'];

void test('every page uses only black, white and grey, plus the accent', async () => {
  const page = await browser.newPage({ viewport: { width: 375, height: 800 } });
  for (const path of ['/', '/playground/', '/missing-page']) {
    await page.goto(new URL(path, base).toString());
    const hues = await page.evaluate((accent) => {
      const found = new Set<string>();
      for (const node of document.querySelectorAll('*')) {
        const style = getComputedStyle(node);
        for (const value of [style.color, style.backgroundColor, style.borderTopColor]) {
          const [r, g, b] = (value.match(/[\d.]+/g) ?? []).map(Number);
          if ((r !== g || g !== b) && !accent.includes(`${String(r)}, ${String(g)}, ${String(b)}`))
            found.add(`${node.tagName}: ${value}`);
        }
      }
      return [...found];
    }, ACCENT);
    assert.deepEqual(hues, [], `${path} has colours with a hue`);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    assert.equal(overflow, 0, `${path} scrolls sideways at 375px`);
  }
  await page.close();
});

void test('every page keeps one left and right edge and one section rhythm', async () => {
  for (const width of [375, 768, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    for (const path of ['/', '/playground/', '/missing-page']) {
      await page.goto(new URL(path, base).toString());
      await page.locator('.top .theme').waitFor();
      const misses = await page.evaluate(() => {
        const box = (node: Element) => node.getBoundingClientRect();
        const main = document.querySelector('main.wrap');
        if (!main) return ['main.wrap is missing'];
        const style = getComputedStyle(main);
        const left = box(main).left + parseFloat(style.paddingLeft);
        const right = box(main).right - parseFloat(style.paddingRight);
        const found: string[] = [];
        const near = (a: number, b: number) => Math.abs(a - b) <= 0.5;
        const brand = document.querySelector('.brand');
        if (brand && !near(box(brand).left, left)) found.push('brand is off the left edge');
        // The 20px icon, not its 44px hit area, sits on the right edge.
        const theme = document.querySelector('.top .theme');
        if (theme && !near(box(theme).right - (box(theme).width - 20) / 2, right)) {
          found.push('theme icon is off the right edge');
        }
        for (const section of main.querySelectorAll(':scope > section')) {
          const previous = section.previousElementSibling;
          if (previous && Math.round(box(section).top - box(previous).bottom) !== 88) {
            found.push(`section ${section.id || section.className} is not 88px below`);
          }
          const group = section.querySelector(':scope > .group');
          const [heading, intro] = group ? [...group.children] : [];
          if (heading && intro && Math.round(box(intro).top - box(heading).bottom) !== 12) {
            found.push('heading is not 12px above its intro');
          }
          const content = group?.nextElementSibling;
          if (group && content && Math.round(box(content).top - box(group).bottom) !== 24) {
            found.push('content is not 24px below its intro');
          }
        }
        for (const caption of main.querySelectorAll('.block > figcaption')) {
          const inset = parseFloat(getComputedStyle(caption).paddingLeft);
          if (inset !== 16) found.push(`block caption starts ${String(inset)}px in`);
        }
        return found;
      });
      assert.deepEqual(misses, [], `${path} at ${String(width)}px`);
    }
    await page.close();
  }
});
