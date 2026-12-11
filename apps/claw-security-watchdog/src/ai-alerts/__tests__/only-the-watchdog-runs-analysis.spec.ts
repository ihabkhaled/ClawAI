/* eslint-disable security/detect-non-literal-fs-filename -- reads this service's own sources. */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(__dirname, '../..');

function sourceFiles(): string[] {
  return readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .map((name) => name.replaceAll('\\', '/'))
    .filter((name) => name.endsWith('.ts') && !name.includes('__tests__'));
}

const read = (name: string): string => readFileSync(path.join(SRC, name), 'utf8');

const filesMatching = (pattern: RegExp): string[] =>
  sourceFiles()
    .filter((name) => pattern.test(read(name)))
    .sort();

// ADR-290: this call skips every credit and quota, so only the watchdog's own code may make it.
describe('only the watchdog itself can run an analysis', () => {
  it('the routes file never reaches the analyst or the model', () => {
    expect(read('ai-alerts/ai-alerts.routes.ts')).not.toMatch(
      /analyst|analyse[A-Z(]|callModel|ModelCaller|model-caller/u,
    );
  });

  it('is called by the timer and the before-email path, and by nothing else', () => {
    expect(filesMatching(/\.(analyse|analyseBeforeEmail|analyseNewAlerts)\(/u)).toEqual([
      'ai-alerts/alert-analyst.ts',
      'ai-alerts/email-advice.ts',
      'ai-alerts/index.ts',
    ]);
  });

  it('only the runtime builds the caller that holds the provider key', () => {
    expect(filesMatching(/createConnectorModelCaller/u)).toEqual([
      'ai-alerts/connector-model-caller.ts',
      'ai-alerts/index.ts',
    ]);
  });
});
