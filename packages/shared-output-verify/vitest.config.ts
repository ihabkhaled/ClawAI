import { nodePreset } from '../../tools/vitest/node-preset.mjs';

export default nodePreset({
  root: import.meta.url,
  coverage: { thresholds: { branches: 80, functions: 80, lines: 80, statements: 80 } },
});
