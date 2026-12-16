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
  coverage: { thresholds: { branches: 10, functions: 10, lines: 10, statements: 10 } },
});
