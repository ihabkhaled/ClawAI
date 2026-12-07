import { describe, expect, it } from 'vitest';

import { loadNginxWatcherConfig } from '../config';
import { TrafficAnomalyDetector } from '../traffic-anomaly.detector';
import type { NginxFinding, ParsedNginxAccessLine } from '../types';

function line(
  path: string,
  status: number,
  method = 'GET',
  remoteAddr = '203.0.113.9',
): ParsedNginxAccessLine {
  return {
    time: null,
    remoteAddr,
    method,
    path,
    protocol: 'HTTP/1.1',
    status,
    bytesSent: 1,
    referer: '-',
    userAgent: 'agent',
    raw: '',
  };
}

function detector(): TrafficAnomalyDetector {
  return new TrafficAnomalyDetector({
    trafficWindowMs: 60_000,
    trafficBaselineWindowMs: 600_000,
    trafficSpikeAbsoluteThreshold: 6,
    trafficSpikeMultiplier: 3,
    errorRateMinCount: 6,
    errorRateThresholdRatio: 0.5,
  });
}

/** Six failing requests: spike and error rate trip together on the last one. */
function burst(target: TrafficAnomalyDetector, startMs: number): NginxFinding[] {
  return [0, 1, 2, 3, 4, 5].flatMap((i) => target.observeRequest(line('/x', 404), startMs + i));
}

function combined(findings: NginxFinding[]): NginxFinding | undefined {
  return findings.find((finding) => finding.kind === 'traffic-spike-with-high-error-rate');
}

describe('traffic anomaly for a signed-in admin', () => {
  it('defaults the spike threshold to 600', () => {
    expect(loadNginxWatcherConfig().trafficSpikeAbsoluteThreshold).toBe(600);
  });

  it('stays suspicious after a 2xx admin request', () => {
    const target = detector();
    target.observeRequest(line('/api/v1/admin/plans', 200), 0);
    // Past the traffic window, so the success is remembered but no longer counted in it.
    expect(combined(burst(target, 120_000))?.severity).toBe('suspicious');
  });

  it.each([
    ['no admin request', line('/api/v1/health', 200)],
    ['a refused admin request', line('/api/v1/admin/plans', 401)],
    ['a preflight', line('/api/v1/admin/plans', 204, 'OPTIONS')],
    ['a look-alike path', line('/api/v1/administrator', 200)],
    ['another address', line('/api/v1/admin/plans', 200, 'GET', '198.51.100.1')],
  ])('is still a confirmed threat after %s', (_label, earlier) => {
    const target = detector();
    target.observeRequest(earlier, 0);
    expect(combined(burst(target, 120_000))?.severity).toBe('confirmed-threat');
  });

  it('forgets the admin request after 30 minutes', () => {
    const target = detector();
    target.observeRequest(line('/api/v1/admin/plans', 200), 0);
    expect(combined(burst(target, 31 * 60_000))?.severity).toBe('confirmed-threat');
  });

  it('caps the number of tracked sources', () => {
    const target = detector();
    for (let i = 0; i < 5_200; i += 1) {
      target.observeRequest(line('/x', 200, 'GET', `source-${i}`), i);
    }
    const state = Reflect.get(target, 'stateBySource') as Map<string, unknown>;
    expect(state.size).toBe(5_000);
    expect(state.has('ip:source-5199')).toBe(true);
    expect(state.has('ip:source-0')).toBe(false);
  });
});
