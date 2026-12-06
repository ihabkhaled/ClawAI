import { asArray, asBoolean, asNumber, asString, isRecord } from '../host/json-guards';
import type { ContainerHealth, ContainerMount, ContainerState, ContainerSummary } from './types';

const KNOWN_STATES: ReadonlySet<string> = new Set([
  'running',
  'restarting',
  'exited',
  'created',
  'paused',
  'dead',
]);
const KNOWN_HEALTH: ReadonlySet<string> = new Set(['healthy', 'unhealthy', 'starting']);

function toState(raw: string): ContainerState {
  const lower = raw.toLowerCase();
  return KNOWN_STATES.has(lower) ? (lower as ContainerState) : 'unknown';
}

function toHealth(raw: string): ContainerHealth {
  const lower = raw.toLowerCase();
  return KNOWN_HEALTH.has(lower) ? (lower as ContainerHealth) : 'none';
}

/** True when a docker `user` value resolves to root (uid 0). Empty is "not asserted", not root. */
export function isRootUser(user: string): boolean {
  const trimmed = user.trim().toLowerCase();
  if (!trimmed) return false;
  return (
    trimmed === '0' || trimmed === 'root' || trimmed.startsWith('0:') || trimmed.startsWith('root:')
  );
}

/**
 * Resolves the compose service from a container name: strips the replica suffix, then drops up
 * to two leading project segments until the rest is a known service. A name that never matches
 * resolves to itself minus a `claw-` prefix, so the unknown-container detector can flag it.
 */
export function resolveComposeService(name: string, known: ReadonlySet<string>): string {
  const bare = name.replace(/^\//, '').replace(/-\d+$/, '');
  const segments = bare.split('-');
  for (let drop = 0; drop <= 2 && drop < segments.length; drop += 1) {
    const candidate = segments.slice(drop).join('-');
    if (known.has(candidate)) return candidate;
  }
  return bare.replace(/^claw-/, '') || bare;
}

function parseMounts(value: unknown): ContainerMount[] {
  return asArray(value).flatMap((entry) =>
    isRecord(entry)
      ? [
          {
            source: asString(entry['source']),
            destination: asString(entry['destination']),
            rw: entry['rw'] !== false,
          },
        ]
      : [],
  );
}

function parsePorts(value: unknown): string[] {
  return asArray(value).map((entry) => (typeof entry === 'string' ? entry : JSON.stringify(entry)));
}

/** Normalizes the parsed `docker.json`. Entries without an id or name are dropped. */
export function parseDockerSnapshot(
  data: Record<string, unknown>,
  knownServices: ReadonlySet<string>,
): ContainerSummary[] {
  return asArray(data['containers']).flatMap((entry): ContainerSummary[] => {
    if (!isRecord(entry)) return [];
    const id = asString(entry['id']);
    const name = asString(entry['name']).replace(/^\//, '');
    if (id === '' || name === '') return [];
    const user = asString(entry['user']);
    const exitCode = entry['exitCode'];
    const startedAt = Date.parse(asString(entry['startedAt']));
    return [
      {
        id,
        name,
        composeService: resolveComposeService(name, knownServices),
        image: asString(entry['image'], 'unknown'),
        state: toState(asString(entry['state'])),
        status: asString(entry['status']),
        health: toHealth(asString(entry['health'])),
        restartCount: Math.max(0, Math.floor(asNumber(entry['restartCount']))),
        oomKilled: asBoolean(entry['oomKilled']),
        exitCode: typeof exitCode === 'number' ? exitCode : null,
        startedAt: Number.isFinite(startedAt) ? new Date(startedAt) : null,
        privileged: asBoolean(entry['privileged']),
        networkMode: asString(entry['networkMode']),
        user,
        runningAsRoot: isRootUser(user),
        ports: parsePorts(entry['ports']),
        mounts: parseMounts(entry['mounts']),
      },
    ];
  });
}
