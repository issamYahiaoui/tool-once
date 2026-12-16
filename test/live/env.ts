/**
 * Settings for the live contract tests. Each provider's suite runs only when its key is set;
 * the SDKs read the keys and base URLs (ANTHROPIC_BASE_URL, OPENAI_BASE_URL,
 * GOOGLE_GEMINI_BASE_URL) from the environment themselves, so a gateway works too.
 */
export const live = {
  anthropic: {
    enabled: Boolean(process.env.ANTHROPIC_API_KEY),
    model: process.env.TOOL_ONCE_LIVE_ANTHROPIC_MODEL ?? 'claude-haiku-5-5',
  },
  openai: {
    enabled: Boolean(process.env.OPENAI_API_KEY),
    model: process.env.TOOL_ONCE_LIVE_OPENAI_MODEL ?? 'gpt-5-mini',
  },
  gemini: {
    enabled: Boolean(process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY),
    model: process.env.TOOL_ONCE_LIVE_GEMINI_MODEL ?? 'gemini-2.5-flash',
  },
} as const;

/** The prompt every live suite sends; the tool choice is forced, so the model must call it. */
export const PROMPT = 'What is the weather in Paris? Use the get_weather tool.';
