import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import path from 'node:path';

import { WORKER_SCRATCH_PREFIX } from '../constants/worker.constants';
import type { JobScratch } from '../types/job.types';

/** A private directory per job: `in/` for the received bytes, `work/` (empty) for the engine. */
export async function createJobScratch(root: string): Promise<JobScratch> {
  const dir = await mkdtemp(path.join(root, WORKER_SCRATCH_PREFIX));
  const inputDir = path.join(dir, 'in');
  const workDir = path.join(dir, 'work');
  await mkdir(inputDir, { mode: 0o700 });
  await mkdir(workDir, { mode: 0o700 });
  return { dir, inputDir, workDir };
}

export async function removeJobScratch(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => null);
}

/** At start every job directory is from a past life. */
export async function sweepJobScratch(root: string): Promise<void> {
  const entries = await readdir(root).catch(() => []);
  const stale = entries.filter((name) => name.startsWith(WORKER_SCRATCH_PREFIX));
  await Promise.all(stale.map((name) => removeJobScratch(path.join(root, name))));
}
