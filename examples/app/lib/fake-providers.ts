// Deterministic stand-ins for the Anthropic Messages and OpenAI Responses HTTP APIs. They are
// passed to the official SDK clients as `fetch`, so the SDK code path is the real one.
// Turn 1: ask for get_weather with the city named in the prompt. Turn 2: answer from the result.

type Json = Record<string, unknown>;

function textOf(block: unknown): string {
  if (typeof block !== 'object' || block === null || !('text' in block)) return '';
  return typeof block.text === 'string' ? block.text : '';
}

export function cityFromPrompt(prompt: string): string {
  const match = /weather in ([^?.!,]+)/i.exec(prompt);
  return match?.[1]?.trim() ?? 'Paris';
}

function sentence(resultText: string): string {
  const result = JSON.parse(resultText) as {
    city?: string;
    temperature?: number;
    unit?: string;
    conditions?: string;
    error?: { message: string };
  };
  if (result.error) return `The tool failed: ${result.error.message}`;
  const unit = result.unit === 'fahrenheit' ? '°F' : '°C';
  return `It is ${String(result.temperature)}${unit} and ${String(result.conditions)} in ${String(result.city)}.`;
}

function json(body: Json): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function bodyOf(init: RequestInit | undefined): Json {
  return JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Json;
}

export function fakeAnthropicFetch(
  _input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> {
  const body = bodyOf(init);
  const messages = body.messages as { role: string; content: string | Json[] }[];
  const last = messages.at(-1);
  const toolResult = Array.isArray(last?.content)
    ? last.content.find((block) => block.type === 'tool_result')
    : undefined;
  const base = {
    id: 'msg_fake',
    type: 'message',
    role: 'assistant',
    model: body.model,
    stop_sequence: null,
    usage: { input_tokens: 0, output_tokens: 0 },
  };
  if (toolResult) {
    const content = toolResult.content;
    const text = Array.isArray(content) ? textOf(content[0]) : String(content);
    return Promise.resolve(
      json({ ...base, stop_reason: 'end_turn', content: [{ type: 'text', text: sentence(text) }] }),
    );
  }
  const first = messages[0]?.content;
  const prompt = typeof first === 'string' ? first : textOf(first?.[0]);
  return Promise.resolve(
    json({
      ...base,
      stop_reason: 'tool_use',
      content: [
        {
          type: 'tool_use',
          id: 'toolu_fake_1',
          name: 'get_weather',
          input: { city: cityFromPrompt(prompt) },
          caller: { type: 'direct' },
        },
      ],
    }),
  );
}

export function fakeOpenAIResponsesFetch(
  _input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> {
  const body = bodyOf(init);
  const input = body.input as string | Json[];
  const output = Array.isArray(input)
    ? input.find((item) => item.type === 'function_call_output')
    : undefined;
  const base = {
    id: 'resp_fake',
    object: 'response',
    created_at: 0,
    status: 'completed',
    model: body.model,
    parallel_tool_calls: true,
    tool_choice: 'auto',
    tools: [],
  };
  if (output) {
    return Promise.resolve(
      json({
        ...base,
        output: [
          {
            type: 'message',
            id: 'msg_fake',
            role: 'assistant',
            status: 'completed',
            content: [
              { type: 'output_text', text: sentence(String(output.output)), annotations: [] },
            ],
          },
        ],
      }),
    );
  }
  const prompt = typeof input === 'string' ? input : '';
  return Promise.resolve(
    json({
      ...base,
      output: [
        {
          type: 'function_call',
          id: 'fc_fake_1',
          call_id: 'call_fake_1',
          status: 'completed',
          name: 'get_weather',
          arguments: JSON.stringify({ city: cityFromPrompt(prompt) }),
        },
      ],
    }),
  );
}
