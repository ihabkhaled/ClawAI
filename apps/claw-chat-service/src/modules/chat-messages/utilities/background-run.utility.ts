import { randomUUID } from 'node:crypto';

import type { BackgroundRunJournal, TrackedBackgroundRun } from '../types/background-run.types';

/**
 * The lab runs this process is working on right now. The work itself is held in memory only, so a
 * restart ends it; `InterruptedRunManager` reads this list to say so in each thread. Each run is also
 * written to the journal, which is what another replica reads after a kill that ran no shutdown hook.
 */
const runningRuns = new Set<TrackedBackgroundRun>();
let journal: BackgroundRunJournal | undefined;

export function useBackgroundRunJournal(next: BackgroundRunJournal | undefined): void {
  journal = next;
}

/** Runs a background lab run while it is listed as running. */
export async function trackBackgroundRun<T>(threadId: string, work: () => Promise<T>): Promise<T> {
  const writer = journal;
  const id = randomUUID();
  const run = { id, threadId, recorded: writer?.open(id, threadId) ?? Promise.resolve(false) };
  runningRuns.add(run);
  try {
    return await work();
  } finally {
    // A run the shutdown already took is closed there.
    if (runningRuns.delete(run) && writer !== undefined && (await run.recorded)) {
      await writer.close(id);
    }
  }
}

export function runningRunIds(): string[] {
  return [...runningRuns].map((run) => run.id);
}

/** Hands over every run still in progress, once. */
export function takeRunningRuns(): TrackedBackgroundRun[] {
  const runs = [...runningRuns];
  runningRuns.clear();
  return runs;
}
