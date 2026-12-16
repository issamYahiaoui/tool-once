import { defineConfig } from 'vitest/config';

// Contract tests against the real provider APIs. Each suite is skipped unless its key is set.
export default defineConfig({
  test: {
    include: ['test/live/**/*.live.test.ts'],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    // Provider suites are independent; one request at a time keeps rate limits out of the way.
    fileParallelism: false,
  },
});
