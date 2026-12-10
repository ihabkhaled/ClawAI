import type { DbRedisMongoWatcherConfig } from './config';
import { BurstTracker } from './burst-tracker';
import type { DbWatcherFinding, MongoPoll } from './types';

/**
 * Stateful evaluator for one Mongo instance/replica set. Holds auth-failure
 * burst windows across polls; otherwise pure given a `MongoPoll`.
 */
export class MongoWatcherEvaluator {
  private readonly authFailureBurst: BurstTracker;
  private readonly knownUsersByTarget = new Map<string, Set<string>>();

  constructor(private readonly config: DbRedisMongoWatcherConfig) {
    this.authFailureBurst = new BurstTracker(
      config.mongo.authFailureBurstThreshold,
      config.mongo.authFailureBurstWindowMs,
    );
  }

  evaluate(poll: MongoPoll): DbWatcherFinding[] {
    const findings: DbWatcherFinding[] = [];

    // Same reasoning as Redis: a Mongo instance reachable from outside the
    // docker-internal network is the exact failure mode of the 2026-11-27
    // incident and is a confirmed threat on its own.
    if (poll.exposure.exposedToOutsideDockerNetwork) {
      findings.push({
        domain: 'db-mongo',
        severity: 'confirmed-threat',
        kind: 'internet-exposed',
        source: poll.exposure.checkedFrom,
        summary: 'Mongo is reachable from outside the docker-internal network.',
        evidence: { checkedFrom: poll.exposure.checkedFrom, detail: poll.exposure.evidence },
        detectedAt: poll.exposure.checkedAt,
      });
    }

    findings.push(...this.evaluatePosture(poll));
    findings.push(...this.evaluateConnections(poll));
    findings.push(...this.evaluateOperations(poll));

    return findings;
  }

  private evaluatePosture(poll: MongoPoll): DbWatcherFinding[] {
    const findings: DbWatcherFinding[] = [];
    const at = poll.exposure.checkedAt;
    for (const posture of poll.posture ?? []) {
      if (posture.authorizationEnabled === false) {
        findings.push({
          domain: 'db-mongo',
          severity: 'confirmed-threat',
          kind: 'auth-disabled',
          source: posture.target,
          summary: `Mongo ${posture.target} runs without access control: any client can read and write.`,
          evidence: { target: posture.target },
          detectedAt: at,
        });
      }
      if (posture.users === null) continue;
      const known = this.knownUsersByTarget.get(posture.target);
      const names = new Set(posture.users.map((user) => `${user.db}.${user.name}`));
      if (known !== undefined) {
        for (const user of posture.users) {
          if (known.has(`${user.db}.${user.name}`)) continue;
          const privileged = user.roles.some((role) =>
            ['root', 'dbOwner', 'userAdminAnyDatabase', 'readWriteAnyDatabase'].includes(role),
          );
          findings.push({
            domain: 'db-mongo',
            severity: privileged ? 'confirmed-threat' : 'suspicious',
            kind: 'new-user',
            source: posture.target,
            summary: `A new Mongo user "${user.name}" appeared on ${posture.target}${privileged ? ' with a powerful role' : ''}.`,
            evidence: { target: posture.target, user: user.name, db: user.db, roles: user.roles },
            detectedAt: at,
          });
        }
      }
      this.knownUsersByTarget.set(posture.target, names);
    }
    return findings;
  }

  private isKnownInternalClient(clientAddr: string): boolean {
    return this.config.mongo.knownInternalClientAddrPrefixes.some((prefix) =>
      clientAddr.startsWith(prefix),
    );
  }

  private evaluateConnections(poll: MongoPoll): DbWatcherFinding[] {
    const findings: DbWatcherFinding[] = [];

    for (const obs of poll.connectionObservations) {
      if (obs.authFailure) {
        const { count, crossedThreshold } = this.authFailureBurst.record(
          obs.clientAddr,
          obs.timestamp,
        );
        if (crossedThreshold) {
          findings.push({
            domain: 'db-mongo',
            severity: 'suspicious',
            kind: 'auth-failure-burst',
            source: obs.clientAddr,
            summary: `${count} Mongo auth failures from ${obs.clientAddr} within ${this.config.mongo.authFailureBurstWindowMs}ms.`,
            evidence: { clientAddr: obs.clientAddr, db: obs.db, count, outcome: 'refused' },
            detectedAt: obs.timestamp,
          });
        }
        continue;
      }

      const targetsAdminDb = obs.isAdminDb || this.config.mongo.adminDbNames.includes(obs.db);
      const fromUnexpectedClient = !this.isKnownInternalClient(obs.clientAddr);
      if (obs.authenticated && targetsAdminDb && fromUnexpectedClient) {
        findings.push({
          domain: 'db-mongo',
          severity: 'suspicious',
          kind: 'unexpected-admin-db-access',
          source: obs.clientAddr,
          summary: `Unexpected client ${obs.clientAddr} accessed Mongo admin database "${obs.db}".`,
          evidence: { clientAddr: obs.clientAddr, db: obs.db, user: obs.user },
          detectedAt: obs.timestamp,
        });
      }
    }

    return findings;
  }

  private evaluateOperations(poll: MongoPoll): DbWatcherFinding[] {
    const findings: DbWatcherFinding[] = [];
    const threshold = this.config.mongo.bulkOperationDocumentThreshold;

    for (const op of poll.operationObservations) {
      if (op.documentCount < threshold) continue;
      findings.push({
        domain: 'db-mongo',
        severity: 'suspicious',
        kind: op.opType === 'write' ? 'unusually-large-bulk-write' : 'unusually-large-bulk-read',
        source: op.clientAddr,
        summary: `Unusually large bulk ${op.opType} of ${op.documentCount} documents on ${op.db}.${op.collection} by ${op.clientAddr}.`,
        evidence: {
          clientAddr: op.clientAddr,
          namespace: `${op.db}.${op.collection}`,
          opType: op.opType,
          documentCount: op.documentCount,
        },
        detectedAt: op.timestamp,
      });
    }

    return findings;
  }
}
