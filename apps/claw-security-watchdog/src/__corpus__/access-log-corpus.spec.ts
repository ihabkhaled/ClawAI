import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { WatchdogEvent } from '../shared/event-bus';
import { loadLogWatcherConfig } from '../watchers/log/config';
import { LogWatcherEngine } from '../watchers/log/log-watcher.engine';

interface CorpusCase {
  name: string;
  lines: string[];
  expect: { kind: string; outcome: string; severity: string }[];
}

const { cases } = JSON.parse(
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fixed repo file.
  readFileSync(new URL('access-log.corpus.json', import.meta.url), 'utf8'),
) as { cases: CorpusCase[] };

function replay(lines: readonly string[]): WatchdogEvent[] {
  const events: WatchdogEvent[] = [];
  const engine = new LogWatcherEngine(loadLogWatcherConfig(), (event) => events.push(event));
  for (const [index, line] of lines.entries()) {
    engine.processLine({
      source: 'nginx-access',
      filePath: '/logs/access.log',
      line,
      seq: index + 1,
    });
  }
  return events;
}

describe('access-log corpus', () => {
  it('uses documentation addresses only', () => {
    for (const line of cases.flatMap((entry) => entry.lines)) {
      expect(line.startsWith('192.0.2.')).toBe(true);
    }
  });

  it.each(cases)('$name', ({ lines, expect: expected }) => {
    const found = replay(lines).map((event) => ({
      kind: event.rawEvidence['kind'],
      outcome: event.rawEvidence['outcome'],
      severity: event.severity,
    }));
    expect(found).toEqual(expected);
  });
});
