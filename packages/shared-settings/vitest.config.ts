import { defineConfig } from 'vitest/config';

/**
 * Pure TypeScript package: no decorators, no Nest, so none of the swc plugin or
 * reflect-metadata setup the Nest-facing packages need. Coverage floors match
 * every other shared package (tools/coverage/thresholds.json).
 */
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['**/*.spec.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      reportsDirectory: './coverage',
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.module.ts',
        'src/**/*.type.ts',
        'src/**/*.types.ts',
        'src/**/*.constants.ts',
        'src/**/*.enum.ts',
        'src/**/index.ts',
        'src/**/__tests__/**',
      ],
      thresholds: { branches: 80, functions: 80, lines: 80, statements: 80 },
    },
  },
});
