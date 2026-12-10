/**
 * The lab runs this process is working on right now. They are held in memory only, so a restart ends
 * them; `InterruptedRunManager` reads this list to say so in each thread.
 */
const runningThreads = new Set<{ threadId: string }>();

/** Runs a background lab run while it is listed as running. */
export async function trackBackgroundRun<T>(threadId: string, work: () => Promise<T>): Promise<T> {
  const run = { threadId };
  runningThreads.add(run);
  try {
    return await work();
  } finally {
    runningThreads.delete(run);
  }
}

/** Hands over every run still in progress, once. */
export function takeRunningThreadIds(): string[] {
  const threadIds = [...runningThreads].map((run) => run.threadId);
  runningThreads.clear();
  return threadIds;
}
