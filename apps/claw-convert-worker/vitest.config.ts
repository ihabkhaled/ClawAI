import { nodePreset } from '../../tools/vitest/node-preset.mjs';

/** The shared Vitest setup; only what differs in this workspace is written here. */
export default nodePreset({
  root: import.meta.url,
  coverage: { thresholds: { branches: 60, functions: 70, lines: 70, statements: 70 } },
});
