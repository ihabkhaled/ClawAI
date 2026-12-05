import { watch, type FSWatcher } from 'node:fs';
import { open, stat } from 'node:fs/promises';

export interface TailFileOptions {
  filePath: string;
  /** Called once per complete line read after the tail starts. */
  onLine: (line: string, seq: number) => void;
  /** Called when the file shrinks between reads (truncated in place, e.g. `logrotate copytruncate`). */
  onTruncate?: (previousSize: number, newSize: number) => void;
  onError?: (error: unknown) => void;
  /** Start reading from end-of-file (default) rather than from byte 0. */
  fromEnd?: boolean;
}

export interface TailHandle {
  stop(): void;
}

/**
 * Tails a single file, event-driven via `fs.watch` rather than a
 * sleep/poll loop: each `change` event triggers exactly one incremental
 * read from the last known offset to the current end of file, split into
 * lines.
 *
 * Scope limit, by design: only the file itself is watched, not its parent
 * directory. A shrink-in-place (e.g. `logrotate copytruncate`) is caught via
 * `onTruncate`; a rotate-by-rename (the file path replaced with a new inode)
 * is not — that needs a directory watch plus re-opening the path, left for
 * when the service scaffold's real log paths and rotation policy land.
 */
export async function tailFile(options: TailFileOptions): Promise<TailHandle> {
  const { filePath, onLine, onTruncate, onError, fromEnd = true } = options;

  let offset = 0;
  let seq = 0;
  let buffered = '';
  let reading = false;
  let pendingRead = false;
  let stopped = false;
  let watcher: FSWatcher | null = null;

  async function readNewData(): Promise<void> {
    if (stopped) return;
    if (reading) {
      pendingRead = true;
      return;
    }
    reading = true;
    try {
      let size: number;
      try {
        // `filePath` always comes from this watcher's own config (`config.ts`, env-var/fixed
        // log-file paths), passed in by the caller as `TailFileOptions.filePath` — never a
        // user/network path.
        // eslint-disable-next-line security/detect-non-literal-fs-filename
        size = (await stat(filePath)).size;
      } catch (error) {
        onError?.(error);
        return;
      }

      if (size < offset) {
        onTruncate?.(offset, size);
        offset = 0;
        buffered = '';
      }
      if (size === offset) return;

      const length = size - offset;
      const chunk = Buffer.alloc(length);
      // `filePath` is the same config-derived path as above — never a user/network path.
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      const handle = await open(filePath, 'r');
      try {
        const { bytesRead } = await handle.read(chunk, 0, length, offset);
        offset += bytesRead;
        buffered += chunk.subarray(0, bytesRead).toString('utf8');
      } finally {
        await handle.close();
      }

      let newlineIndex = buffered.indexOf('\n');
      while (newlineIndex !== -1) {
        const rawLine = buffered.slice(0, newlineIndex).replace(/\r$/, '');
        buffered = buffered.slice(newlineIndex + 1);
        if (rawLine.length > 0) {
          seq += 1;
          onLine(rawLine, seq);
        }
        newlineIndex = buffered.indexOf('\n');
      }
    } catch (error) {
      onError?.(error);
    } finally {
      reading = false;
      if (pendingRead && !stopped) {
        pendingRead = false;
        void readNewData();
      }
    }
  }

  try {
    // `filePath` is the same config-derived path as above — never a user/network path.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    const initial = await stat(filePath);
    offset = fromEnd ? initial.size : 0;
  } catch (error) {
    onError?.(error);
  }

  try {
    // `filePath` is the same config-derived path as above — never a user/network path.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    watcher = watch(filePath, { persistent: false }, () => {
      void readNewData();
    });
  } catch (error) {
    onError?.(error);
  }

  return {
    stop(): void {
      stopped = true;
      watcher?.close();
    },
  };
}
