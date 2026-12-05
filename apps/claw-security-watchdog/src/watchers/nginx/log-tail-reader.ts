import { open, stat } from 'node:fs/promises';

export interface FileTailer {
  readNewLines: () => Promise<string[]>;
}

interface TailerState {
  offset: number;
  carry: string;
}

/**
 * Incrementally reads lines appended to a file since the last call, tracking a byte offset so
 * the traffic watcher never re-parses the whole access log on every check interval. Tolerates
 * the file not existing yet (returns no lines) and shrinking — log rotation or truncation —
 * which restarts the tailer from the beginning of the new file, without ever throwing.
 */
export function createFileTailer(filePath: string): FileTailer {
  const state: TailerState = { offset: 0, carry: '' };

  async function readNewLines(): Promise<string[]> {
    let size: number;
    try {
      // `filePath` always comes from this watcher's own config (`config.ts`'s
      // `nginxAccessLogPaths`, env-var/fixed paths) passed in by the caller — never a
      // user/network path.
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      size = (await stat(filePath)).size;
    } catch {
      return [];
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
