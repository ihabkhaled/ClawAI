import { describe, expect, it } from 'vitest';

import {
  TrafficAnomalyDetector,
  type TrafficAnomalyDetectorOptions,
} from '../traffic-anomaly.detector';
import type { ParsedNginxAccessLine } from '../types';

function makeLine(remoteAddr: string, status: number): ParsedNginxAccessLine {
  return {
    time: null,
    remoteAddr,
    method: 'GET',
    path: '/api/v1/health',
    protocol: 'HTTP/1.1',
    status,
    bytesSent: 128,
    referer: '-',
    userAgent: 'curl/8',
    raw: '',
  };
}

const BASE_OPTIONS: TrafficAnomalyDetectorOptions = {
  trafficWindowMs: 60_000,
  trafficBaselineWindowMs: 600_000,
  trafficSpikeAbsoluteThreshold: 5,
  trafficSpikeMultiplier: 3,
  errorRateMinCount: 5,
  errorRateThresholdRatio: 0.5,
};

describe('TrafficAnomalyDetector — traffic spike', () => {
  it('reports nothing while a source stays under the absolute threshold', () => {
    const detector = new TrafficAnomalyDetector(BASE_OPTIONS);
    const findings = [1, 2, 3, 4].flatMap((i) =>
      detector.observeRequest(makeLine('203.0.113.9', 200), i * 100),
    );
    expect(findings).toEqual([]);
  });

  it('flags a sudden burst of requests from a single IP once it clears the absolute threshold', () => {
    const detector = new TrafficAnomalyDetector(BASE_OPTIONS);
    const findings = [1, 2, 3, 4, 5].flatMap((i) =>
      detector.observeRequest(makeLine('203.0.113.9', 200), i * 100),
    );

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: 'suspicious',
      kind: 'traffic-spike',
      source: 'ip:203.0.113.9',
    });
  });

  it('debounces repeat spike findings within the same traffic window, but allows a fresh one after the window passes', () => {
    const detector = new TrafficAnomalyDetector(BASE_OPTIONS);
    for (let i = 1; i <= 5; i += 1) {
      detector.observeRequest(makeLine('203.0.113.9', 200), i * 100);
    }
    // Still inside the same window: already reported, must not report again.
    const repeat = detector.observeRequest(makeLine('203.0.113.9', 200), 600);
    expect(repeat).toEqual([]);

    // A new window, fresh burst: allowed to report again.
    const laterFindings = [1, 2, 3, 4, 5].flatMap((i) =>
      detector.observeRequest(makeLine('203.0.113.9', 200), 100_000 + i * 100),
    );
    expect(laterFindings.filter((f) => f.kind === 'traffic-spike')).toHaveLength(1);
  });
});

describe('TrafficAnomalyDetector — error rate from one source', () => {
  it('flags a high 4xx/5xx rate from one source even when it never clears the spike threshold', () => {
    const options: TrafficAnomalyDetectorOptions = {
      ...BASE_OPTIONS,
      trafficSpikeAbsoluteThreshold: 1000,
    };
    const detector = new TrafficAnomalyDetector(options);
    const findings = [1, 2, 3, 4, 5].flatMap((i) =>
      detector.observeRequest(makeLine('198.51.100.4', 500), i * 100),
    );

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: 'suspicious',
      kind: 'error-rate-from-one-source',
      source: 'ip:198.51.100.4',
    });
  });

  it('ignores a healthy mix of statuses below the error-rate ratio', () => {
    const detector = new TrafficAnomalyDetector({
      ...BASE_OPTIONS,
      trafficSpikeAbsoluteThreshold: 1000,
    });
    const statuses = [200, 200, 200, 200, 404];
    const findings = statuses.flatMap((status, i) =>
      detector.observeRequest(makeLine('198.51.100.4', status), i * 100),
    );
    expect(findings).toEqual([]);
  });

  it('escalates to confirmed-threat when a spike and a high error rate hit the same source at once', () => {
    const detector = new TrafficAnomalyDetector(BASE_OPTIONS);
    const findings = [1, 2, 3, 4, 5].flatMap((i) =>
      detector.observeRequest(makeLine('198.51.100.4', 500), i * 100),
    );

    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: 'confirmed-threat',
      kind: 'traffic-spike-with-high-error-rate',
      source: 'ip:198.51.100.4',
    });
  });
});

describe('TrafficAnomalyDetector — ASN grouping', () => {
  it('flags a spike spread across several addresses in the same ASN, even though no single address crosses the threshold alone', () => {
    const asnBySourceIp: Record<string, string> = {
      '203.0.113.1': 'AS64500',
      '203.0.113.2': 'AS64500',
    };
    const detector = new TrafficAnomalyDetector({
      ...BASE_OPTIONS,
      resolveAsn: (ip) => asnBySourceIp[ip] ?? null,
    });

    const addresses = [
      '203.0.113.1',
      '203.0.113.2',
      '203.0.113.1',
      '203.0.113.2',
      '203.0.113.1',
      '203.0.113.2',
    ];
    const findings = addresses.flatMap((address, i) =>
      detector.observeRequest(makeLine(address, 200), i * 100),
    );

    const asnFinding = findings.find((finding) => finding.source === 'asn:AS64500');
    expect(asnFinding).toMatchObject({ severity: 'suspicious', kind: 'traffic-spike' });
    // Neither individual address alone reached the absolute threshold of 5.
    expect(findings.some((finding) => finding.source === 'ip:203.0.113.1')).toBe(false);
    expect(findings.some((finding) => finding.source === 'ip:203.0.113.2')).toBe(false);
  });

  it('does no ASN grouping when no resolver is configured', () => {
    const detector = new TrafficAnomalyDetector(BASE_OPTIONS);
    const findings = detector.observeRequest(makeLine('203.0.113.1', 200), 0);
    expect(findings.every((finding) => !finding.source.startsWith('asn:'))).toBe(true);
  });
});
