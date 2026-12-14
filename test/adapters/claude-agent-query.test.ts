// Runs exported tools inside the Claude Agent SDK's own agent loop (`query()`), against a local
// fake of the Messages API, so no API key or network is needed.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { query } from '@anthropic-ai/claude-agent-sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toClaudeAgentServer } from '../../src/claude-agent.js';
import { getWeather } from '../fixtures.js';

interface ContentBlock {
  readonly type: string;
  readonly [key: string]: unknown;
}

interface MessagesRequest {
  readonly model: string;
  readonly stream?: boolean;
  readonly tools?: readonly { readonly name: string }[];
  readonly messages: readonly { readonly content: string | readonly ContentBlock[] }[];
}

const TOOL = 'mcp__tool-once__get_weather';

/**
 * A model that calls `get_weather` with the arguments under test, then answers with the text of
 * the tool result it got back.
 */
function fakeModel(args: () => unknown) {
  return (request: MessagesRequest): ContentBlock[] => {
    const last = request.messages.at(-1)?.content ?? '';
    const blocks: readonly ContentBlock[] = typeof last === 'string' ? [] : last;
    const result = blocks.find((block) => block.type === 'tool_result');
    if (result) return [{ type: 'text', text: toolResultText(result) }];
    if (request.tools?.some((tool) => tool.name === TOOL)) {
      return [{ type: 'tool_use', id: 'toolu_1', name: TOOL, input: args() }];
    }
    return [{ type: 'text', text: 'the tool was not offered' }];
  };
}

function toolResultText(result: ContentBlock): string {
  const content = result.content;
  if (typeof content === 'string') return content;
  return (content as { text?: string }[]).map((part) => part.text ?? '').join('');
}

function reply(res: ServerResponse, request: MessagesRequest, content: ContentBlock[]): void {
  const stopReason = content.some((block) => block.type === 'tool_use') ? 'tool_use' : 'end_turn';
  const message = {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: request.model,
    content,
    stop_reason: stopReason,
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  };
  if (request.stream !== true) {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(message));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const send = (type: string, data: object) =>
    res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  send('message_start', { message: { ...message, content: [], stop_reason: null } });
  content.forEach((block, index) => {
    if (block.type === 'tool_use') {
      send('content_block_start', { index, content_block: { ...block, input: {} } });
      const json = JSON.stringify(block.input);
      send('content_block_delta', {
        index,
        delta: { type: 'input_json_delta', partial_json: json },
      });
    } else {
      send('content_block_start', { index, content_block: { type: 'text', text: '' } });
      send('content_block_delta', { index, delta: { type: 'text_delta', text: block.text } });
    }
    send('content_block_stop', { index });
  });
  send('message_delta', {
    delta: { stop_reason: stopReason, stop_sequence: null },
    usage: { output_tokens: 1 },
  });
  send('message_stop', {});
  res.end();
}

let toolArgs: unknown = {};
const model = fakeModel(() => toolArgs);
const api = createServer((req: IncomingMessage, res: ServerResponse) => {
  let body = '';
  req.on('data', (chunk: Buffer) => (body += chunk.toString()));
  req.on('end', () => {
    if (req.url?.startsWith('/v1/messages/count_tokens')) {
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"input_tokens":1}');
    } else if (req.url?.startsWith('/v1/messages')) {
      const request = JSON.parse(body) as MessagesRequest;
      reply(res, request, model(request));
    } else {
      res.writeHead(404).end();
    }
  });
});
let baseUrl = '';
const home = mkdtempSync(join(tmpdir(), 'tool-once-claude-'));

beforeAll(async () => {
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(api.address() as AddressInfo).port.toString()}`;
});

afterAll(() => {
  api.close();
  rmSync(home, { recursive: true, force: true });
});

async function runAgent(args: unknown): Promise<string> {
  toolArgs = args;
  let answer = '';
  for await (const message of query({
    prompt: 'What is the weather in Paris?',
    options: {
      mcpServers: { 'tool-once': toClaudeAgentServer([getWeather]) },
      allowedTools: [TOOL],
      tools: [],
      maxTurns: 3,
      env: {
        PATH: process.env.PATH,
        HOME: home,
        ANTHROPIC_BASE_URL: baseUrl,
        ANTHROPIC_API_KEY: 'fake-key',
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
      },
    },
  })) {
    if (message.type === 'result' && message.subtype === 'success') answer = message.result;
  }
  return answer;
}

describe('Claude Agent SDK query()', () => {
  it('runs the tool inside the agent loop', { timeout: 60_000 }, async () => {
    const answer = await runAgent({ city: 'Paris' });
    expect(JSON.parse(answer)).toEqual(await getWeather.run({ city: 'Paris' }));
  });

  it('returns the shared error body to the model', { timeout: 60_000 }, async () => {
    const answer = await runAgent({ city: 1 });
    expect(JSON.parse(answer)).toMatchObject({
      error: { code: 'invalid_arguments', tool: 'get_weather', issues: [{ path: ['city'] }] },
    });
  });
});
