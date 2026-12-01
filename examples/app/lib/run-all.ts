import { runAiSdk } from './run-ai-sdk.ts';
import { runAnthropic } from './run-anthropic.ts';
import { runMcp } from './run-mcp.ts';
import { runOpenAI } from './run-openai.ts';
import type { RunReport } from './report.ts';

export const DEFAULT_PROMPT = 'What is the weather in Paris?';

/** Runs the same prompt through every integration, in order. */
export async function runAll(prompt: string = DEFAULT_PROMPT): Promise<RunReport[]> {
  return [
    await runAnthropic(prompt),
    await runOpenAI(prompt),
    await runAiSdk(prompt),
    await runMcp(prompt),
  ];
}

/** True when every integration got the same tool result. */
export function sameResult(reports: readonly RunReport[]): boolean {
  return new Set(reports.map((report) => JSON.stringify(report.result))).size === 1;
}
