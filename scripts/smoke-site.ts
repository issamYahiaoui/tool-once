// Smoke test for the deployed site: the page, the demo, the walkthrough and the playground are
// served with the stylesheet and fonts, and health.json reports the commit that was just deployed. The deploy job then drives
// the live playground in a browser with site/playground/e2e.ts. Usage: node scripts/smoke-site.ts <url> [commit]
const [base, commit] = process.argv.slice(2);
if (!base) throw new Error('usage: node scripts/smoke-site.ts <url> [commit]');

async function get(path: string): Promise<Response> {
  const url = new URL(path, base).toString();
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url);
    if (response.ok || attempt === 5) return response;
    await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
  }
}

const failures: string[] = [];
const page = await get('/');
const html = await page.text();
if (!page.ok || !html.includes('<title>Once (tool-once)</title>'))
  failures.push(`/ returned ${String(page.status)} without the title`);
const playground = await get('/playground/');
if (!playground.ok || !(await playground.text()).includes('Once playground'))
  failures.push(`/playground/ returned ${String(playground.status)} without the title`);
for (const asset of [
  '/demo.gif',
  '/walkthrough.mp4',
  '/playground/app.js',
  '/ink.css',
  '/theme.js',
  '/fonts/dm-sans-400.woff2',
]) {
  const response = await get(asset);
  if (!response.ok) failures.push(`${asset} returned ${String(response.status)}`);
}
const health = await get('/health.json');
const body = (health.ok ? await health.json() : {}) as { commit?: string };
if (commit && body.commit !== commit)
  failures.push(`health.json commit ${String(body.commit)}, expected ${commit}`);

if (failures.length > 0) {
  console.error(`Smoke test failed for ${base}:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log(`Smoke test passed for ${base}`);
