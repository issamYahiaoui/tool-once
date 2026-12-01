import OpenAI from 'openai';
import { dispatchAll } from 'tool-once';
import { openAIResponsesFormat, toOpenAIResponsesTools } from 'tool-once/openai';
import { tools } from '../tools.ts';
import { openAIConfig } from './config.ts';
import { fakeOpenAIResponsesFetch } from './fake-providers.ts';
import { parseResult, timed, type RunReport } from './report.ts';

export async function runOpenAI(prompt: string): Promise<RunReport> {
  const config = openAIConfig();
  const client = new OpenAI({
    apiKey: config.apiKey,
    ...(config.baseURL ? { baseURL: config.baseURL } : {}),
    ...(config.live ? {} : { fetch: fakeOpenAIResponsesFetch }),
  });
  const exported = toOpenAIResponsesTools(tools);
  const { value, ms } = await timed(async () => {
    const first = await client.responses.create({
      model: config.model,
      tools: exported,
      input: prompt,
    });
    const calls = first.output.filter((item) => item.type === 'function_call');
    const outputs = await dispatchAll(tools, openAIResponsesFormat, calls);
    const second = await client.responses.create({
      model: config.model,
      tools: exported,
      input: [{ role: 'user', content: prompt }, ...calls, ...outputs],
    });
    return { call: calls[0], result: outputs[0], answer: second.output_text || undefined };
  });
  return {
    sdk: 'OpenAI SDK (Responses)',
    mode: config.live ? 'live' : 'fake',
    exported: exported[0],
    call: value.call,
    result: value.result ? parseResult(value.result.output) : undefined,
    answer: value.answer,
    ms,
  };
}
