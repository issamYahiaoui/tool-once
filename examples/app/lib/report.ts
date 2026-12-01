/** What one SDK run produced, shown side by side on the page and in the terminal demo. */
export interface RunReport {
  readonly sdk: string;
  /** `fake` when no API key is set and the deterministic fake provider answered. */
  readonly mode: 'fake' | 'live' | 'local';
  /** The tool definition as this SDK received it. */
  readonly exported: unknown;
  /** The call as the model (or MCP client) made it. */
  readonly call: unknown;
  /** What the tool returned, parsed back from the SDK's reply. */
  readonly result: unknown;
  /** The final text, when a model turn followed. */
  readonly answer: string | undefined;
  readonly ms: number;
}

export async function timed<T>(work: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const start = performance.now();
  const value = await work();
  return { value, ms: Math.round((performance.now() - start) * 10) / 10 };
}

export function parseResult(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}
