import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import type { CommandRunner } from './types';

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
 * Reads a config file as nginx's running process actually sees it, via `docker exec cat <path>`.
 * This is the only way to catch the stale-single-file-bind-mount incident
 * (`docs/11-runbooks/runbook-nginx-stale-config.md`): the host file and the git checkout can both
 * already be correct while the container is still attached to an old, unlinked inode. Returns
 * `null` (never throws) when the container is unreachable or the exec fails.
 */
export async function readRunningConfigFile(
  run: CommandRunner,
  containerName: string,
  pathInContainer: string,
): Promise<string | null> {
  const result = await run('docker', ['exec', containerName, 'cat', pathInContainer]);
  if (result.exitCode !== 0) return null;
  return result.stdout;
}
