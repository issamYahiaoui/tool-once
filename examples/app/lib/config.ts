// Provider settings (contract C4: every adapter takes a base URL and a key). Without a key the
// app runs on the deterministic fakes in ./fake-providers.ts, so it works with no secrets.
export interface ProviderConfig {
  readonly live: boolean;
  readonly apiKey: string;
  readonly baseURL: string | undefined;
  readonly model: string;
}

type Env = Readonly<Record<string, string | undefined>>;

/** Empty strings count as unset: docker compose passes `${VAR:-}` through as "". */
function read(env: Env, name: string): string | undefined {
  const value = env[name]?.trim();
  return value === '' ? undefined : value;
}

function providerConfig(env: Env, prefix: string, defaultModel: string): ProviderConfig {
  const apiKey = read(env, `${prefix}_API_KEY`);
  return {
    live: apiKey !== undefined,
    apiKey: apiKey ?? 'fake-key',
    baseURL: read(env, `${prefix}_BASE_URL`),
    model: read(env, `${prefix}_MODEL`) ?? defaultModel,
  };
}

export function anthropicConfig(env: Env = process.env): ProviderConfig {
  return providerConfig(env, 'ANTHROPIC', 'claude-sonnet-5-5');
}

export function openAIConfig(env: Env = process.env): ProviderConfig {
  return providerConfig(env, 'OPENAI', 'gpt-5-mini');
}
