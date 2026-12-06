import { describe, expect, it } from 'vitest';

import { loadDbTargetsConfig, loadDbRedisMongoWatcherConfig } from '../config';
import { MongoWatcherEvaluator } from '../mongo-watcher';
import { countKeys, parseAclList, parseInfo } from '../redis-live-data-source';
import { RedisWatcherEvaluator } from '../redis-watcher';
import { parseResp } from '../resp-client';
import type { MongoPoll, RedisAclUser, RedisPoll } from '../types';

const AT = new Date('2026-12-06T00:00:00Z');

function redisPoll(aclUsers: RedisAclUser[]): RedisPoll {
  return {
    exposure: {
      exposedToOutsideDockerNetwork: false,
      checkedFrom: 'acl-inspection',
      evidence: '',
      checkedAt: AT,
    },
    clientObservations: [],
    commandObservations: [],
    stats: { usedMemoryBytes: 1, keyCount: 1, timestamp: AT },
    posture: { aclUsers },
  };
}

function mongoPoll(authorizationEnabled: boolean | null, users: string[] | null): MongoPoll {
  return {
    exposure: {
      exposedToOutsideDockerNetwork: false,
      checkedFrom: 'config-inspection',
      evidence: '',
      checkedAt: AT,
    },
    connectionObservations: [],
    operationObservations: [],
    posture: [
      {
        target: 'mongodb',
        authorizationEnabled,
        users:
          users === null
            ? null
            : users.map((name) => ({
                name,
                db: 'admin',
                roles: name === 'intruder' ? ['root'] : ['read'],
              })),
      },
    ],
  };
}

describe('redis parsing', () => {
  it('decodes RESP replies and reports an incomplete one as null', () => {
    expect(parseResp(Buffer.from('*2\r\n$3\r\nfoo\r\n:7\r\n'))?.value).toEqual(['foo', 7]);
    expect(parseResp(Buffer.from('$5\r\nab'))).toBeNull();
    expect(() => parseResp(Buffer.from('-NOPERM no\r\n'))).toThrow('NOPERM');
  });

  it('reads memory, key counts and ACL users without keeping any password hash', () => {
    const info = parseInfo(
      '# Memory\r\nused_memory:2048\r\n# Keyspace\r\ndb0:keys=5,expires=0\r\ndb1:keys=2,expires=0\r\n',
    );
    expect(info.get('used_memory')).toBe('2048');
    expect(countKeys(info)).toBe(7);
    const users = parseAclList([
      'user default on #5e884898da28047151d0e56f8dc6292773603d0d6aabbdd62a11ef721d1542d8 ~* &* +@all',
      'user probe on nopass resetkeys -@all +ping',
    ]);
    expect(users).toEqual([
      { name: 'default', enabled: true, noPassword: false, unrestricted: true },
      { name: 'probe', enabled: true, noPassword: true, unrestricted: false },
    ]);
    expect(JSON.stringify(users)).not.toContain('5e8848');
  });
});

describe('redis ACL evaluation', () => {
  const config = loadDbRedisMongoWatcherConfig();

  it('reports an enabled no-password full-access user and a user that appears later', () => {
    const evaluator = new RedisWatcherEvaluator(config);
    const normal: RedisAclUser = {
      name: 'default',
      enabled: true,
      noPassword: false,
      unrestricted: true,
    };
    expect(evaluator.evaluate(redisPoll([normal]))).toEqual([]);
    const open: RedisAclUser = {
      name: 'open',
      enabled: true,
      noPassword: true,
      unrestricted: true,
    };
    const kinds = evaluator.evaluate(redisPoll([normal, open])).map((finding) => finding.kind);
    expect(kinds).toContain('no-authentication');
    expect(kinds).toContain('new-acl-user');
  });
});

describe('mongo posture evaluation', () => {
  const config = loadDbRedisMongoWatcherConfig();

  it('reports disabled access control and a powerful new user', () => {
    const evaluator = new MongoWatcherEvaluator(config);
    expect(evaluator.evaluate(mongoPoll(true, ['app']))).toEqual([]);
    const findings = evaluator.evaluate(mongoPoll(true, ['app', 'intruder']));
    expect(findings.map((finding) => [finding.kind, finding.severity])).toEqual([
      ['new-user', 'confirmed-threat'],
    ]);
    expect(evaluator.evaluate(mongoPoll(false, null)).map((finding) => finding.kind)).toEqual([
      'auth-disabled',
    ]);
  });
});

describe('targets config', () => {
  it('is unconfigured by default and splits the mongo list', () => {
    expect(loadDbTargetsConfig({})).toEqual({ redisUrl: null, mongoUrls: [] });
    const config = loadDbTargetsConfig({
      WATCHDOG_REDIS_URL: 'redis://u:p@redis:6379',
      WATCHDOG_MONGO_TARGETS_URL: 'mongodb://a:b@m1/admin, mongodb://a:b@m2/admin',
    });
    expect(config.redisUrl).toBe('redis://u:p@redis:6379');
    expect(config.mongoUrls).toHaveLength(2);
  });
});
