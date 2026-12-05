/**
 * The default `OffsiteArchiver` (local filesystem) is only a stopgap for
 * dev/test — see the class doc comment — but it still has to honor the
 * contract every real implementation must: confirm the write before
 * resolving, and never report success for fewer records than were handed in.
 */
import { gunzipSync } from 'node:zlib';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LocalFilesystemOffsiteArchiver } from '../offsite-archiver';
import type { RetainedRecord } from '../types';

describe('LocalFilesystemOffsiteArchiver', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'watchdog-offsite-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('writes every record as a gzip-compressed JSONL batch and confirms the count', async () => {
    const archiver = new LocalFilesystemOffsiteArchiver(dir);
    const records: RetainedRecord[] = [
      { id: 'a', occurredAt: new Date('2026-01-01T00:00:00.000Z'), severity: 'suspicious' },
      { id: 'b', occurredAt: new Date('2026-01-02T00:00:00.000Z'), severity: 'confirmed-threat' },
    ];

    const result = await archiver.archiveBatch('watchdog_events', records);

    expect(result.recordCount).toBe(2);
    expect(result.checksum).toMatch(/^[0-9a-f]{64}$/);

    // `result.location` is the path this same test just had the archiver write, under the
    // test's own `mkdtemp` directory — never a user/network path.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    const compressed = await readFile(result.location);
    const jsonl = gunzipSync(compressed).toString('utf8').trim().split('\n');
    expect(jsonl).toHaveLength(2);
    const [firstLine, secondLine] = jsonl;
    if (!firstLine || !secondLine) {
      throw new Error('expected two JSONL lines');
    }
    expect(JSON.parse(firstLine)).toMatchObject({ id: 'a', severity: 'suspicious' });
    expect(JSON.parse(secondLine)).toMatchObject({ id: 'b', severity: 'confirmed-threat' });
  });

  it('refuses to archive an empty batch rather than writing a vacuous confirmation', async () => {
    const archiver = new LocalFilesystemOffsiteArchiver(dir);
    await expect(archiver.archiveBatch('watchdog_actions', [])).rejects.toThrow(/empty batch/);
  });

  it('never overwrites an existing archive file for a repeated (collection, timestamp, checksum)', async () => {
    const archiver = new LocalFilesystemOffsiteArchiver(dir);
    const records: RetainedRecord[] = [
      { id: 'dup', occurredAt: new Date('2026-01-01T00:00:00.000Z') },
    ];

    // Same identical batch means the same checksum; pinning Date.now()
    // forces the filename the archiver would pick to collide on the second
    // call, exercising the 'wx' (create-only) write flag.
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    try {
      await archiver.archiveBatch('watchdog_findings', records);
      await expect(archiver.archiveBatch('watchdog_findings', records)).rejects.toThrow();
    } finally {
      nowSpy.mockRestore();
    }
  });
});
