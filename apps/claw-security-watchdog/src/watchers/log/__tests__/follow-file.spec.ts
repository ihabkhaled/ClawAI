/* eslint-disable security/detect-non-literal-fs-filename -- files inside a temporary folder this test makes. */
import { appendFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createFileTailer } from '../../nginx/log-tail-reader';
import { MAX_LINE_CHARS } from '../line-splitter';
import { tailFile, type TailHandle } from '../tail-file';

describe('following a log file', () => {
  let dir: string;
  let filePath: string;
  const handles: TailHandle[] = [];

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'claw-watchdog-follow-'));
    filePath = join(dir, 'access.log');
  });

  afterEach(() => {
    for (const handle of handles.splice(0)) handle.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  async function tail(lines: string[], errors: unknown[] = []): Promise<void> {
    handles.push(
      await tailFile({
        filePath,
        pollMs: 20,
        onLine: (line) => lines.push(line),
        onError: (error) => errors.push(error),
      }),
    );
  }

  const until = (lines: string[], count: number): Promise<void> =>
    vi.waitFor(() => expect(lines.length).toBeGreaterThanOrEqual(count), {
      timeout: 5_000,
      interval: 20,
    });

  it('moves to the new file after a rename, taking the lines written to the old one first', async () => {
    writeFileSync(filePath, '');
    const lines: string[] = [];
    await tail(lines);
    appendFileSync(filePath, 'before\n');
    await until(lines, 1);

    renameSync(filePath, `${filePath}.1`);
    writeFileSync(filePath, '');
    // nginx keeps writing to the renamed file until it is told to reopen.
    appendFileSync(`${filePath}.1`, 'late\n');
    await until(lines, 2);
    appendFileSync(filePath, 'after-reopen\n');
    await until(lines, 3);
    appendFileSync(filePath, 'still-reading\n');
    await until(lines, 4);

    expect(lines).toEqual(['before', 'late', 'after-reopen', 'still-reading']);
  });

  it('reads a file that did not exist at start, from its first line, and warns once', async () => {
    const lines: string[] = [];
    const errors: unknown[] = [];
    await tail(lines, errors);
    await new Promise((resolve) => setTimeout(resolve, 100));
    writeFileSync(filePath, 'first\nsecond\n');
    await until(lines, 2);

    expect(lines).toEqual(['first', 'second']);
    expect(errors).toHaveLength(1);
  });

  it('reports a directory in the place of the log once', async () => {
    mkdirSync(filePath);
    const errors: unknown[] = [];
    await tail([], errors);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(errors).toHaveLength(1);
  });

  it('takes a large backlog in bounded pieces without losing a line', async () => {
    const line = `${'x'.repeat(999)}\n`;
    writeFileSync(filePath, '');
    const tailer = createFileTailer(filePath);
    await tailer.readNewLines();
    appendFileSync(filePath, line.repeat(12_000));

    let total = 0;
    let batches = 0;
    do {
      const lines = await tailer.readNewLines();
      expect(lines.length).toBeLessThan(4_300);
      total += lines.length;
      batches += 1;
    } while (tailer.hasMore?.() === true);
    await tailer.close?.();

    expect(total).toBe(12_000);
    expect(batches).toBeGreaterThanOrEqual(3);
  });

  it('cuts an endless line and carries on with the next one', async () => {
    writeFileSync(filePath, `${'y'.repeat(MAX_LINE_CHARS * 3)}\nnext\n`);
    const tailer = createFileTailer(filePath, { fromEnd: false });
    const lines = await tailer.readNewLines();
    await tailer.close?.();

    expect(lines.map((entry) => entry.length)).toEqual([MAX_LINE_CHARS, 4]);
  });

  it('keeps reading when handling one line throws', async () => {
    writeFileSync(filePath, '');
    const lines: string[] = [];
    handles.push(
      await tailFile({
        filePath,
        pollMs: 20,
        onLine: (line) => {
          if (line === 'bad') throw new Error('detector broke');
          lines.push(line);
        },
      }),
    );
    appendFileSync(filePath, 'bad\ngood\n');
    await until(lines, 1);
    expect(lines).toEqual(['good']);
  });
});
