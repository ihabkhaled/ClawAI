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
  setupFiles: ['./vitest.setup.ts'],
  coverage: { thresholds: { branches: 65, functions: 80, lines: 80, statements: 80 } },
});
