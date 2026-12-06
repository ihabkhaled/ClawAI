import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

import { reportWatcherIdle, type WatcherIdleReason } from '../../self-protection/watcher-reporter';

/** Where the root host collector writes its snapshots (read-only mount in the container). */
export const DEFAULT_HOST_COLLECTOR_DIR = '/host-collector';
/** A snapshot older than this is stale: the watcher goes idle instead of claiming "all fine". */
export const COLLECTOR_STALE_AFTER_MS = 120_000;
const MAX_FILE_BYTES = 8 * 1024 * 1024;

/**
 * `host-collector-stale` is the contract's reason for an old snapshot; `WatcherIdleReason`
 * (self-protection) does not list it yet, so it is cast once here.
 */
export const HOST_COLLECTOR_STALE: WatcherIdleReason =
  'host-collector-stale' as string as WatcherIdleReason;

/** `WATCHDOG_HOST_COLLECTOR_DIR`, default `/host-collector`. */
export function loadHostCollectorDir(): string {
  const raw = process.env['WATCHDOG_HOST_COLLECTOR_DIR'];
  return raw && raw.trim() !== '' ? raw.trim() : DEFAULT_HOST_COLLECTOR_DIR;
}

export type CollectorReadResult =
  | { status: 'ok'; fileName: string; collectedAt: string; data: Record<string, unknown> }
  | { status: 'missing'; fileName: string }
  | { status: 'stale'; fileName: string; ageSeconds: number }
  | { status: 'unreadable'; fileName: string; message: string };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorCode(error: unknown): string {
  return isRecord(error) && typeof error['code'] === 'string' ? error['code'] : '';
}

/** Reads one snapshot. `fileName` is always a literal from the watchers. Never throws. */
export async function readCollectorFile(
  dir: string,
  fileName: string,
  nowMs: number,
): Promise<CollectorReadResult> {
  const filePath = path.join(dir, fileName);
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- dir is config, fileName a literal.
    const info = await stat(filePath);
    if (info.size > MAX_FILE_BYTES) {
      return { status: 'unreadable', fileName, message: `${fileName} is larger than 8 MiB.` };
    }
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- same path as above.
    const parsed: unknown = JSON.parse(await readFile(filePath, 'utf8'));
    if (!isRecord(parsed)) {
      return { status: 'unreadable', fileName, message: `${fileName} is not a JSON object.` };
    }
    const raw = parsed['collectedAt'];
    const collectedMs = typeof raw === 'string' ? Date.parse(raw) : Number.NaN;
    if (typeof raw !== 'string' || !Number.isFinite(collectedMs)) {
      return { status: 'unreadable', fileName, message: `${fileName} has no valid collectedAt.` };
    }
    if (nowMs - collectedMs > COLLECTOR_STALE_AFTER_MS) {
      return { status: 'stale', fileName, ageSeconds: Math.round((nowMs - collectedMs) / 1000) };
    }
    return { status: 'ok', fileName, collectedAt: raw, data: parsed };
  } catch (error) {
    if (errorCode(error) === 'ENOENT' || errorCode(error) === 'ENOTDIR') {
      return { status: 'missing', fileName };
    }
    const detail = error instanceof Error ? error.message : String(error);
    return { status: 'unreadable', fileName, message: `${fileName} could not be read: ${detail}` };
  }
}

/** Declares why a watcher is blind. Returns true when the snapshot is usable. */
export function reportCollectorProblem(watcher: string, result: CollectorReadResult): boolean {
  switch (result.status) {
    case 'ok':
      return true;
    case 'missing':
      reportWatcherIdle(
        watcher,
        'host-collector-missing',
        `The host collector has not written ${result.fileName} (is claw-watchdog-collector.service running on the host?).`,
      );
      return false;
    case 'stale':
      reportWatcherIdle(
        watcher,
        HOST_COLLECTOR_STALE,
        `${result.fileName} is ${result.ageSeconds} s old (limit 120 s): the host collector stopped writing.`,
      );
      return false;
    case 'unreadable':
      reportWatcherIdle(watcher, `input-unreadable:${result.fileName}`, result.message);
      return false;
  }
}
