import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

/**
 * Nest-facing package: the swc plugin is not optional. Vitest transforms with esbuild, esbuild does not
 * emit decorator METADATA, and without it `Test.createTestingModule` resolves an injected constructor
 * parameter to undefined silently. swc emits it. Coverage floors match every other shared package
 * (tools/coverage/thresholds.json).
 */
export default defineConfig({
  plugins: [
    swc.vite({
      module: { type: 'es6' },
      jsc: {
        target: 'es2022',
        parser: { syntax: 'typescript', decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true },
      },
    }),
  ],
  test: {
    globals: true,
    environment: 'node',
    include: ['**/*.spec.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    setupFiles: ['reflect-metadata'],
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
