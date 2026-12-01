import Anthropic from '@anthropic-ai/sdk';
import { dispatchAll } from 'tool-once';
import { anthropicFormat, toAnthropicTools } from 'tool-once/anthropic';
import { tools } from '../tools.ts';
import { anthropicConfig } from './config.ts';
import { fakeAnthropicFetch } from './fake-providers.ts';
import { parseResult, timed, type RunReport } from './report.ts';

export async function runAnthropic(prompt: string): Promise<RunReport> {
  const config = anthropicConfig();
  const client = new Anthropic({
    apiKey: config.apiKey,
    ...(config.baseURL ? { baseURL: config.baseURL } : {}),
    ...(config.live ? {} : { fetch: fakeAnthropicFetch }),
  });
  const exported = toAnthropicTools(tools);
  const { value, ms } = await timed(async () => {
    const messages: Anthropic.MessageParam[] = [{ role: 'user', content: prompt }];
    const first = await client.messages.create({
      model: config.model,
      max_tokens: 512,
      tools: exported,
      messages,
    });
    const calls = first.content.filter((block) => block.type === 'tool_use');
    const results = await dispatchAll(tools, anthropicFormat, calls);
    const second = await client.messages.create({
      model: config.model,
      max_tokens: 512,
      tools: exported,
      messages: [
        ...messages,
        { role: 'assistant', content: first.content },
        { role: 'user', content: results },
      ],
    });
    const answer = second.content.find((block) => block.type === 'text')?.text;
    return { call: calls[0], result: results[0], answer };
  });
  return {
    sdk: 'Anthropic SDK',
    mode: config.live ? 'live' : 'fake',
    exported: exported[0],
    call: value.call,
    result: value.result ? parseResult(value.result.content) : undefined,
    answer: value.answer,
    ms,
  };
}
