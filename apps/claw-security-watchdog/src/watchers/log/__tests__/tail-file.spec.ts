import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync, appendFileSync, truncateSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tailFile } from '../tail-file';

describe('tailFile', () => {
  let dir: string;
  let filePath: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'claw-watchdog-tail-'));
    filePath = join(dir, 'app.log');
    // `filePath` is always this test's own `mkdtempSync` fixture file, never user/network input.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    writeFileSync(filePath, '');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('delivers lines appended after the tail starts', async () => {
    const lines: string[] = [];
    const handle = await tailFile({ filePath, onLine: (line) => lines.push(line) });

    try {
      // `filePath` is always this test's own `mkdtempSync` fixture file, never user/network input.
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      appendFileSync(filePath, 'first line\nsecond line\n');
      await vi.waitFor(
        () => {
          if (lines.length < 2) throw new Error('not yet');
        },
        { timeout: 5_000, interval: 50 },
      );
      expect(lines).toEqual(['first line', 'second line']);
    } finally {
      handle.stop();
    }
  });

  it('calls onTruncate when the file shrinks between reads', async () => {
    // `filePath` is always this test's own `mkdtempSync` fixture file, never user/network input.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    writeFileSync(filePath, 'a'.repeat(1_000));
    const truncations: Array<[number, number]> = [];
    const handle = await tailFile({
      filePath,
      fromEnd: true,
      onLine: () => {},
      onTruncate: (previousSize, newSize) => truncations.push([previousSize, newSize]),
    });

    try {
      // `filePath` is always this test's own `mkdtempSync` fixture file, never user/network input.
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      truncateSync(filePath, 10);
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      appendFileSync(filePath, '\n'); // force a `change` event after the shrink
      await vi.waitFor(
        () => {
          if (truncations.length < 1) throw new Error('not yet');
        },
        { timeout: 5_000, interval: 50 },
      );
      const [firstTruncation] = truncations;
      if (!firstTruncation) throw new Error('expected a truncation to have been recorded');
      expect(firstTruncation[0]).toBe(1_000);
      expect(firstTruncation[1]).toBeLessThanOrEqual(11);
    } finally {
      handle.stop();
    }
  });
});
