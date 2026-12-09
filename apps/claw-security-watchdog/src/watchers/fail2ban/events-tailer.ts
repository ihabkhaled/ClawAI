import { open, stat } from 'node:fs/promises';

export interface EventsTailer {
  readNewLines: () => Promise<string[]>;
}

interface TailerState {
  inode: number | null;
  /** Creation time: a deleted and recreated file can reuse its inode, but not its birth time. */
  birth: number;
  offset: number;
  carry: string;
  started: boolean;
}

async function readRange(filePath: string, from: number, to: number): Promise<string> {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- config-derived collector path, never user input.
  const handle = await open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(to - from);
    await handle.read(buffer, 0, to - from, from);
    return buffer.toString('utf8');
  } finally {
    await handle.close();
  }
}

function splitLines(carry: string, text: string): { lines: string[]; carry: string } {
  const lines = (carry + text).split('\n');
  return { lines: lines.slice(0, -1), carry: lines[lines.length - 1] ?? '' };
}

/**
 * Reads the lines appended to the collector's events file since the last call.
 * - A file that exists at the first look is read from its END (`tail -f`): a restart never replays history as news.
 *   A file that appears later is read from its first line.
 * - Rotation (the collector renames the file to `<file>.1` and starts a new one, a new inode) first finishes the old
 *   file from the saved offset, then reads the new one from byte 0. A file shrinking in place restarts at 0.
 * - Never throws; a missing file just yields no lines.
 */
export function createEventsTailer(filePath: string): EventsTailer {
  const state: TailerState = { inode: null, birth: 0, offset: 0, carry: '', started: false };

  async function readNewLines(): Promise<string[]> {
    let info: { size: number; ino: number; birthtimeMs: number };
    try {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- config-derived collector path.
      info = await stat(filePath);
    } catch {
      state.started = true;
      return [];
    }

    const collected: string[] = [];
    try {
      if (!state.started) {
        state.started = true;
        state.inode = info.ino;
        state.birth = info.birthtimeMs;
        state.offset = info.size;
        return [];
      }
      const replaced =
        info.ino !== state.inode || (state.birth > 0 && info.birthtimeMs !== state.birth);
      if (state.inode !== null && replaced) {
        try {
          // eslint-disable-next-line security/detect-non-literal-fs-filename -- the same path plus `.1`.
          const old = await stat(`${filePath}.1`);
          if (old.ino === state.inode && old.size > state.offset) {
            const split = splitLines(
              state.carry,
              await readRange(`${filePath}.1`, state.offset, old.size),
            );
            collected.push(...split.lines);
          }
        } catch {
          // The old file is already gone; whatever it still held is lost, the new file is read in full.
        }
        state.inode = info.ino;
        state.offset = 0;
        state.carry = '';
      } else if (info.size < state.offset) {
        state.offset = 0;
        state.carry = '';
      }
      state.inode = info.ino;
      state.birth = info.birthtimeMs;
      if (info.size > state.offset) {
        const split = splitLines(state.carry, await readRange(filePath, state.offset, info.size));
        state.offset = info.size;
        state.carry = split.carry;
        collected.push(...split.lines);
      }
    } catch {
      // Unreadable right now: try again next poll from the same offset.
    }
    return collected;
  }

  return { readNewLines };
}
