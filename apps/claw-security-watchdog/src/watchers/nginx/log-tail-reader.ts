import { open, stat } from 'node:fs/promises';

export interface FileTailer {
  readNewLines: () => Promise<string[]>;
}

interface TailerState {
  offset: number;
  carry: string;
  started: boolean;
}

export interface FileTailerOptions {
  /**
   * Start at the end of a file that already exists (default), like `tail -f`. Reading a long existing access
   * log from byte 0 on every restart would count all of its history as one burst and raise false spikes.
   */
  fromEnd?: boolean;
}

/**
 * Incrementally reads lines appended to a file since the last call, tracking a byte offset so
 * the traffic watcher never re-parses the whole access log on every check interval. Tolerates
 * the file not existing yet (returns no lines) and shrinking — log rotation or truncation —
 * which restarts the tailer from the beginning of the new file, without ever throwing. A file that exists
 * when the tailer first looks is read from its END; one that appears later is read from its start.
 */
export function createFileTailer(filePath: string, options: FileTailerOptions = {}): FileTailer {
  const { fromEnd = true } = options;
  const state: TailerState = { offset: 0, carry: '', started: false };

  async function readNewLines(): Promise<string[]> {
    let size: number;
    try {
      // `filePath` always comes from this watcher's own config (`config.ts`'s
      // `nginxAccessLogPaths`, env-var/fixed paths) passed in by the caller — never a
      // user/network path.
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      size = (await stat(filePath)).size;
    } catch {
      // Not there yet: whenever it appears it is a new file, read from its first line.
      state.started = true;
      return [];
    }

    if (!state.started) {
      state.started = true;
      if (fromEnd) {
        state.offset = size;
        return [];
      }
    }

    if (size < state.offset) {
      state.offset = 0;
      state.carry = '';
    }
    if (size === state.offset) {
      return [];
    }

    try {
      // `filePath` is the same config-derived path as above — never a user/network path.
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      const handle = await open(filePath, 'r');
      try {
        const length = size - state.offset;
        const buffer = Buffer.alloc(length);
        await handle.read(buffer, 0, length, state.offset);
        state.offset = size;

        const text = state.carry + buffer.toString('utf8');
        const lines = text.split('\n');
        const lastLine = lines.pop();
        state.carry = lastLine ?? '';
        return lines;
      } finally {
        await handle.close();
      }
    } catch {
      return [];
    }
  }

  return { readNewLines };
}
