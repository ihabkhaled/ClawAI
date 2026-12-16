import { nodePreset } from '../../tools/vitest/node-preset.mjs';

/** The shared Vitest setup; only what differs in this workspace is written here. */
export default nodePreset({
  coverage: { thresholds: { branches: 80, functions: 80, lines: 80, statements: 80 } },
});
