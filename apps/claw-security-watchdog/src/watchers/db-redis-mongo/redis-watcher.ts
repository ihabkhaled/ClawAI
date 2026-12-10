import type { DbRedisMongoWatcherConfig } from './config';
import { BurstTracker } from './burst-tracker';
import type { DbWatcherFinding, RedisAclUser, RedisPoll, RedisStatsSnapshot } from './types';

/**
 * Stateful evaluator for one Redis instance. Holds just enough state across
 * polls (previous stats snapshot, unauthenticated-attempt burst windows) to
 * detect spikes and bursts. Pure with respect to its inputs otherwise —
 * `evaluate()` takes a `RedisPoll` and returns findings, no I/O.
 */
export class RedisWatcherEvaluator {
  private previousStats: RedisStatsSnapshot | null = null;
  private knownAclUsers: Map<string, RedisAclUser> | null = null;
  private readonly unauthBurst: BurstTracker;

  constructor(private readonly config: DbRedisMongoWatcherConfig) {
    this.unauthBurst = new BurstTracker(
      config.redis.unauthenticatedAttemptBurstThreshold,
      config.redis.unauthenticatedAttemptBurstWindowMs,
    );
  }

  evaluate(poll: RedisPoll): DbWatcherFinding[] {
    const findings: DbWatcherFinding[] = [];

    // Exposure: a Redis instance reachable from outside the docker-internal
    // network is a confirmed threat the instant it's observed — this is
    // exactly the 2026-11-27 incident shape, no corroboration needed.
    if (poll.exposure.exposedToOutsideDockerNetwork) {
      findings.push({
        domain: 'db-redis',
        severity: 'confirmed-threat',
        kind: 'internet-exposed',
        source: poll.exposure.checkedFrom,
        summary: 'Redis is reachable from outside the docker-internal network.',
        evidence: { checkedFrom: poll.exposure.checkedFrom, detail: poll.exposure.evidence },
        detectedAt: poll.exposure.checkedAt,
      });
    }

    findings.push(...this.evaluateAcl(poll));
    findings.push(...this.evaluateUnauthenticatedAttempts(poll));
    findings.push(...this.evaluateRiskyCommands(poll));
    findings.push(...this.evaluateStatsSpike(poll.stats));

    this.previousStats = poll.stats;
    return findings;
  }

  /** Reads the ACL posture: no-password users now, new or newly powerful users since the first pass. */
  private evaluateAcl(poll: RedisPoll): DbWatcherFinding[] {
    const users = poll.posture?.aclUsers;
    if (users === undefined) return [];
    const findings: DbWatcherFinding[] = [];
    const at = poll.stats.timestamp;
    for (const user of users) {
      if (user.enabled && user.noPassword && user.unrestricted) {
        findings.push({
          domain: 'db-redis',
          severity: 'confirmed-threat',
          kind: 'no-authentication',
          source: `redis-acl:${user.name}`,
          summary: `Redis user "${user.name}" is enabled with no password and full access.`,
          evidence: { user: user.name },
          detectedAt: at,
        });
      }
      const before = this.knownAclUsers?.get(user.name);
      if (this.knownAclUsers === null) continue;
      if (before === undefined) {
        findings.push({
          domain: 'db-redis',
          severity: user.unrestricted ? 'confirmed-threat' : 'suspicious',
          kind: 'new-acl-user',
          source: `redis-acl:${user.name}`,
          summary: `A new Redis ACL user "${user.name}" appeared${user.unrestricted ? ' with full access' : ''}.`,
          evidence: { user: user.name, unrestricted: user.unrestricted },
          detectedAt: at,
        });
      } else if (user.unrestricted && !before.unrestricted) {
        findings.push({
          domain: 'db-redis',
          severity: 'confirmed-threat',
          kind: 'acl-user-escalated',
          source: `redis-acl:${user.name}`,
          summary: `Redis ACL user "${user.name}" was given full access.`,
          evidence: { user: user.name },
          detectedAt: at,
        });
      }
    }
    this.knownAclUsers = new Map(users.map((user) => [user.name, user]));
    return findings;
  }

  private evaluateUnauthenticatedAttempts(poll: RedisPoll): DbWatcherFinding[] {
    const findings: DbWatcherFinding[] = [];
    for (const obs of poll.clientObservations) {
      if (!obs.unauthenticatedAttempt) continue;
      const { count, crossedThreshold } = this.unauthBurst.record(obs.clientAddr, obs.timestamp);
      if (crossedThreshold) {
        findings.push({
          domain: 'db-redis',
          severity: 'suspicious',
          kind: 'unauthenticated-access-burst',
          source: obs.clientAddr,
          summary: `${count} unauthenticated Redis access attempts from ${obs.clientAddr} within ${this.config.redis.unauthenticatedAttemptBurstWindowMs}ms.`,
          evidence: { clientAddr: obs.clientAddr, count, outcome: 'refused' },
          detectedAt: obs.timestamp,
        });
      }
    }
    return findings;
  }

  private isKnownInternalClient(clientAddr: string): boolean {
    return this.config.redis.knownInternalClientAddrPrefixes.some((prefix) =>
      clientAddr.startsWith(prefix),
    );
  }

  private evaluateRiskyCommands(poll: RedisPoll): DbWatcherFinding[] {
    const findings: DbWatcherFinding[] = [];
    const riskySet = new Set(this.config.redis.riskyCommands.map((c) => c.toUpperCase()));

    for (const obs of poll.commandObservations) {
      if (!riskySet.has(obs.command)) continue;
      const fromUnexpectedClient = !this.isKnownInternalClient(obs.clientAddr);
      if (!fromUnexpectedClient) continue;

      findings.push({
        domain: 'db-redis',
        severity: 'suspicious',
        kind: 'risky-command-from-unexpected-client',
        source: obs.clientAddr,
        summary: `Risky Redis command ${obs.command} issued by unexpected client ${obs.clientAddr}.`,
        evidence: {
          clientAddr: obs.clientAddr,
          authenticated: obs.authenticated,
          command: obs.command,
          argShape: obs.argShape,
          valuesRedacted: obs.valuesRedacted,
        },
        detectedAt: obs.timestamp,
      });
    }
    return findings;
  }

  private evaluateStatsSpike(stats: RedisStatsSnapshot): DbWatcherFinding[] {
    const findings: DbWatcherFinding[] = [];
    const previous = this.previousStats;
    if (!previous) return findings;

    const {
      memorySpikeMultiplier,
      memorySpikeMinBytes,
      keyCountSpikeMultiplier,
      keyCountSpikeMinCount,
    } = this.config.redis;

    const memoryGrew = stats.usedMemoryBytes - previous.usedMemoryBytes;
    if (
      memoryGrew >= memorySpikeMinBytes &&
      previous.usedMemoryBytes > 0 &&
      stats.usedMemoryBytes >= previous.usedMemoryBytes * memorySpikeMultiplier
    ) {
      findings.push({
        domain: 'db-redis',
        severity: 'suspicious',
        kind: 'memory-spike',
        source: 'redis',
        summary: `Redis used_memory jumped from ${previous.usedMemoryBytes} to ${stats.usedMemoryBytes} bytes.`,
        evidence: { previousBytes: previous.usedMemoryBytes, currentBytes: stats.usedMemoryBytes },
        detectedAt: stats.timestamp,
      });
    }

    const keysGrew = stats.keyCount - previous.keyCount;
    if (
      keysGrew >= keyCountSpikeMinCount &&
      previous.keyCount > 0 &&
      stats.keyCount >= previous.keyCount * keyCountSpikeMultiplier
    ) {
      findings.push({
        domain: 'db-redis',
        severity: 'suspicious',
        kind: 'key-count-spike',
        source: 'redis',
        summary: `Redis key count jumped from ${previous.keyCount} to ${stats.keyCount}.`,
        evidence: { previousKeyCount: previous.keyCount, currentKeyCount: stats.keyCount },
        detectedAt: stats.timestamp,
      });
    }

    return findings;
  }
}
