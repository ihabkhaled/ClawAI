import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

/** Sha256 of a config file's content, used to compare committed vs. running config cheaply. */
export function hashConfigContent(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

/**
 * Reads the committed (source-of-truth) copy of a config file straight off disk. Returns `null`
 * (never throws) when the file cannot be read — a missing checkout is itself worth a finding,
 * not a crashed watcher.
 */
export async function readCommittedConfigFile(filePath: string): Promise<string | null> {
  try {
    // `filePath` always comes from this watcher's own config (`config.ts`'s
    // `committedNginxConfPath`/`committedLocationsConfPath`, env-var/fixed paths) — never a
    // user/network path.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    return await readFile(filePath, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Reads the running side from a file mounted into this container (the watchdog has no docker
 * CLI, so `docker exec cat` is not an option). Same contract as the committed read: `null`
 * when unreadable, never throws.
 */
export async function readRunningConfigFile(filePath: string): Promise<string | null> {
  return readCommittedConfigFile(filePath);
}
