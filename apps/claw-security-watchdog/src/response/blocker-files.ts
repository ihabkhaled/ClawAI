/* eslint-disable security/detect-non-literal-fs-filename -- fixed directories from this module's constants (or a test's temp directory). */
import { chmod, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  BLOCK_REQUEST_FILE,
  BLOCKER_STALE_AFTER_MS,
  BLOCKER_STATUS_FILE,
  BLOCKER_STATUS_MAX_BYTES,
} from './response.constants';
import type { BlockerState, BlockerStatus, BlockRecord } from './response.types';

/**
 * Writes the whole list of addresses that should be blocked right now. The host helper makes the
 * firewall match it, so an unblock or an expiry is simply an address that is no longer listed.
 */
export async function writeBlockRequests(
  outboxDir: string,
  active: readonly BlockRecord[],
  now: Date,
): Promise<void> {
  const body = {
    version: 1,
    generatedAt: now.toISOString(),
    blocks: active.map((block) => ({
      address: block.address,
      expiresAt: block.expiresAt?.toISOString() ?? null,
    })),
  };
  const target = path.join(outboxDir, BLOCK_REQUEST_FILE);
  const temporary = `${target}.tmp`;
  await writeFile(temporary, JSON.stringify(body), { mode: 0o644 });
  // The helper reads it as a user with no override rights, whatever this process's umask is.
  await chmod(temporary, 0o644);
  await rename(temporary, target);
}

function textList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}

function refusedList(value: unknown): BlockerStatus['refused'] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    const entry = (item ?? {}) as { address?: unknown; reason?: unknown };
    return typeof entry.address === 'string' && typeof entry.reason === 'string'
      ? [{ address: entry.address, reason: entry.reason }]
      : [];
  });
}

function stateOf(report: Record<string, unknown>, ageMs: number): BlockerState {
  if (!(ageMs < BLOCKER_STALE_AFTER_MS)) return 'stale';
  if (report['jailAvailable'] !== true) return 'jail-missing';
  return textList(report['errors']).length > 0 ? 'failing' : 'ok';
}

const NOT_THERE: BlockerStatus = {
  state: 'missing',
  checkedAt: null,
  applied: [],
  refused: [],
  ownAddresses: [],
};

/** What the host helper last reported. A missing or unreadable report is "missing", never "fine". */
export async function readBlockerStatus(collectorDir: string, now: Date): Promise<BlockerStatus> {
  try {
    const file = path.join(collectorDir, BLOCKER_STATUS_FILE);
    const info = await stat(file);
    if (!info.isFile() || info.size > BLOCKER_STATUS_MAX_BYTES) return NOT_THERE;
    const report = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
    const checkedAt = typeof report['collectedAt'] === 'string' ? report['collectedAt'] : null;
    const ageMs = checkedAt === null ? Number.NaN : now.getTime() - Date.parse(checkedAt);
    return {
      state: stateOf(report, ageMs),
      checkedAt,
      applied: textList(report['applied']),
      refused: refusedList(report['refused']),
      ownAddresses: textList(report['ownAddresses']),
    };
  } catch {
    return NOT_THERE;
  }
}
