import { RedisConnection, parseRedisUrl, type RedisTarget, type RespValue } from './resp-client';
import type {
  RedisAclUser,
  RedisClientObservation,
  RedisCommandObservation,
  RedisDataSource,
  RedisPoll,
} from './types';

const MAX_OBSERVATIONS_PER_ENTRY = 20;

function asText(value: RespValue): string {
  return typeof value === 'string' ? value : '';
}

/** `INFO` text to a key/value map (section headers and blank lines are skipped). */
export function parseInfo(info: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const line of info.split(/\r?\n/)) {
    const separator = line.indexOf(':');
    if (line.startsWith('#') || separator === -1) continue;
    result.set(line.slice(0, separator), line.slice(separator + 1));
  }
  return result;
}

/** Total keys over every `dbN:keys=..,expires=..` line of `INFO`. */
export function countKeys(info: ReadonlyMap<string, string>): number {
  let total = 0;
  for (const [key, value] of info) {
    if (!/^db\d+$/.test(key)) continue;
    const match = /keys=(\d+)/.exec(value);
    total += match === null ? 0 : Number.parseInt(match[1] ?? '0', 10);
  }
  return total;
}

/** One `CLIENT LIST` line to a field map. */
export function parseClientLine(line: string): Map<string, string> {
  const fields = new Map<string, string>();
  for (const part of line.split(' ')) {
    const separator = part.indexOf('=');
    if (separator > 0) fields.set(part.slice(0, separator), part.slice(separator + 1));
  }
  return fields;
}

/** `ACL LIST` rule strings to users. Password hashes are never read into the result. */
export function parseAclList(rules: readonly string[]): RedisAclUser[] {
  const users: RedisAclUser[] = [];
  for (const rule of rules) {
    const tokens = rule.split(' ');
    if (tokens[0] !== 'user' || tokens[1] === undefined) continue;
    const allKeys = tokens.includes('~*') || tokens.includes('allkeys');
    users.push({
      name: tokens[1],
      enabled: tokens.includes('on'),
      noPassword: tokens.includes('nopass'),
      unrestricted: tokens.includes('+@all') && allKeys,
    });
  }
  return users;
}

function addressOf(clientInfo: string): string {
  return parseClientLine(clientInfo).get('addr') ?? 'unknown';
}

/**
 * Reads Redis through an ACL user that may only run `PING`, `INFO`, `CLIENT LIST`, `ACL LIST` and
 * `ACL LOG` (see `infra/watchdog-db-provision`). It holds no key pattern, so no key or value can
 * be read, and it has no `CONFIG`, so the `requirepass` value stays out of reach too.
 */
export class RedisLiveDataSource implements RedisDataSource {
  private connection: RedisConnection | null = null;
  private readonly target: RedisTarget;
  private readonly seenAclLogCounts = new Map<string, number>();
  private readonly lastTotalCommands = new Map<string, number>();
  private lastError: string | null = null;
  /** The first poll only records what ACL LOG already holds: history from before this run is not new. */
  private aclLogBaselined = false;

  constructor(
    redisUrl: string,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.target = parseRedisUrl(redisUrl);
  }

  /** Why the last poll failed, or null when it worked. */
  unreadableReason(): string | null {
    return this.lastError;
  }

  close(): void {
    this.connection?.close();
    this.connection = null;
  }

  async poll(): Promise<RedisPoll> {
    try {
      if (this.connection === null) {
        const connection = new RedisConnection(this.target);
        await connection.connect();
        this.connection = connection;
      }
      const poll = await this.read(this.connection);
      this.lastError = null;
      return poll;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      this.close();
      throw error;
    }
  }

  private async read(connection: RedisConnection): Promise<RedisPoll> {
    const at = this.now();
    const info = parseInfo(asText(await connection.command(['INFO'])));
    const clientList = asText(await connection.command(['CLIENT', 'LIST']));
    const aclRules = await connection.command(['ACL', 'LIST']);
    const aclLog = await connection.command(['ACL', 'LOG', String(MAX_OBSERVATIONS_PER_ENTRY)]);

    return {
      exposure: {
        exposedToOutsideDockerNetwork: false,
        checkedFrom: 'acl-inspection',
        evidence:
          'reachability from outside cannot be probed from the docker network; access control was inspected instead',
        checkedAt: at,
      },
      clientObservations: this.authFailures(aclLog, at),
      commandObservations: this.commands(clientList, at),
      stats: {
        usedMemoryBytes: Number.parseInt(info.get('used_memory') ?? '0', 10),
        keyCount: countKeys(info),
        timestamp: at,
      },
      posture: {
        aclUsers: Array.isArray(aclRules) ? parseAclList(aclRules.map(asText)) : [],
      },
    };
  }

  private commands(clientList: string, at: Date): RedisCommandObservation[] {
    const observations: RedisCommandObservation[] = [];
    for (const line of clientList.split('\n')) {
      const fields = parseClientLine(line.trim());
      const id = fields.get('id');
      if (id === undefined) continue;
      const total = Number.parseInt(fields.get('tot-cmds') ?? '0', 10);
      const previous = this.lastTotalCommands.get(id);
      this.lastTotalCommands.set(id, total);
      if (previous === undefined || total <= previous) continue;
      observations.push({
        clientAddr: fields.get('addr') ?? 'unknown',
        // A client that is in CLIENT LIST has passed AUTH (or the user needs none).
        authenticated: true,
        command: (fields.get('cmd') ?? '').split('|')[0]?.toUpperCase() ?? '',
        argShape: [],
        valuesRedacted: true,
        timestamp: at,
      });
    }
    return observations;
  }

  private authFailures(aclLog: RespValue, at: Date): RedisClientObservation[] {
    const observations: RedisClientObservation[] = [];
    if (!Array.isArray(aclLog)) return observations;
    for (const entry of aclLog) {
      if (!Array.isArray(entry)) continue;
      const fields = new Map<string, string>();
      for (let index = 0; index + 1 < entry.length; index += 2) {
        fields.set(asText(entry.at(index) ?? null), String(entry.at(index + 1) ?? ''));
      }
      if (fields.get('reason') !== 'auth') continue;
      const key = `${fields.get('entry-id') ?? ''}`;
      const count = Number.parseInt(fields.get('count') ?? '0', 10);
      const known = this.seenAclLogCounts.get(key) ?? 0;
      this.seenAclLogCounts.set(key, count);
      const fresh = this.aclLogBaselined
        ? Math.min(Math.max(count - known, 0), MAX_OBSERVATIONS_PER_ENTRY)
        : 0;
      for (let index = 0; index < fresh; index += 1) {
        observations.push({
          clientAddr: addressOf(fields.get('client-info') ?? ''),
          authenticated: false,
          unauthenticatedAttempt: true,
          timestamp: at,
        });
      }
    }
    this.aclLogBaselined = true;
    return observations;
  }
}
