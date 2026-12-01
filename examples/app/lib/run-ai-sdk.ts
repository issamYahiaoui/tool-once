import { createAnthropic } from '@ai-sdk/anthropic';
import { generateText, isStepCount } from 'ai';
import { toAiSdkTools } from 'tool-once/ai';
import { getWeather, tools } from '../tools.ts';
import { anthropicConfig } from './config.ts';
import { fakeAnthropicFetch } from './fake-providers.ts';
import { timed, type RunReport } from './report.ts';

export async function runAiSdk(prompt: string): Promise<RunReport> {
  const config = anthropicConfig();
  const anthropic = createAnthropic({
    apiKey: config.apiKey,
    ...(config.baseURL ? { baseURL: config.baseURL } : {}),
    ...(config.live ? {} : { fetch: fakeAnthropicFetch }),
  });
  const toolSet = toAiSdkTools(tools);
  const { value, ms } = await timed(() =>
    generateText({
      model: anthropic(config.model),
      tools: toolSet,
      stopWhen: isStepCount(2),
      prompt,
    }),
  );
  const call = value.steps[0]?.toolCalls[0];
  const result = value.steps[0]?.toolResults[0];
  return {
    sdk: 'Vercel AI SDK',
    mode: config.live ? 'live' : 'fake',
    exported: {
      [getWeather.name]: { ...toolSet[getWeather.name], inputSchema: getWeather.inputJsonSchema },
    },
    call: call
      ? { toolCallId: call.toolCallId, toolName: call.toolName, input: call.input }
      : undefined,
    result: result?.output,
    answer: value.text || undefined,
    ms,
  };
}
