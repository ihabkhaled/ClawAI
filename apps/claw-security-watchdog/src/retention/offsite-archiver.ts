import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

import type { ArchiveResult, OffsiteArchiver, RetainedRecord, WatchdogCollection } from './types';

/**
 * Default `OffsiteArchiver`: writes a gzip-compressed, append-only JSONL
 * batch file to a local directory.
 *
 * This is NOT an offsite copy. It exists so the retention job has a safe,
 * dependency-free default for dev/test and as a documented stopgap — see
 * `docs/08-runtime-devops/security-watchdog-infra.md`. **Production must
 * either point `WATCHDOG_OFFSITE_ARCHIVE_PATH` at a path that is itself
 * synced off this host (a mounted bucket, an rsync target, a second host)
 * or supply a real `OffsiteArchiver` implementation (S3/GCS/Backblaze/...)
 * that satisfies this same interface.**
 *
 * "Append-only" here means each batch is written to its own new file and
 * never rewritten: a name collision (same collection, same millisecond) is
 * treated as a failure rather than silently overwritten, and nothing in this
 * class ever opens a file for anything but a fresh create.
 */
export class LocalFilesystemOffsiteArchiver implements OffsiteArchiver {
  constructor(private readonly basePath: string) {}

  async archiveBatch(
    collection: WatchdogCollection,
    records: RetainedRecord[],
  ): Promise<ArchiveResult> {
    if (records.length === 0) {
      throw new Error('refusing to archive an empty batch');
    }

    const dir = path.join(this.basePath, collection);
    // `this.basePath` comes from `WATCHDOG_OFFSITE_ARCHIVE_PATH` (config.ts, a dedicated env-var
    // reader) and `collection` is the closed `WatchdogCollection` union — never a user/network
    // path.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    await mkdir(dir, { recursive: true });

    const jsonl = `${records.map((record) => JSON.stringify(record)).join('\n')}\n`;
    const checksum = createHash('sha256').update(jsonl).digest('hex');
    const compressed = gzipSync(Buffer.from(jsonl, 'utf8'));

    const fileName = `${collection}-${Date.now()}-${checksum.slice(0, 12)}.jsonl.gz`;
    const location = path.join(dir, fileName);

    // `location` is built above from the same config-derived `basePath`/`collection`, plus a
    // locally-computed timestamp/checksum — never a user/network path.
    // 'wx': create, fail if it already exists. Never overwrite a prior archive.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    await writeFile(location, compressed, { flag: 'wx' });

    return { location, recordCount: records.length, checksum };
  }
}
