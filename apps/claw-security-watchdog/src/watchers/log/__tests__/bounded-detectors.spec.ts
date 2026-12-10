import { afterEach, describe, expect, it, vi } from 'vitest';

import { TrafficAnomalyDetector } from '../../nginx/traffic-anomaly.detector';
import { loadLogWatcherConfig } from '../config';
import { AuthFailureBurstDetector } from '../detectors/auth-failure-burst.detector';
import { sensitiveSuccess } from '../detectors/behaviour/success-after-attack.detector';
import { CredentialAttackDetector } from '../detectors/credential-attack.detector';
import { ErrorRateSpikeDetector } from '../detectors/error-rate-spike.detector';
import { LoginFloodDetector } from '../detectors/login-flood.detector';
import { SourceSuccessMemory } from '../detectors/source-success.memory';
import { parseNginxAccessLine } from '../parsers/nginx-access-log.parser';
import type { ParsedNginxAccessLine } from '../types';

function line(method: string, path: string, status: number): ParsedNginxAccessLine {
  const parsed = parseNginxAccessLine(
    `192.0.2.5 - - [10/Dec/2026:02:00:00 +0000] "${method} ${path} HTTP/1.1" ${status} 146 "-" "curl/8" crawler= verdict=none`,
  );
  if (parsed === null) throw new Error('unparseable test line');
  return parsed;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('a flood stays one finding', () => {
  it('error rate: 64,000 lines in a few minutes raise one event, with no count in the summary', () => {
    const detector = new ErrorRateSpikeDetector(loadLogWatcherConfig());
    const findings = [];
    for (let i = 0; i < 64_000; i += 1) {
      const finding = detector.observeError('app.log', i * 5);
      if (finding) findings.push(finding);
    }
    expect(findings).toHaveLength(1);
    expect(findings[0]?.summary).toBe(
      'Error rate spike on "app.log": errors are far above the usual rate',
    );
  }, 20_000);

  it('auth failures: one event per window, with a short sample of times', () => {
    const detector = new AuthFailureBurstDetector(loadLogWatcherConfig());
    const findings = [];
    for (let i = 0; i < 2_000; i += 1) {
      const finding = detector.observeAuthFailure('192.0.2.5', i * 60);
      if (finding) findings.push(finding);
    }
    // 120 s of failures with a 60 s window.
    expect(findings).toHaveLength(2);
    expect(JSON.stringify(findings).length).toBeLessThan(1_500);
  });

  it('traffic: a very busy address is counted in full and stays fast', () => {
    const detector = new TrafficAnomalyDetector({
      trafficWindowMs: 60_000,
      trafficBaselineWindowMs: 600_000,
      trafficSpikeAbsoluteThreshold: 600,
      trafficSpikeMultiplier: 3,
      errorRateMinCount: 20,
      errorRateThresholdRatio: 0.5,
    });
    const request = { ...line('GET', '/x', 404), time: null };
    const started = Date.now();
    let findings = 0;
    for (let i = 0; i < 100_000; i += 1) {
      findings += detector.observeRequest(request, i * 3).length;
    }
    expect(findings).toBeGreaterThan(0);
    expect(findings).toBeLessThan(20);
    expect(Date.now() - started).toBeLessThan(10_000);
  }, 20_000);
});

describe('an admin success however it is spelled', () => {
  const config = loadLogWatcherConfig();

  it.each([
    '//api/v1/admin/users',
    '/api/v1/%61dmin/users',
    '/api/v1/./admin/users',
    '/API/V1/Admin/users',
    '/api/v1/users/me/../../admin/users',
  ])('counts %s after an attack', (path) => {
    expect(sensitiveSuccess(line('GET', path, 200), config)).toBe('admin');
  });

  it('still leaves a plain exempt path alone', () => {
    expect(sensitiveSuccess(line('GET', '/api/v1/users/me', 200), config)).toBeNull();
  });
});

describe('WATCHDOG_LOGIN_PATHS', () => {
  it('defaults to the product sign-in path, also when set to nothing', () => {
    expect(loadLogWatcherConfig().loginPaths).toEqual(['/api/v1/auth/login']);
    vi.stubEnv('WATCHDOG_LOGIN_PATHS', ' , ');
    expect(loadLogWatcherConfig().loginPaths).toEqual(['/api/v1/auth/login']);
  });

  it('moves every sign-in check to the configured paths', () => {
    vi.stubEnv('WATCHDOG_LOGIN_PATHS', '/session/new,/api/login/');
    const config = loadLogWatcherConfig();
    const flood = new LoginFloodDetector(config.loginPaths);
    const credential = new CredentialAttackDetector(config.loginPaths);
    const memory = new SourceSuccessMemory(config);

    const floods = [];
    for (let i = 0; i < 50; i += 1) {
      const failed = line('POST', '/session/new', 401);
      floods.push(flood.observe(failed, i));
      credential.observe(failed, i, false);
    }
    const success = line('POST', '/api/login', 200);
    memory.observe(success, 100);

    expect(floods.filter(Boolean)).toHaveLength(1);
    expect(credential.observe(success, 100, false)?.kind).toBe('credential-attack-succeeded');
    expect(memory.of('192.0.2.5').signedInAt).not.toBeNull();
    expect(sensitiveSuccess(success, config)).toBe('login');
    expect(sensitiveSuccess(line('POST', '/api/v1/auth/login', 200), config)).toBeNull();
  });
});
