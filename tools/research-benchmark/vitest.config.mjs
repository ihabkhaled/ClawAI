// Vitest for the offline research quality benchmark (see README.md). It compiles
// research-service source the same way the service's own tests do.
import { fileURLToPath, URL } from 'node:url';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

const serviceSrc = (folder) =>
  fileURLToPath(new URL(`../../apps/claw-research-service/src/${folder}`, import.meta.url));

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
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
    environment: 'node',
    include: ['research-quality.benchmark.mjs'],
    setupFiles: ['./setup.mjs'],
    testTimeout: 60_000,
    // A gate reads the source as it is now, never a transform cached by an earlier run.
    fsModuleCache: false,
  },
  resolve: {
    alias: {
      '@app': serviceSrc('app'),
      '@common': serviceSrc('common'),
      '@infrastructure': serviceSrc('infrastructure'),
      '@modules': serviceSrc('modules'),
    },
  },
});
