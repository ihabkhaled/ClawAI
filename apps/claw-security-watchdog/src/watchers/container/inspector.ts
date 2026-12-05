import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import type { ContainerInspector, ContainerState, ContainerSummary } from './types';

const execFileAsync = promisify(execFile);

interface DockerInspectEntry {
  Id: string;
  Name?: string;
  Config?: { Image?: string; User?: string; Labels?: Record<string, string> | null };
  State?: { Status?: string; StartedAt?: string };
  RestartCount?: number;
}

interface DockerStatsEntry {
  ID: string;
  Name: string;
  CPUPerc: string;
  MemUsage: string; // "12.34MiB / 1.953GiB"
}

const KNOWN_STATES: ReadonlySet<string> = new Set([
  'running',
  'restarting',
  'exited',
  'created',
  'paused',
  'dead',
]);

function toContainerState(raw: string | undefined): ContainerState {
  const lower = (raw ?? '').toLowerCase();
  return KNOWN_STATES.has(lower) ? (lower as ContainerState) : 'unknown';
}

const BYTE_UNIT_MULTIPLIERS: Record<string, number> = {
  b: 1,
  kb: 1000,
  kib: 1024,
  mb: 1000 ** 2,
  mib: 1024 ** 2,
  gb: 1000 ** 3,
  gib: 1024 ** 3,
  tb: 1000 ** 4,
  tib: 1024 ** 4,
};

const BYTE_SIZE_NUMERIC_CHARS = new Set(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '.']);

function isAsciiLetters(value: string): boolean {
  if (value.length === 0) return false;
  for (const char of value) {
    const isLetter = (char >= 'a' && char <= 'z') || (char >= 'A' && char <= 'Z');
    if (!isLetter) return false;
  }
  return true;
}

/**
 * Parses a docker CLI byte-size token like "12.34MiB" / "512kB" / "3B" into bytes. A manual scan
 * rather than a regex: the previous `/^([0-9.]+)\s*([a-zA-Z]+)?$/` is flagged as an unsafe
 * (nested-repetition / "star height 2") pattern by this repo's regex linting once the optional
 * unit group is treated as repeated content wrapped in another repetition, so this reads the
 * token once, left to right, and is linear in its length regardless.
 */
export function parseByteSize(token: string): number {
  const trimmed = token.trim();

  let numericEnd = 0;
  while (
    numericEnd < trimmed.length &&
    // `numericEnd` is this loop's own bounded counter (0..trimmed.length), never a request-derived key.
    // eslint-disable-next-line security/detect-object-injection
    BYTE_SIZE_NUMERIC_CHARS.has(trimmed[numericEnd] as string)
  ) {
    numericEnd += 1;
  }
  const numericPart = trimmed.slice(0, numericEnd);
  if (numericPart.length === 0) return 0;
  const value = Number.parseFloat(numericPart);
  if (!Number.isFinite(value)) return 0;

  let unitStart = numericEnd;
  // `unitStart` is this loop's own bounded counter (0..trimmed.length), never a request-derived key.
  // eslint-disable-next-line security/detect-object-injection
  while (unitStart < trimmed.length && trimmed[unitStart] === ' ') {
    unitStart += 1;
  }
  const unitPart = trimmed.slice(unitStart);
  if (unitPart.length > 0 && !isAsciiLetters(unitPart)) return 0;
  const unit = unitPart.length === 0 ? 'b' : unitPart.toLowerCase();

  // `unit` is always either `'b'` or the result of `isAsciiLetters` above (ASCII a-z only,
  // never `__proto__`/`constructor`/anything with punctuation) — never user/network input — and
  // an unrecognized unit safely falls back to a 1x multiplier via `??`.
  // eslint-disable-next-line security/detect-object-injection
  return value * (BYTE_UNIT_MULTIPLIERS[unit] ?? 1);
}

/** Parses `docker stats`' "MemUsage" column ("12.34MiB / 1.953GiB") into bytes. */
export function parseMemUsage(raw: string): { usageBytes: number; limitBytes: number } {
  const [usagePart, limitPart] = raw.split('/').map((part) => part.trim());
  return {
    usageBytes: usagePart ? parseByteSize(usagePart) : 0,
    limitBytes: limitPart ? parseByteSize(limitPart) : 0,
  };
}

/** Parses `docker stats`' "CPUPerc" column ("12.34%") into a plain number. */
export function parseCpuPercent(raw: string): number {
  const parsed = Number.parseFloat(raw.replace('%', '').trim());
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Best-effort compose service name: the compose label when present, else
 * the container name with the compose project prefix / replica suffix
 * stripped (e.g. "/claw-chat-service-1" -> "chat-service").
 */
export function deriveComposeService(
  name: string,
  labels: Record<string, string> | null | undefined,
): string {
  const labeled = labels?.['com.docker.compose.service'];
  if (labeled) return labeled;

  const bare = name.replace(/^\//, '');
  const withoutReplica = bare.replace(/-\d+$/, '');
  const withoutProjectPrefix = withoutReplica.replace(/^claw-/, '');
  return withoutProjectPrefix || bare;
}

/** True when a docker `Config.User` value resolves to root (uid 0). Empty is treated as "not asserted", not root. */
export function isRootUser(user: string): boolean {
  const trimmed = user.trim().toLowerCase();
  if (!trimmed) return false;
  return (
    trimmed === '0' || trimmed === 'root' || trimmed.startsWith('0:') || trimmed.startsWith('root:')
  );
}

/**
 * Production `ContainerInspector`: shells out to the `docker` CLI rather
 * than taking a dockerode dependency, so this watcher has no extra runtime
 * dependency to land alongside the service scaffold. `docker inspect`
 * supplies identity/restart/user state; `docker stats --no-stream` supplies
 * the live CPU/mem snapshot used for resource-spike detection.
 */
export class DockerCliContainerInspector implements ContainerInspector {
  async listContainers(): Promise<ContainerSummary[]> {
    const ids = await this.listContainerIds();
    if (ids.length === 0) return [];

    const [inspected, stats] = await Promise.all([
      this.inspectContainers(ids),
      this.statsContainers(),
    ]);
    const statsByShortId = new Map(stats.map((entry) => [entry.ID, entry]));

    return inspected.map((entry) =>
      this.toSummary(entry, statsByShortId.get(entry.Id.slice(0, 12))),
    );
  }

  private async listContainerIds(): Promise<string[]> {
    const { stdout } = await execFileAsync('docker', ['ps', '-a', '--format', '{{.ID}}']);
    return stdout
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  }

  private async inspectContainers(ids: string[]): Promise<DockerInspectEntry[]> {
    const { stdout } = await execFileAsync('docker', ['inspect', ...ids]);
    return JSON.parse(stdout) as DockerInspectEntry[];
  }

  private async statsContainers(): Promise<DockerStatsEntry[]> {
    const { stdout } = await execFileAsync('docker', [
      'stats',
      '--no-stream',
      '--format',
      '{{json .}}',
    ]);
    return stdout
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line) as DockerStatsEntry);
  }

  private toSummary(
    entry: DockerInspectEntry,
    stats: DockerStatsEntry | undefined,
  ): ContainerSummary {
    const labels = entry.Config?.Labels ?? null;
    const rawName = entry.Name ?? entry.Id;
    const composeService = deriveComposeService(rawName, labels);
    const user = entry.Config?.User ?? '';
    const { usageBytes, limitBytes } = stats
      ? parseMemUsage(stats.MemUsage)
      : { usageBytes: 0, limitBytes: 0 };

    return {
      id: entry.Id,
      name: rawName.replace(/^\//, ''),
      composeService,
      image: entry.Config?.Image ?? 'unknown',
      state: toContainerState(entry.State?.Status),
      status: entry.State?.Status ?? 'unknown',
      restartCount: entry.RestartCount ?? 0,
      startedAt: entry.State?.StartedAt ? new Date(entry.State.StartedAt) : null,
      user,
      runningAsRoot: isRootUser(user),
      cpuPercent: stats ? parseCpuPercent(stats.CPUPerc) : 0,
      memUsageBytes: usageBytes,
      memLimitBytes: limitBytes,
    };
  }
}
