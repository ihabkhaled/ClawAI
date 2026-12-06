import { MongoClient, type Document } from 'mongodb';

import type {
  MongoConnectionObservation,
  MongoDataSource,
  MongoOperationObservation,
  MongoPoll,
  MongoPosture,
  MongoUserInfo,
} from './types';

const APP_NAME = 'claw-security-watchdog';
const ADMIN_DATABASES: ReadonlySet<string> = new Set(['admin', 'config', 'local']);

function ignoreError(): void {
  // Closing a connection that already failed is best effort.
}

function labelOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return 'mongo';
  }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function addressOf(client: string): string {
  const separator = client.lastIndexOf(':');
  return separator > 0 ? client.slice(0, separator) : client;
}

interface TargetState {
  label: string;
  url: string;
  client: MongoClient | null;
  seenConnections: Set<string>;
  error: string | null;
}

/**
 * Reads Mongo through a user holding `clusterMonitor` plus a custom role that can only view users
 * (see `infra/watchdog-db-provision`). That is enough for `$currentOp`, `getCmdLineOpts` and
 * `usersInfo`; it has no read or write on any collection, and `usersInfo` is asked without
 * credentials. This is the one file that touches the `mongodb` driver for monitoring.
 */
export class MongoLiveDataSource implements MongoDataSource {
  private readonly targets: TargetState[];

  constructor(
    urls: readonly string[],
    private readonly now: () => Date = () => new Date(),
  ) {
    this.targets = urls.map((url) => ({
      label: labelOf(url),
      url,
      client: null,
      seenConnections: new Set(),
      error: null,
    }));
  }

  unreadableTargets(): readonly string[] {
    return this.targets
      .filter((target) => target.error !== null)
      .map((target) => `${target.label}: ${target.error ?? ''}`);
  }

  async close(): Promise<void> {
    await Promise.all(this.targets.map((target) => this.disconnect(target)));
  }

  async poll(): Promise<MongoPoll> {
    const at = this.now();
    const connections: MongoConnectionObservation[] = [];
    const operations: MongoOperationObservation[] = [];
    const posture: MongoPosture[] = [];
    let failures = 0;
    await Promise.all(
      this.targets.map(async (target) => {
        try {
          const result = await this.readTarget(target, at);
          connections.push(...result.connections);
          operations.push(...result.operations);
          posture.push(result.posture);
          target.error = null;
        } catch (error) {
          failures += 1;
          target.error = error instanceof Error ? error.message : String(error);
          await this.disconnect(target);
        }
      }),
    );
    if (failures > 0 && failures === this.targets.length) {
      throw new Error(this.unreadableTargets().join('; '));
    }
    return {
      exposure: {
        exposedToOutsideDockerNetwork: false,
        checkedFrom: 'config-inspection',
        evidence:
          'reachability from outside cannot be probed from the docker network; access control was inspected instead',
        checkedAt: at,
      },
      connectionObservations: connections,
      operationObservations: operations,
      posture,
    };
  }

  private async disconnect(target: TargetState): Promise<void> {
    const client = target.client;
    target.client = null;
    await client?.close().catch(ignoreError);
  }

  private async readTarget(
    target: TargetState,
    at: Date,
  ): Promise<{
    connections: MongoConnectionObservation[];
    operations: MongoOperationObservation[];
    posture: MongoPosture;
  }> {
    if (target.client === null) {
      const client = new MongoClient(target.url, {
        appName: APP_NAME,
        serverSelectionTimeoutMS: 5_000,
        maxPoolSize: 1,
      });
      await client.connect();
      target.client = client;
    }
    const admin = target.client.db('admin');

    const ops = await admin
      .aggregate([{ $currentOp: { allUsers: true, idleConnections: true } }])
      .toArray();
    const connections: MongoConnectionObservation[] = [];
    const operations: MongoOperationObservation[] = [];
    const current = new Set<string>();
    for (const op of ops) {
      if (op['appName'] === APP_NAME) continue;
      const client = text(op['client']);
      if (client === '') continue;
      const namespace = text(op['ns']);
      const db = namespace.split('.')[0] ?? '';
      const users = Array.isArray(op['effectiveUsers']) ? (op['effectiveUsers'] as Document[]) : [];
      const user = text(users[0]?.['user']);
      const key = `${client}|${db}|${user}`;
      current.add(key);
      if (!target.seenConnections.has(key)) {
        connections.push({
          clientAddr: addressOf(client),
          db,
          authenticated: users.length > 0,
          authFailure: false,
          isAdminDb: ADMIN_DATABASES.has(db),
          user: user === '' ? undefined : user,
          timestamp: at,
        });
      }
      const examined = Number(op['docsExamined'] ?? op['nreturned'] ?? 0);
      if (Number.isFinite(examined) && examined > 0 && namespace.includes('.')) {
        operations.push({
          clientAddr: addressOf(client),
          db,
          collection: namespace.slice(db.length + 1),
          opType: text(op['op']) === 'query' || text(op['op']) === 'getmore' ? 'read' : 'write',
          documentCount: examined,
          timestamp: at,
        });
      }
    }
    target.seenConnections = current;

    return { connections, operations, posture: await this.readPosture(target, admin) };
  }

  private async readPosture(
    target: TargetState,
    admin: ReturnType<MongoClient['db']>,
  ): Promise<MongoPosture> {
    const authorizationEnabled = await admin.command({ getCmdLineOpts: 1 }).then(
      (opts) => {
        const parsed = (opts['parsed'] ?? {}) as Document;
        const security = (parsed['security'] ?? {}) as Document;
        const argv = Array.isArray(opts['argv']) ? (opts['argv'] as unknown[]) : [];
        return (
          security['authorization'] === 'enabled' ||
          parsed['auth'] === true ||
          argv.includes('--auth')
        );
      },
      () => null,
    );
    const users = await admin.command({ usersInfo: { forAllDBs: true } }).then(
      (result): MongoUserInfo[] =>
        (Array.isArray(result['users']) ? (result['users'] as Document[]) : []).map((user) => ({
          name: text(user['user']),
          db: text(user['db']),
          roles: (Array.isArray(user['roles']) ? (user['roles'] as Document[]) : []).map((role) =>
            text(role['role']),
          ),
        })),
      () => null,
    );
    return { target: target.label, authorizationEnabled, users };
  }
}
