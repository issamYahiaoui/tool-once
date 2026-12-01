// Provider settings (contract C4: every adapter takes a base URL and a key). Without a key the
// app runs on the deterministic fakes in ./fake-providers.ts, so it works with no secrets.
export interface ProviderConfig {
  readonly live: boolean;
  readonly apiKey: string;
  readonly baseURL: string | undefined;
  readonly model: string;
}

export function anthropicConfig(env = process.env): ProviderConfig {
  return {
    live: Boolean(env.ANTHROPIC_API_KEY),
    apiKey: env.ANTHROPIC_API_KEY ?? 'fake-key',
    baseURL: env.ANTHROPIC_BASE_URL,
    model: env.ANTHROPIC_MODEL ?? 'claude-sonnet-5-5',
  };
}

export function openAIConfig(env = process.env): ProviderConfig {
  return {
    live: Boolean(env.OPENAI_API_KEY),
    apiKey: env.OPENAI_API_KEY ?? 'fake-key',
    baseURL: env.OPENAI_BASE_URL,
    model: env.OPENAI_MODEL ?? 'gpt-5-mini',
  };
}
