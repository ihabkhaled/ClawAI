import { describe, expect, it } from 'vitest';

import type { DbRedisMongoWatcherConfig } from '../config';
import { RedisWatcherEvaluator } from '../redis-watcher';
import type { RedisPoll } from '../types';

function buildConfig(
  overrides: Partial<DbRedisMongoWatcherConfig['redis']> = {},
): DbRedisMongoWatcherConfig {
  return {
    pollIntervalMs: 15_000,
    redis: {
      riskyCommands: ['CONFIG', 'FLUSHALL', 'KEYS'],
      knownInternalClientAddrPrefixes: ['172.', '127.0.0.1'],
      unauthenticatedAttemptBurstThreshold: 3,
      unauthenticatedAttemptBurstWindowMs: 60_000,
      memorySpikeMultiplier: 3,
      memorySpikeMinBytes: 1_000,
      keyCountSpikeMultiplier: 3,
      keyCountSpikeMinCount: 100,
      ...overrides,
    },
    mongo: {
      adminDbNames: ['admin', 'config', 'local'],
      knownInternalClientAddrPrefixes: ['172.', '127.0.0.1'],
      authFailureBurstThreshold: 5,
      authFailureBurstWindowMs: 60_000,
      bulkOperationDocumentThreshold: 10_000,
    },
  };
}

function basePoll(overrides: Partial<RedisPoll> = {}): RedisPoll {
  return {
    exposure: {
      exposedToOutsideDockerNetwork: false,
      checkedFrom: 'external-probe:203.0.113.4',
      evidence: 'connection refused',
      checkedAt: new Date('2026-12-05T00:00:00Z'),
    },
    clientObservations: [],
    commandObservations: [],
    stats: {
      usedMemoryBytes: 1_000_000,
      keyCount: 1_000,
      timestamp: new Date('2026-12-05T00:00:00Z'),
    },
    ...overrides,
  };
}

describe('RedisWatcherEvaluator — exposure detection', () => {
  it('emits a confirmed-threat finding the instant Redis is reachable from outside the docker network', () => {
    const evaluator = new RedisWatcherEvaluator(buildConfig());
    const poll = basePoll({
      exposure: {
        exposedToOutsideDockerNetwork: true,
        checkedFrom: 'external-probe:203.0.113.4',
        evidence: 'TCP connect succeeded on port 6379 from a public vantage point',
        checkedAt: new Date('2026-12-05T00:00:00Z'),
      },
    });

    const findings = evaluator.evaluate(poll);

    expect(findings).toContainEqual(
      expect.objectContaining({
        domain: 'db-redis',
        severity: 'confirmed-threat',
        kind: 'internet-exposed',
      }),
    );
  });

  it('emits nothing exposure-related when Redis is only reachable internally', () => {
    const evaluator = new RedisWatcherEvaluator(buildConfig());
    const findings = evaluator.evaluate(basePoll());

    expect(findings.find((f) => f.kind === 'internet-exposed')).toBeUndefined();
  });
});

describe('RedisWatcherEvaluator — risky command detection', () => {
  it('flags a risky command from a client outside the known-internal prefixes', () => {
    const evaluator = new RedisWatcherEvaluator(buildConfig());
    const poll = basePoll({
      commandObservations: [
        {
          clientAddr: '203.0.113.9:51515',
          authenticated: true,
          command: 'FLUSHALL',
          argShape: [],
          valuesRedacted: false,
          timestamp: new Date('2026-12-05T00:01:00Z'),
        },
      ],
    });

    const findings = evaluator.evaluate(poll);
    const finding = findings.find((f) => f.kind === 'risky-command-from-unexpected-client');

    expect(finding).toBeDefined();
    expect(finding?.severity).toBe('suspicious');
    expect(finding?.source).toBe('203.0.113.9:51515');
    // Evidence must carry shape only, never raw command payload values.
    expect(finding?.evidence).toMatchObject({ command: 'FLUSHALL', argShape: [] });
  });

  it('does not flag a risky command issued from a known-internal client', () => {
    const evaluator = new RedisWatcherEvaluator(buildConfig());
    const poll = basePoll({
      commandObservations: [
        {
          clientAddr: '172.18.0.5:6379',
          authenticated: true,
          command: 'CONFIG',
          argShape: ['GET'],
          valuesRedacted: false,
          timestamp: new Date('2026-12-05T00:01:00Z'),
        },
      ],
    });

    const findings = evaluator.evaluate(poll);
    expect(findings.find((f) => f.kind === 'risky-command-from-unexpected-client')).toBeUndefined();
  });

  it('ignores non-risky commands from unexpected clients', () => {
    const evaluator = new RedisWatcherEvaluator(buildConfig());
    const poll = basePoll({
      commandObservations: [
        {
          clientAddr: '203.0.113.9:51515',
          authenticated: true,
          command: 'GET',
          argShape: ['user:123'],
          valuesRedacted: false,
          timestamp: new Date('2026-12-05T00:01:00Z'),
        },
      ],
    });

    const findings = evaluator.evaluate(poll);
    expect(findings).toHaveLength(0);
  });
});

describe('RedisWatcherEvaluator — unauthenticated access detection', () => {
  it('fires once a source crosses the unauthenticated-attempt burst threshold', () => {
    const evaluator = new RedisWatcherEvaluator(
      buildConfig({ unauthenticatedAttemptBurstThreshold: 3 }),
    );
    const clientAddr = '198.51.100.7:40000';
    const makePoll = (minuteOffsetSeconds: number) =>
      basePoll({
        clientObservations: [
          {
            clientAddr,
            authenticated: false,
            unauthenticatedAttempt: true,
            timestamp: new Date(2026, 11, 5, 0, 0, minuteOffsetSeconds),
          },
        ],
      });

    expect(
      evaluator.evaluate(makePoll(0)).some((f) => f.kind === 'unauthenticated-access-burst'),
    ).toBe(false);
    expect(
      evaluator.evaluate(makePoll(1)).some((f) => f.kind === 'unauthenticated-access-burst'),
    ).toBe(false);

    const findings = evaluator.evaluate(makePoll(2));
    const finding = findings.find((f) => f.kind === 'unauthenticated-access-burst');
    expect(finding).toBeDefined();
    expect(finding?.severity).toBe('suspicious');
    expect(finding?.source).toBe(clientAddr);
    expect(finding?.evidence).toMatchObject({ outcome: 'refused' });
  });

  it('does not fire for an authenticated client', () => {
    const evaluator = new RedisWatcherEvaluator(
      buildConfig({ unauthenticatedAttemptBurstThreshold: 1 }),
    );
    const poll = basePoll({
      clientObservations: [
        {
          clientAddr: '172.18.0.9:6379',
          authenticated: true,
          unauthenticatedAttempt: false,
          timestamp: new Date('2026-12-05T00:00:00Z'),
        },
      ],
    });

    expect(evaluator.evaluate(poll).some((f) => f.kind === 'unauthenticated-access-burst')).toBe(
      false,
    );
  });
});

describe('RedisWatcherEvaluator — memory/key-count spikes', () => {
  it('flags a memory spike relative to the previous poll', () => {
    const evaluator = new RedisWatcherEvaluator(buildConfig());
    evaluator.evaluate(
      basePoll({ stats: { usedMemoryBytes: 1_000, keyCount: 10, timestamp: new Date() } }),
    );

    const findings = evaluator.evaluate(
      basePoll({ stats: { usedMemoryBytes: 10_000, keyCount: 10, timestamp: new Date() } }),
    );

    expect(findings.some((f) => f.kind === 'memory-spike')).toBe(true);
  });

  it('flags a key-count spike relative to the previous poll', () => {
    const evaluator = new RedisWatcherEvaluator(buildConfig());
    evaluator.evaluate(
      basePoll({ stats: { usedMemoryBytes: 1_000, keyCount: 100, timestamp: new Date() } }),
    );

    const findings = evaluator.evaluate(
      basePoll({ stats: { usedMemoryBytes: 1_000, keyCount: 1_000, timestamp: new Date() } }),
    );

    expect(findings.some((f) => f.kind === 'key-count-spike')).toBe(true);
  });

  it('does not flag growth below the configured minimum/multiplier', () => {
    const evaluator = new RedisWatcherEvaluator(buildConfig());
    evaluator.evaluate(
      basePoll({ stats: { usedMemoryBytes: 1_000_000, keyCount: 1_000, timestamp: new Date() } }),
    );

    const findings = evaluator.evaluate(
      basePoll({ stats: { usedMemoryBytes: 1_010_000, keyCount: 1_010, timestamp: new Date() } }),
    );

    expect(findings.some((f) => f.kind === 'memory-spike' || f.kind === 'key-count-spike')).toBe(
      false,
    );
  });
});
