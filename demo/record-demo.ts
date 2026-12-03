// Short README demo (< 30 s, < 5 MB): the example page running one prompt through four SDKs.
// Needs the built example app: `pnpm example:app && node demo/record-demo.ts`.
// Writes assets/demo.gif and assets/demo.png (still fallback).
import { statSync } from 'node:fs';
import { join } from 'node:path';
import { caption, ffmpeg, pause, recorder, ROOT, startApp } from './lib.ts';

const app = await startApp();
const { page, finish } = await recorder();
try {
  await page.goto(app.url);
  await caption(page, 'One tool file, four SDKs: Anthropic, OpenAI, Vercel AI SDK, MCP');
  await pause(2500);
  const input = page.getByLabel('Prompt');
  await input.fill('');
  await input.pressSequentially('What is the weather in Tokyo?', { delay: 60 });
  await page.getByRole('button', { name: 'Run' }).click();
  await page.waitForURL(/prompt=/);
  await caption(page, 'Each SDK called get_weather and got the same result');
  await pause(3000);
  await page.mouse.wheel(0, 380);
  await pause(2500);
  await page.screenshot({ path: join(ROOT, 'assets/demo.png') });
  await page.getByText('Definition sent to the SDK').first().scrollIntoViewIfNeeded();
  await caption(page, 'The definition each SDK received, exported from one defineTool()');
  await pause(3500);
} finally {
  const video = await finish();
  app.stop();
  const gif = join(ROOT, 'assets/demo.gif');
  ffmpeg([
    '-i',
    video,
    '-vf',
    'fps=8,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer',
    gif,
  ]);
  console.log(`assets/demo.gif: ${(statSync(gif).size / 1e6).toFixed(2)} MB`);
}
