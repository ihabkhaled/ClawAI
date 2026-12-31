// The shared Vitest setup of the NestJS services and the packages they use.
//
// Two things make it fast (image-service, 67 files, CPU seconds: 56 before, 19 after):
//  1. isolate: false. By default every spec file gets a fresh process that loads Nest, Prisma and every
//     shared package again. Workers are reused instead, and isolation-hygiene.setup.mjs gives each file
//     back a clean world.
//  2. fsModuleCache. Transformed code stays on disk between runs.
//
// Proof that a workspace still runs the same tests with the same results, in shuffled file order:
//   node tools/vitest/verify-suite.mjs --ws=<dir> --ref=<commit before the change>
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

const require = createRequire(import.meta.url);
const HYGIENE = fileURLToPath(new URL('./isolation-hygiene.setup.mjs', import.meta.url));

const SPEC_DATABASE = fileURLToPath(new URL('./spec-database.setup.mjs', import.meta.url));
const SPEC_DATABASE_FILE = fileURLToPath(new URL('./spec-database.file.mjs', import.meta.url));

const EXCLUDE = ['**/node_modules/**', '**/dist/**', '**/.next/**'];
const COVERAGE_EXCLUDE = [
  'src/**/*.module.ts',
  'src/main.ts',
  'src/**/*.type.ts',
  'src/**/*.types.ts',
  'src/**/*.constants.ts',
  'src/**/*.enum.ts',
  'src/**/index.ts',
];

/**
 * Not optional: without swc the decorator METADATA is missing, and Test.createTestingModule resolves every
 * injected constructor parameter to undefined. Dependency injection then fails silently rather than loudly.
 */
const decoratorMetadata = () =>
  swc.vite({
    module: { type: 'es6' },
    jsc: {
      target: 'es2022',
      parser: { syntax: 'typescript', decorators: true },
      transform: { legacyDecorator: true, decoratorMetadata: true },
    },
  });

/** Installed version, found by walking up from the entry file: not every package exports its package.json. */
function versionOf(name) {
  for (let dir = dirname(require.resolve(name)); dir !== dirname(dir); dir = dirname(dir)) {
    try {
      const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      if (manifest.name === name) return manifest.version;
    } catch {
      // No package.json at this level.
    }
  }
  throw new Error(`Cannot find the version of ${name}`);
}

/**
 * Vitest's cache key covers the file, the config and the plugin names, not the VERSION of the compiler behind
 * a plugin. Adding it means an upgrade never reuses code the old version produced.
 */
function compilerVersionsInCacheKey() {
  const versions = ['vitest', 'vite', 'unplugin-swc', '@swc/core'].map(versionOf).join(' ');
  const key = createHash('sha256').update(versions).digest('hex');
  return {
    name: 'claw-vitest-cache-key',
    configureVitest: ({ defineCacheKeyGenerator }) => defineCacheKeyGenerator(() => key),
  };
}

/**
 * @param {object} options
 * @param {string} [options.root]                   import.meta.url of the workspace's config; needed by aliases
 * @param {Record<string, string>} [options.aliases] import alias -> path relative to the workspace
 * @param {string[]} [options.setupFiles]           workspace setup files
 * @param {{ thresholds: object, excludeAlso?: string[] }} options.coverage
 */
export function nodePreset({ root, aliases = {}, setupFiles = [], coverage }) {
  const alias = Object.entries(aliases).map(([name, path]) => [name, new URL(path, root).pathname]);
  return defineConfig({
    plugins: [decoratorMetadata(), compilerVersionsInCacheKey()],
    test: {
      globals: true,
      environment: 'node',
      // Not src/** only: some specs live outside it (prisma/seeders/__tests__), and narrowing this would
      // drop them silently.
      include: ['**/*.spec.ts'],
      exclude: EXCLUDE,
      // Nest reads decorator metadata through reflect-metadata's global shim, so that loads first.
      // The spec database comes before HYGIENE, which puts process.env back after each file.
      setupFiles: ['reflect-metadata', SPEC_DATABASE_FILE, HYGIENE, ...setupFiles],
      globalSetup: [SPEC_DATABASE],
      testTimeout: 30_000,
      isolate: false,
      fsModuleCache: true,
      coverage: {
        provider: 'v8',
        reportsDirectory: './coverage',
        include: ['src/**/*.ts'],
        exclude: [...COVERAGE_EXCLUDE, ...(coverage.excludeAlso ?? [])],
        thresholds: coverage.thresholds,
      },
    },
    resolve: { alias: Object.fromEntries(alias) },
  });
}
