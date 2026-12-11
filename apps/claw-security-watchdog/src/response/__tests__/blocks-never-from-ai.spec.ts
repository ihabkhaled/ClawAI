/* eslint-disable security/detect-non-literal-fs-filename -- reads this service's own sources. */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(__dirname, '../..');

function sources(module: string): string {
  const directory = path.join(SRC, module);
  return readdirSync(directory)
    .filter((name) => name.endsWith('.ts'))
    .map((name) => readFileSync(path.join(directory, name), 'utf8'))
    .join('\n');
}

// ADR-282: what a model says (an attacker can steer it) must never block anything.
describe('AI output never triggers a block', () => {
  it('auto-block reads nothing from either AI module', () => {
    expect(sources('response')).not.toMatch(/from '\.\.\/ai-/u);
  });

  it('AI analysis cannot reach the blocks or publish an event or a finding', () => {
    const ai = sources('ai-alerts');
    expect(ai).not.toMatch(/from '\.\.\/(response|auto-action)\//u);
    expect(ai).not.toMatch(/emitWatchdogEvent|watchdog_findings|watchdog_events|watchdog_blocks/u);
  });
});
