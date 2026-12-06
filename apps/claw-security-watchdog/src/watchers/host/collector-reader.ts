import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import { reportWatcherIdle, type WatcherIdleReason } from '../../self-protection/watcher-reporter';
import { COLLECTOR_STALE_AFTER_MS } from './config';
import { isRecord } from './json-guards';

/**
 * `host-collector-stale` is the contract's reason for an old snapshot. It is cast here, in one
 * place, because `WatcherIdleReason` (self-protection) does not list it yet; once it does, the
 * cast is a no-op.
 */
export const HOST_COLLECTOR_STALE: WatcherIdleReason =
  'host-collector-stale' as string as WatcherIdleReason;

const MAX_FILE_BYTES = 8 * 1024 * 1024;

export type CollectorReadResult =
  | { status: 'ok'; fileName: string; collectedAt: string; data: Record<string, unknown> }
  | { status: 'missing'; fileName: string; message: string }
  | { status: 'stale'; fileName: string; collectedAt: string; ageSeconds: number }
  | { status: 'unreadable'; fileName: string; message: string };

function errorCode(error: unknown): string {
  return isRecord(error) && typeof error['code'] === 'string' ? error['code'] : '';
}

/**
 * Reads one collector snapshot (`fileName` is always a literal from the watchers, never input).
 * Never throws: every failure becomes `missing`, `stale` or `unreadable`.
 */
export async function readCollectorFile(
  dir: string,
  fileName: string,
  nowMs: number,
  maxAgeMs: number = COLLECTOR_STALE_AFTER_MS,
): Promise<CollectorReadResult> {
  const filePath = path.join(dir, fileName);
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- dir is config, fileName a literal from the watchers.
    const info = await stat(filePath);
    if (info.size > MAX_FILE_BYTES) {
      return { status: 'unreadable', fileName, message: `${fileName} is larger than 8 MiB.` };
    }
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- same path as the stat above.
    const parsed: unknown = JSON.parse(await readFile(filePath, 'utf8'));
    if (!isRecord(parsed)) {
      return { status: 'unreadable', fileName, message: `${fileName} is not a JSON object.` };
    }
    const collectedAtRaw = parsed['collectedAt'];
    const collectedAtMs =
      typeof collectedAtRaw === 'string' ? Date.parse(collectedAtRaw) : Number.NaN;
    if (typeof collectedAtRaw !== 'string' || !Number.isFinite(collectedAtMs)) {
      return { status: 'unreadable', fileName, message: `${fileName} has no valid collectedAt.` };
    }
    if (nowMs - collectedAtMs > maxAgeMs) {
      return {
        status: 'stale',
        fileName,
        collectedAt: collectedAtRaw,
        ageSeconds: Math.round((nowMs - collectedAtMs) / 1000),
      };
    }
    return { status: 'ok', fileName, collectedAt: collectedAtRaw, data: parsed };
  } catch (error) {
    if (errorCode(error) === 'ENOENT' || errorCode(error) === 'ENOTDIR') {
      return {
        status: 'missing',
        fileName,
        message: `${fileName} is not in the collector directory.`,
      };
    }
    const detail = error instanceof Error ? error.message : String(error);
    return { status: 'unreadable', fileName, message: `${fileName} could not be read: ${detail}` };
  }
}

/**
 * Tells the heartbeat registry why a watcher is blind. Returns true when the snapshot is usable
 * (the caller reports "active" itself), false when the watcher must stay idle.
 */
export function reportCollectorProblem(watcher: string, result: CollectorReadResult): boolean {
  switch (result.status) {
    case 'ok':
      return true;
    case 'missing':
      reportWatcherIdle(
        watcher,
        'host-collector-missing',
        `The host collector has not written ${result.fileName}, so this watcher is blind.`,
      );
      return false;
    case 'stale':
      reportWatcherIdle(
        watcher,
        HOST_COLLECTOR_STALE,
        `${result.fileName} is ${result.ageSeconds} s old (limit 120 s), so this watcher is blind.`,
      );
      return false;
    case 'unreadable':
      reportWatcherIdle(watcher, `input-unreadable:${result.fileName}`, result.message);
      return false;
  }
}
