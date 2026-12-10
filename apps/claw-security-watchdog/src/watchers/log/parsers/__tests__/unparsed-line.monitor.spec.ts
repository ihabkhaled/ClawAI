import { describe, expect, it } from 'vitest';
import type { WatchdogEvent } from '../../../../shared/event-bus';
import { loadLogWatcherConfig } from '../../config';
import { LogWatcherEngine } from '../../log-watcher.engine';
import { UnparsedLineMonitor } from '../unparsed-line.monitor';

const HOUR = 60 * 60_000;

describe('UnparsedLineMonitor', () => {
  it('reports the first unreadable line at once, then the total an hour later', () => {
    const monitor = new UnparsedLineMonitor();
    const first = monitor.observe('/log', 'garbage', 0);
    expect(first).toMatchObject({ kind: 'monitoring-gap', severity: 'suspicious', source: '/log' });
    expect(first?.evidence).toMatchObject({ unparsedLines: 1, sample: 'garbage' });
    expect(monitor.observe('/log', 'garbage', 1)).toBeNull();
    expect(monitor.observe('/log', 'garbage', 2)).toBeNull();
    const later = monitor.observe('/log', 'garbage', HOUR);
    expect(later?.evidence).toMatchObject({ unparsedLines: 3 });
    expect(later?.summary).toBe(first?.summary);
  });

  it.each([
    '',
    '2026/12/10 10:08:03 [error] 31#31: *5 connect() failed while connecting to upstream',
    'nginx: [warn] conflicting server name',
    '/docker-entrypoint.sh: Configuration complete; ready for start up',
    '10-listen-on-ipv6-by-default.sh: info: Enabled listen on IPv6',
  ])('stays quiet for expected non-request output %#', (line) => {
    expect(new UnparsedLineMonitor().observe('/log', line, 0)).toBeNull();
  });

  it('redacts and caps the sample', () => {
    const finding = new UnparsedLineMonitor().observe('/log', `?token=abc ${'x'.repeat(5_000)}`, 0);
    const { sample } = finding?.evidence as { sample: string };
    expect(sample).not.toContain('abc');
    expect(sample.length).toBeLessThan(400);
  });

  it('is published by the engine for an access log line', () => {
    const events: WatchdogEvent[] = [];
    const engine = new LogWatcherEngine(loadLogWatcherConfig(), (event) => events.push(event));
    engine.processLine({ source: 'nginx-access', filePath: '/log', line: 'not a request', seq: 1 });
    expect(events.map((event) => event.rawEvidence)).toMatchObject([{ kind: 'monitoring-gap' }]);
  });
});
