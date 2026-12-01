import { describe, expect, it } from 'vitest';
import { anthropicConfig, openAIConfig } from '../lib/config.ts';

describe('provider config', () => {
  it('uses the fakes when no key is set', () => {
    expect(anthropicConfig({})).toEqual({
      live: false,
      apiKey: 'fake-key',
      baseURL: undefined,
      model: 'claude-sonnet-5-5',
    });
  });

  it('treats empty strings from docker compose as unset', () => {
    const config = openAIConfig({ OPENAI_API_KEY: '', OPENAI_BASE_URL: ' ', OPENAI_MODEL: '' });
    expect(config).toEqual({
      live: false,
      apiKey: 'fake-key',
      baseURL: undefined,
      model: 'gpt-5-mini',
    });
  });

  it('goes live with a key and honours the base URL (contract C4)', () => {
    const config = anthropicConfig({
      ANTHROPIC_API_KEY: 'sk-test',
      ANTHROPIC_BASE_URL: 'http://localhost:8080',
    });
    expect(config.live).toBe(true);
    expect(config.baseURL).toBe('http://localhost:8080');
  });
});
