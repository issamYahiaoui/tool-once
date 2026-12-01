// Terminal demo: one tool file, four integrations, one result. Run with: pnpm demo [prompt]
import { DEFAULT_PROMPT, runAll, sameResult } from './lib/run-all.ts';

const prompt = process.argv.slice(2).join(' ') || DEFAULT_PROMPT;
console.log(`prompt: ${prompt}\n`);
const reports = await runAll(prompt);
for (const report of reports) {
  console.log(
    `${report.sdk.padEnd(24)} ${report.mode.padEnd(5)} ${String(report.ms).padStart(6)} ms  ${JSON.stringify(report.result)}`,
  );
  if (report.answer) console.log(`${''.padEnd(43)}"${report.answer}"`);
}
console.log(`\nsame result in every SDK: ${sameResult(reports) ? 'yes' : 'NO'}`);
if (!sameResult(reports)) process.exitCode = 1;
