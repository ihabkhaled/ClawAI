import { createFileFollower, type FollowSink } from './follow-file';

/** How often the file is looked at. */
const POLL_MS = 500;

export interface TailFileOptions {
  filePath: string;
  /** Called once per complete line read after the tail starts. */
  onLine: (line: string, seq: number) => void;
  /** Called when the file shrinks between reads (truncated in place, e.g. `logrotate copytruncate`). */
  onTruncate?: (previousSize: number, newSize: number) => void;
  onError?: (error: unknown) => void;
  /** Start reading from end-of-file (default) rather than from byte 0. */
  fromEnd?: boolean;
  pollMs?: number;
}

export interface TailHandle {
  stop(): void;
}

/**
 * Tails one path until stopped. It looks on a timer rather than through `fs.watch`, because a watch
 * follows the old file after a rename-style rotation and cannot watch a file that does not exist yet.
 * See `follow-file.ts` for what a look does.
 */
export async function tailFile(options: TailFileOptions): Promise<TailHandle> {
  const { filePath, onLine, onTruncate, onError, fromEnd = true, pollMs = POLL_MS } = options;
  const follower = createFileFollower(filePath, fromEnd);
  const progress = { seq: 0, running: false, stopped: false };
  const sink: FollowSink = {
    onLine: (line) => {
      progress.seq += 1;
      onLine(line, progress.seq);
    },
    onTruncate,
    onError,
  };

  async function readAll(): Promise<void> {
    if (progress.running) return;
    progress.running = true;
    let more = true;
    while (more && !progress.stopped) more = await follower.read(sink);
    progress.running = false;
  }

  await readAll();
  const timer = setInterval(() => void readAll(), pollMs);
  timer.unref();

  return {
    stop(): void {
      progress.stopped = true;
      clearInterval(timer);
      void follower.close();
    },
  };
}
