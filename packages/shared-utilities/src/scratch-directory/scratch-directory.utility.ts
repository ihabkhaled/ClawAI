import { glob, mkdtemp, rm } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import path from 'node:path';

/** What follows the host name: the process id and the six characters `mkdtemp` adds. */
const OWNER_AND_SUFFIX = /^(\d+)-[a-z\d]{6}$/iu;

/**
 * A private temp directory that carries the name of its host and process, so that a later start can
 * tell one a crash left behind from one that is in use. A container keeps its host name over a
 * restart, and every container has another one.
 */
export async function createScratchDirectory(prefix: string): Promise<string> {
  return mkdtemp(path.join(tmpdir(), `${prefix}${hostname()}-${String(process.pid)}-`));
}

/**
 * Removes the directories that dead processes of this host made with `createScratchDirectory`, and
 * returns how many. Call it while the service starts, before it makes one itself: its own process id
 * can then only be that of an earlier life. Another host's or a running process's are left alone.
 * Never throws: a left-over is no reason not to start.
 */
export async function sweepScratchDirectories(prefix: string): Promise<number> {
  const root = tmpdir();
  const own = `${prefix}${hostname()}-`;
  let swept = 0;
  for await (const name of glob(`${own}*`, { cwd: root })) {
    const owner = OWNER_AND_SUFFIX.exec(name.slice(own.length));
    if (owner !== null && !isAnotherRunningProcess(Number(owner[1]))) {
      swept += await rm(path.join(root, name), { recursive: true, force: true }).then(
        () => 1,
        () => 0,
      );
    }
  }
  return swept;
}

function isAnotherRunningProcess(pid: number): boolean {
  try {
    return pid !== process.pid && process.kill(pid, 0);
  } catch (error: unknown) {
    // Anything but "no such process" (another user's, for one) may be alive.
    return !(error instanceof Error && 'code' in error && error.code === 'ESRCH');
  }
}
