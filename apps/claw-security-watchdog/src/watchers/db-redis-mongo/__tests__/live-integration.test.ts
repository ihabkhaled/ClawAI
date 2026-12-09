import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { emitWatchdogEvent, type WatchdogEvent } from '../../../shared/event-bus';
import {
  getWatcherSnapshot,
  resetWatcherHeartbeatRegistry,
} from '../../../self-protection/watcher-reporter';
import { loadDbRedisMongoWatcherConfig } from '../config';
import { start, stop } from '../index';
import { MongoLiveDataSource } from '../mongo-live-data-source';
import { RedisLiveDataSource } from '../redis-live-data-source';
import { RedisConnection, parseRedisUrl } from '../resp-client';
import { MongoWatcherEvaluator } from '../mongo-watcher';
import { RedisWatcherEvaluator } from '../redis-watcher';
import { MongoClient } from 'mongodb';

vi.mock('../../../shared/event-bus', () => ({ emitWatchdogEvent: vi.fn() }));

/**
 * Real-database lane, DEV ONLY. Runs when WATCHDOG_IT_REDIS_URL / WATCHDOG_IT_MONGO_URL (the
 * monitoring identities) are set; the crafted-condition cases also need the matching *_ADMIN_URL.
 */
const redisUrl = process.env['WATCHDOG_IT_REDIS_URL'];
const redisAdminUrl = process.env['WATCHDOG_IT_REDIS_ADMIN_URL'];
const mongoUrl = process.env['WATCHDOG_IT_MONGO_URL'];
const mongoAdminUrl = process.env['WATCHDOG_IT_MONGO_ADMIN_URL'];
const config = loadDbRedisMongoWatcherConfig();

async function redisAdmin(args: string[]): Promise<void> {
  const connection = new RedisConnection(parseRedisUrl(redisAdminUrl ?? ''));
  await connection.connect();
  try {
    await connection.command(args);
  } finally {
    connection.close();
  }
}

(redisUrl === undefined ? describe.skip : describe)(
  'redis watcher against a real instance (dev)',
  () => {
    const source = new RedisLiveDataSource(redisUrl ?? 'redis://x@localhost');
    beforeEach(() => resetWatcherHeartbeatRegistry());
    afterAll(async () => {
      source.close();
      if (redisAdminUrl !== undefined)
        await redisAdmin(['ACL', 'DELUSER', 'wd_it_open']).catch(() => 0);
    });

    it('is limited to monitoring commands: no key access, no CONFIG', async () => {
      const connection = new RedisConnection(parseRedisUrl(redisUrl ?? ''));
      await connection.connect();
      try {
        expect(await connection.command(['PING'])).toBe('PONG');
        await expect(connection.command(['GET', 'anything'])).rejects.toThrow(/NOPERM/);
        await expect(connection.command(['KEYS', '*'])).rejects.toThrow(/NOPERM/);
        await expect(connection.command(['CONFIG', 'GET', 'requirepass'])).rejects.toThrow(
          /NOPERM/,
        );
        await expect(connection.command(['FLUSHALL'])).rejects.toThrow(/NOPERM/);
      } finally {
        connection.close();
      }
    });

    it('leaves idle and heartbeats through start()', async () => {
      const emitted: WatchdogEvent[] = [];
      start({
        redisDataSource: source,
        config: { ...config, pollIntervalMs: 60_000 },
        emit: (event) => emitted.push(event),
      });
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      stop();
      const row = getWatcherSnapshot().find((entry) => entry.name === 'db-redis-mongo');
      expect(row?.state).toBe('active');
      expect(row?.reason).toBeNull();
    });

    const crafted = redisAdminUrl === undefined ? it.skip : it;
    crafted(
      'detects a crafted no-password ACL user and failed logins, then undoes them',
      async () => {
        const evaluator = new RedisWatcherEvaluator({
          ...config,
          redis: { ...config.redis, unauthenticatedAttemptBurstThreshold: 3 },
        });
        expect(evaluator.evaluate(await source.poll())).toEqual([]);
        await redisAdmin(['ACL', 'SETUSER', 'wd_it_open', 'on', 'nopass', '~*', '+@all']);
        const bad = parseRedisUrl(redisUrl ?? '');
        for (let attempt = 0; attempt < 4; attempt += 1) {
          const connection = new RedisConnection({ ...bad, password: 'wrong-password-0000' });
          await connection.connect().catch(() => 0);
          connection.close();
        }
        const kinds = evaluator.evaluate(await source.poll()).map((finding) => finding.kind);
        expect(kinds).toContain('no-authentication');
        expect(kinds).toContain('new-acl-user');
        expect(kinds).toContain('unauthenticated-access-burst');
        await redisAdmin(['ACL', 'DELUSER', 'wd_it_open']);
        expect(evaluator.evaluate(await source.poll())).toEqual([]);
      },
    );
  },
);

(mongoUrl === undefined ? describe.skip : describe)(
  'mongo watcher against a real instance (dev)',
  () => {
    const source = new MongoLiveDataSource([mongoUrl ?? 'mongodb://x@localhost']);
    afterAll(async () => {
      await source.close();
      if (mongoAdminUrl !== undefined) {
        const client = new MongoClient(mongoAdminUrl);
        await client.connect();
        await client
          .db('admin')
          .command({ dropUser: 'wd_it_intruder' })
          .catch(() => 0);
        await client.close();
      }
    });

    it('is limited to monitoring: no collection reads, no writes', async () => {
      const client = new MongoClient(mongoUrl ?? '');
      await client.connect();
      try {
        await expect(client.db('claw_audit').collection('anything').findOne({})).rejects.toThrow();
        await expect(
          client.db('claw_audit').collection('wd_it').insertOne({ a: 1 }),
        ).rejects.toThrow();
        await expect(
          client.db('admin').command({ createUser: 'x', pwd: 'y', roles: [] }),
        ).rejects.toThrow();
      } finally {
        await client.close();
      }
    });

    it('reads posture (auth enabled, users) and reports healthy', async () => {
      const poll = await source.poll();
      const posture = poll.posture?.[0];
      expect(posture?.authorizationEnabled).toBe(true);
      expect(posture?.users?.some((user) => user.name === 'watchdog_monitor')).toBe(true);
      expect(source.unreadableTargets()).toEqual([]);
      expect(new MongoWatcherEvaluator(config).evaluate(poll)).toEqual([]);
    });

    const crafted = mongoAdminUrl === undefined ? it.skip : it;
    crafted('detects a crafted root user, then undoes it', async () => {
      const evaluator = new MongoWatcherEvaluator(config);
      evaluator.evaluate(await source.poll());
      const client = new MongoClient(mongoAdminUrl ?? '');
      await client.connect();
      await client.db('admin').command({
        createUser: 'wd_it_intruder',
        pwd: 'wd-it-not-a-secret-0000',
        roles: [{ role: 'root', db: 'admin' }],
      });
      try {
        const findings = evaluator.evaluate(await source.poll());
        expect(findings.map((finding) => [finding.kind, finding.severity])).toContainEqual([
          'new-user',
          'confirmed-threat',
        ]);
      } finally {
        await client.db('admin').command({ dropUser: 'wd_it_intruder' });
        await client.close();
      }
      expect(evaluator.evaluate(await source.poll())).toEqual([]);
    });
  },
);

export const unusedEmit = emitWatchdogEvent;
