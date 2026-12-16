import {
  FunctionCallingConfigMode,
  GoogleGenAI,
  type Content,
  type FunctionCall,
  type GenerateContentResponse,
} from '@google/genai';
import { beforeAll, describe, expect, it } from 'vitest';
import { dispatch, dispatchAll } from '../../src/index.js';
import { geminiFormat, toGeminiTool, type GeminiFunctionResponse } from '../../src/gemini.js';
import { deleteFile, getWeather } from '../fixtures.js';
import { live, PROMPT } from './env.js';

const tools = [getWeather, deleteFile];

describe.skipIf(!live.gemini.enabled)('live: Gemini API', () => {
  const { model } = live.gemini;
  const config = { tools: [toGeminiTool(tools)] };
  const user: Content = { role: 'user', parts: [{ text: PROMPT }] };
  let ai: GoogleGenAI;
  let first: GenerateContentResponse;
  let calls: FunctionCall[];

  function answer(responses: GeminiFunctionResponse[]) {
    const modelTurn = first.candidates?.[0]?.content;
    if (!modelTurn) throw new Error('no model turn');
    const reply: Content = {
      role: 'user',
      parts: responses.map((functionResponse) => ({ functionResponse })),
    };
    return ai.models.generateContent({ model, config, contents: [user, modelTurn, reply] });
  }

  beforeAll(async () => {
    // Constructed here, not at collection time: without a key the constructor throws.
    ai = new GoogleGenAI({});
    first = await ai.models.generateContent({
      model,
      contents: [user],
      config: {
        ...config,
        toolConfig: {
          functionCallingConfig: {
            mode: FunctionCallingConfigMode.ANY,
            allowedFunctionNames: ['get_weather'],
          },
        },
      },
    });
    calls = first.functionCalls ?? [];
  });

  it('accepts the exported declarations and returns a call that dispatches', async () => {
    expect(calls.map((call) => call.name)).toEqual(['get_weather']);
    const responses = await dispatchAll(tools, geminiFormat, calls);
    expect(responses[0]?.response).toHaveProperty('output');
    expect(JSON.stringify(responses[0]?.response)).toMatch(/paris/i);

    const second = await answer(responses);
    expect(second.text).toBeTruthy();
  });

  it('accepts the shared error body as a functionResponse', async () => {
    const [call] = calls;
    if (!call) throw new Error('no functionCall');
    const response = await dispatch(tools, geminiFormat, { ...call, args: { city: 42 } });
    expect(response.response).toMatchObject({ error: { code: 'invalid_arguments' } });

    const second = await answer([response]);
    expect(second.candidates?.[0]?.finishReason).toBeTruthy();
  });
});
