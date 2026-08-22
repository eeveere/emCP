import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: { reporter: ['text', 'html'] },
    exclude: [
      ...configDefaults.exclude,
      'dist/**',
      ...(process.env.RUN_LIVE_EMBEDDING_TEST === '1'
        ? []
        : ['tests/integration/live-embedding.test.ts']),
    ],
    testTimeout: 10_000,
  },
});
