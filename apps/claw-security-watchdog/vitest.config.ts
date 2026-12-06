import { defineConfig } from 'vitest/config';

/** Plain Node service (no NestJS, no decorators): the default transform is enough. */
export default defineConfig({
  test: {
    globals: false,
    environment: 'node',
    exclude: ['**/node_modules/**', '**/dist/**'],
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      reportsDirectory: './coverage',
      include: ['src/**/*.ts'],
      exclude: ['src/main.ts', 'src/**/*.types.ts', 'src/**/*.constants.ts', 'src/**/index.ts'],
      // Measured 2026-12-06: 82 % statements, 76 % branches, 77 % functions, 82 % lines. Floors sit just below.
      thresholds: { branches: 70, functions: 72, lines: 78, statements: 78 },
    },
  },
});
