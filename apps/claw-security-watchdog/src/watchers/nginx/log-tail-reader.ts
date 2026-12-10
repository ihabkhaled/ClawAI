import { createFileFollower } from '../log/follow-file';

/** One call returns the lines of at most this many bytes, so a long backlog never sits in memory whole. */
const BATCH_BYTES = 4 * 1024 * 1024;

export interface FileTailer {
  readNewLines: () => Promise<string[]>;
  /** True when the last call stopped at its size limit and more is waiting. */
  hasMore?: () => boolean;
  close?: () => Promise<void>;
}

export interface FileTailerOptions {
  /**
   * Start at the end of a file that already exists (default), like `tail -f`. Reading a long existing access
   * log from byte 0 on every restart would count all of its history as one burst and raise false spikes.
   */
  fromEnd?: boolean;
}

/**
 * Incrementally reads lines appended to a file since the last call, so the traffic watcher never
 * re-parses the whole access log on every check interval. Tolerates the file not existing yet, being
 * truncated, and being renamed away by log rotation, without ever throwing. A file that exists when the
 * tailer first looks is read from its END; one that appears later is read from its start.
 */
export function createFileTailer(filePath: string, options: FileTailerOptions = {}): FileTailer {
  const follower = createFileFollower(filePath, options.fromEnd ?? true);
  const last = { more: false };
  return {
    async readNewLines(): Promise<string[]> {
      const lines: string[] = [];
      last.more = await follower.read({ onLine: (line) => lines.push(line) }, BATCH_BYTES);
      return lines;
    },
    hasMore: () => last.more,
    close: () => follower.close(),
  };
}
