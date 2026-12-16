// A spec may write `process.env = { ...process.env }`. vi.unstubAllEnvs and the hygiene file only know the
// original object, so the next file would find stubs it cannot remove. Put the original object back.
import { afterAll } from 'vitest';

const KEY = Symbol.for('claw.frontend.test.processEnv');
const world = globalThis as Record<symbol, NodeJS.ProcessEnv | undefined>;
const original = (world[KEY] ??= process.env);

afterAll(() => {
  process.env = original;
});
