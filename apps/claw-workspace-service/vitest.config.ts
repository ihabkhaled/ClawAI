import { nodePreset } from '../../tools/vitest/node-preset.mjs';

/** The shared Vitest setup; only what differs in this workspace is written here. */
export default nodePreset({
  root: import.meta.url,
  aliases: {
    '@app': './src/app',
    '@common': './src/common',
    '@infrastructure': './src/infrastructure',
    '@modules': './src/modules',
  },
  // Seeds the env BEFORE any module whose @Cron decorators call AppConfig.get() at class-load time.
  setupFiles: ['./vitest.setup.ts'],
  coverage: { thresholds: { branches: 70, functions: 70, lines: 70, statements: 70 } },
});
