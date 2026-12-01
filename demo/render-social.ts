// Renders assets/social.png (1280×640), the GitHub social preview, from the light banner.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { ROOT } from './lib.ts';

const banner = readFileSync(join(ROOT, 'assets/banner-light.svg'), 'utf8');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 640 } });
await page.setContent(`<!doctype html><html><body style="margin:0;width:1280px;height:640px;background:#fff;
  display:flex;flex-direction:column;justify-content:center;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif">
  <div style="margin-top:40px">${banner}</div>
  <div style="padding:24px 96px 0;font-size:30px;color:#59636e">
    Anthropic · OpenAI · Vercel AI SDK · LangChain · MCP
  </div>
  <div style="padding:16px 96px 0;font-size:24px;color:#0e8a6a">
    One defineTool(), one error body; Zod is the only required peer
  </div></body></html>`);
await page.screenshot({ path: join(ROOT, 'assets/social.png') });
await browser.close();
console.log('assets/social.png');
