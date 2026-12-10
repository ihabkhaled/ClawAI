import { describe, expect, it } from 'vitest';

import { loadNginxWatcherConfig } from '../config';
import { detectInternalPathLeak } from '../internal-path-leak.detector';
import { TrafficAnomalyDetector } from '../traffic-anomaly.detector';

function line(status: number, path = '/x') {
  return {
    time: null,
    remoteAddr: '192.0.2.5',
    method: 'GET',
    path,
    protocol: 'HTTP/1.1',
    status,
    bytesSent: 10,
    referer: '-',
    userAgent: '-',
    raw: '',
  };
}

function outcomeFor(statuses: readonly number[]): unknown {
  const detector = new TrafficAnomalyDetector(loadNginxWatcherConfig());
  const findings = statuses.flatMap((status, i) => detector.observeRequest(line(status), i));
  return findings.at(0)?.outcome;
}

const twenty = (status: number): number[] => Array.from({ length: 20 }, () => status);

describe('nginx watcher findings say what was answered', () => {
  it.each([
    [401, 'refused'],
    [404, 'not-found'],
    [429, 'rate-limited'],
    [502, 'server-error'],
  ])('a run of %i is %s', (status, outcome) => {
    expect(outcomeFor(twenty(status))).toBe(outcome);
  });

  it('is served when any request in the run got content', () => {
    expect(outcomeFor([200, ...twenty(404)])).toBe('served');
  });

  it('an answering internal route is served', () => {
    const finding = detectInternalPathLeak(line(200, '/api/v1/internal/x'), {
      internalOnlyPathPrefixes: ['/api/v1/internal/'],
    });
    expect(finding?.outcome).toBe('served');
  });
});
