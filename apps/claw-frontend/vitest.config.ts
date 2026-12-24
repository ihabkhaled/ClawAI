import path from 'path';

import { defineConfig } from 'vitest/config';

// Puts globals, env, timers and mocks back after each spec file (shared with the services).
const HYGIENE = path.resolve(__dirname, '../../tools/vitest/isolation-hygiene.setup.mjs');

/** The ES build of a Testing Library package; its CommonJS build cannot be loaded again for every file. */
const esBuild = (name: string, file: string): string =>
  path.join(path.dirname(require.resolve(`${name}/package.json`)), file);

// We intentionally do NOT use @vitejs/plugin-react here. The plugin imports
// `vite/internal` which is no longer exported in the vite version that vitest 4
// bundles, so the plugin fails to load on container startup. Vitest 4 + esbuild
// JSX transform handle React fine for unit/integration tests; we lose Fast Refresh
// (irrelevant in test runs) but gain a working test runner across host + container.
export default defineConfig({
  test: {
    // jsdom, with a new window for every spec file: see tests/jsdom-environment.ts.
    environment: './tests/jsdom-environment.ts',
    globals: true,
    // A worker runs many spec files instead of starting again (node, React, the app's dependencies) for each
    // one, about 4x faster. The setup files below give every file a clean world, as a new process did.
    isolate: false,
    // Testing Library keeps what it saw when it was first loaded: `screen` is bound to that window's body,
    // and the act() setup and the unmount after each test are hooks of the first file only. Loaded again for
    // every file (see the aliases below) it follows the window of the file that runs.
    server: { deps: { inline: [/@testing-library\//u] } },
    setupFiles: [
      './tests/new-window.setup.ts',
      './tests/setup.ts',
      HYGIENE,
      './tests/env-object.setup.ts',
    ],
    exclude: ['**/node_modules/**', '**/dist/**', '**/tests/e2e/**'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      thresholds: { branches: 60, functions: 60, lines: 60, statements: 60 },
      exclude: ['src/components/ui/**', 'node_modules', '.next', 'tests'],
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@testing-library/react': esBuild(
        '@testing-library/react',
        'dist/@testing-library/react.esm.js',
      ),
      '@testing-library/dom': esBuild('@testing-library/dom', 'dist/@testing-library/dom.esm.js'),
      // The registry setting text guard runs the services' settings files, which import this package.
      '@claw/shared-settings': path.resolve(
        __dirname,
        '../../packages/shared-settings/src/index.ts',
      ),
      // See tests/server-only-stub.ts: the real guard runs in `next build`.
      'server-only': path.resolve(__dirname, './tests/server-only-stub.ts'),
    },
  },
});
