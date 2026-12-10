import { describe, expect, it } from 'vitest';

import type { DbRedisMongoWatcherConfig } from '../config';
import { MongoWatcherEvaluator } from '../mongo-watcher';
import type { MongoPoll } from '../types';

function buildConfig(
  overrides: Partial<DbRedisMongoWatcherConfig['mongo']> = {},
): DbRedisMongoWatcherConfig {
  return {
    pollIntervalMs: 15_000,
    redis: {
      riskyCommands: ['CONFIG', 'FLUSHALL'],
      knownInternalClientAddrPrefixes: ['172.', '127.0.0.1'],
      unauthenticatedAttemptBurstThreshold: 3,
      unauthenticatedAttemptBurstWindowMs: 60_000,
      memorySpikeMultiplier: 3,
      memorySpikeMinBytes: 1_000,
      keyCountSpikeMultiplier: 3,
      keyCountSpikeMinCount: 100,
    },
    mongo: {
      adminDbNames: ['admin', 'config', 'local'],
      knownInternalClientAddrPrefixes: ['172.', '127.0.0.1'],
      authFailureBurstThreshold: 3,
      authFailureBurstWindowMs: 60_000,
      bulkOperationDocumentThreshold: 1_000,
      ...overrides,
    },
  };
}

function basePoll(overrides: Partial<MongoPoll> = {}): MongoPoll {
  return {
    exposure: {
      exposedToOutsideDockerNetwork: false,
      checkedFrom: 'external-probe:203.0.113.4',
      evidence: 'connection refused',
      checkedAt: new Date('2026-12-05T00:00:00Z'),
    },
    connectionObservations: [],
    operationObservations: [],
    ...overrides,
  };
}

describe('MongoWatcherEvaluator — exposure detection', () => {
  it('emits a confirmed-threat finding the instant Mongo is reachable from outside the docker network', () => {
    const evaluator = new MongoWatcherEvaluator(buildConfig());
    const poll = basePoll({
      exposure: {
        exposedToOutsideDockerNetwork: true,
        checkedFrom: 'external-probe:203.0.113.4',
        evidence: 'TCP connect succeeded on port 27017 from a public vantage point',
        checkedAt: new Date('2026-12-05T00:00:00Z'),
      },
    });

    const findings = evaluator.evaluate(poll);

    expect(findings).toContainEqual(
      expect.objectContaining({
        domain: 'db-mongo',
        severity: 'confirmed-threat',
        kind: 'internet-exposed',
      }),
    );
  });

  it('emits nothing exposure-related when Mongo is only reachable internally', () => {
    const evaluator = new MongoWatcherEvaluator(buildConfig());
    const findings = evaluator.evaluate(basePoll());
    expect(findings.find((f) => f.kind === 'internet-exposed')).toBeUndefined();
  });
});

describe('MongoWatcherEvaluator — unexpected admin-db access', () => {
  it('flags an authenticated but unexpected client reaching the admin db', () => {
    const evaluator = new MongoWatcherEvaluator(buildConfig());
    const poll = basePoll({
      connectionObservations: [
        {
          clientAddr: '203.0.113.9:40000',
          db: 'admin',
          authenticated: true,
          authFailure: false,
          isAdminDb: true,
          user: 'root',
          timestamp: new Date('2026-12-05T00:01:00Z'),
        },
      ],
    });

    const findings = evaluator.evaluate(poll);
    const finding = findings.find((f) => f.kind === 'unexpected-admin-db-access');

    expect(finding).toBeDefined();
    expect(finding?.severity).toBe('suspicious');
    expect(finding?.source).toBe('203.0.113.9:40000');
  });

  it('does not flag admin-db access from a known-internal client', () => {
    const evaluator = new MongoWatcherEvaluator(buildConfig());
    const poll = basePoll({
      connectionObservations: [
        {
          clientAddr: '172.18.0.4:27017',
          db: 'admin',
          authenticated: true,
          authFailure: false,
          isAdminDb: true,
          user: 'service',
          timestamp: new Date('2026-12-05T00:01:00Z'),
        },
      ],
    });

    expect(
      evaluator.evaluate(poll).find((f) => f.kind === 'unexpected-admin-db-access'),
    ).toBeUndefined();
  });

  it('does not flag access to a non-admin db from an unexpected client', () => {
    const evaluator = new MongoWatcherEvaluator(buildConfig());
    const poll = basePoll({
      connectionObservations: [
        {
          clientAddr: '203.0.113.9:40000',
          db: 'clawai',
          authenticated: true,
          authFailure: false,
          isAdminDb: false,
          timestamp: new Date('2026-12-05T00:01:00Z'),
        },
      ],
    });

    expect(
      evaluator.evaluate(poll).find((f) => f.kind === 'unexpected-admin-db-access'),
    ).toBeUndefined();
  });
});

describe('MongoWatcherEvaluator — auth-failure detection', () => {
  it('fires once a source crosses the auth-failure burst threshold', () => {
    const evaluator = new MongoWatcherEvaluator(buildConfig({ authFailureBurstThreshold: 3 }));
    const clientAddr = '198.51.100.7:40000';
    const makePoll = (second: number) =>
      basePoll({
        connectionObservations: [
          {
            clientAddr,
            db: 'clawai',
            authenticated: false,
            authFailure: true,
            isAdminDb: false,
            user: 'root',
            timestamp: new Date(2026, 11, 5, 0, 0, second),
          },
        ],
      });

    expect(evaluator.evaluate(makePoll(0)).some((f) => f.kind === 'auth-failure-burst')).toBe(
      false,
    );
    expect(evaluator.evaluate(makePoll(1)).some((f) => f.kind === 'auth-failure-burst')).toBe(
      false,
    );

    const findings = evaluator.evaluate(makePoll(2));
    const finding = findings.find((f) => f.kind === 'auth-failure-burst');
    expect(finding).toBeDefined();
    expect(finding?.severity).toBe('suspicious');
    expect(finding?.source).toBe(clientAddr);
    expect(finding?.evidence).toMatchObject({ outcome: 'refused' });
  });
});

describe('MongoWatcherEvaluator — unusually large bulk operations', () => {
  it('flags a bulk write at/above the configured document threshold', () => {
    const evaluator = new MongoWatcherEvaluator(
      buildConfig({ bulkOperationDocumentThreshold: 1_000 }),
    );
    const poll = basePoll({
      operationObservations: [
        {
          clientAddr: '172.18.0.4:27017',
          db: 'clawai',
          collection: 'users',
          opType: 'write',
          documentCount: 5_000,
          timestamp: new Date('2026-12-05T00:01:00Z'),
        },
      ],
    });

    const findings = evaluator.evaluate(poll);
    expect(findings.find((f) => f.kind === 'unusually-large-bulk-write')).toBeDefined();
  });

  it('does not flag an operation below the threshold', () => {
    const evaluator = new MongoWatcherEvaluator(
      buildConfig({ bulkOperationDocumentThreshold: 1_000 }),
    );
    const poll = basePoll({
      operationObservations: [
        {
          clientAddr: '172.18.0.4:27017',
          db: 'clawai',
          collection: 'users',
          opType: 'read',
          documentCount: 10,
          timestamp: new Date('2026-12-05T00:01:00Z'),
        },
      ],
    });

    expect(evaluator.evaluate(poll)).toHaveLength(0);
  });
});
