import { createHash } from 'node:crypto';
import { constants, createReadStream, createWriteStream } from 'node:fs';
import {
  lstat,
  mkdir,
  open,
  readdir,
  realpath,
  rename,
  rm,
  statfs,
  unlink,
} from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { Injectable } from '@nestjs/common';

import type { HighlightFileDigest } from '../../contracts/types/highlight-media.types';
import {
  HIGHLIGHT_DIRECTORY_MODE,
  HIGHLIGHT_WALK_MAX_DEPTH,
  HIGHLIGHT_WALK_MAX_ENTRIES,
} from '../constants/highlight-media.constants';
import { isMissingPathError } from '../utilities/highlight-media-path.utility';

/**
 * The only file-system access of the media package. Its callers pass paths built by the media path
 * utility (volume root, fixed area, validated id, fixed names). Links are never followed.
 */
@Injectable()
export class HighlightMediaFilesAdapter {
  /** Creates the folder; false when the path is then not a real directory (a link, a file). */
  async ensureDirectory(path: string): Promise<boolean> {
    await mkdir(path, { recursive: true, mode: HIGHLIGHT_DIRECTORY_MODE });
    return this.isRealDirectory(path);
  }

  async isRealDirectory(path: string): Promise<boolean> {
    const stats = await this.stats(path);
    return stats?.isDirectory() === true;
  }

  /** The size of a regular file; null for anything else, a link included. */
  async fileBytes(path: string): Promise<bigint | null> {
    const stats = await this.stats(path);
    return stats?.isFile() === true ? BigInt(stats.size) : null;
  }

  /** True when `path`, with every link resolved, still lies under `root`. */
  async resolvesInside(root: string, path: string): Promise<boolean> {
    try {
      const [base, target] = await Promise.all([realpath(root), realpath(path)]);
      return target.startsWith(`${base}${sep}`);
    } catch {
      return false;
    }
  }

  /** Names of the entries of a folder; empty when there is none. */
  async listNames(path: string): Promise<string[]> {
    if (!(await this.isRealDirectory(path))) return [];
    const names = await readdir(path);
    return names.slice(0, HIGHLIGHT_WALK_MAX_ENTRIES);
  }

  /** The first `maxBytes` of a regular file; null when there is none. */
  async readHead(path: string, maxBytes: number): Promise<string | null> {
    if ((await this.fileBytes(path)) === null) return null;
    const chunks: Buffer[] = [];
    for await (const chunk of createReadStream(path, { end: maxBytes - 1 })) {
      chunks.push(chunk as Buffer);
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  rename(from: string, to: string): Promise<void> {
    return rename(from, to);
  }

  /** Removes a file or a link; a missing one is done. */
  async removeFile(path: string): Promise<void> {
    try {
      await unlink(path);
    } catch (error: unknown) {
      if (!isMissingPathError(error)) throw error;
    }
  }

  /** Removes a folder and what is in it; a link is unlinked, never walked. Missing is done. */
  async removeTree(path: string): Promise<void> {
    const stats = await this.stats(path);
    if (stats === null) return;
    if (!stats.isDirectory()) {
      await this.removeFile(path);
      return;
    }
    // rm unlinks a link inside the tree; it never walks into its target.
    await rm(path, { recursive: true, force: true });
  }

  /** Bytes of the regular files under a folder (bounded walk; files that vanish count as 0). */
  async directoryBytes(path: string): Promise<bigint> {
    const pending = [{ path, depth: 0 }];
    let total = 0n;
    let seen = 0;
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
      for (const name of await this.listNames(next.path).catch(() => [])) {
        seen += 1;
        if (seen > HIGHLIGHT_WALK_MAX_ENTRIES) return total;
        const child = join(next.path, name);
        const stats = await this.stats(child).catch(() => null);
        if (stats?.isFile() === true) total += BigInt(stats.size);
        else if (stats?.isDirectory() === true && next.depth < HIGHLIGHT_WALK_MAX_DEPTH) {
          pending.push({ path: child, depth: next.depth + 1 });
        }
      }
    }
    return total;
  }

  /** Free bytes of the volume holding `path` (or its nearest existing parent); null if unknown. */
  async freeBytes(path: string): Promise<bigint | null> {
    let current = path;
    for (;;) {
      try {
        const volume = await statfs(current, { bigint: true });
        return volume.bavail * volume.bsize;
      } catch (error: unknown) {
        const parent = dirname(current);
        if (!isMissingPathError(error) || parent === current) return null;
        current = parent;
      }
    }
  }

  /** Size and sha256, streamed. */
  async digest(path: string): Promise<HighlightFileDigest> {
    const hash = createHash('sha256');
    let bytes = 0n;
    for await (const chunk of createReadStream(path)) {
      const data = chunk as Buffer;
      bytes += BigInt(data.length);
      hash.update(data);
    }
    return { bytes, sha256: hash.digest('hex') };
  }

  /**
   * Copies a regular file (a link is refused: the source is opened without following one) into
   * `target`, which must not exist, hashing it on the way. Stops past `maxBytes`. The partial target
   * is the caller's to remove on a failure. `onBytes` gets the running total.
   */
  async copyWithDigest(request: {
    source: string;
    target: string;
    maxBytes: bigint;
    signal: AbortSignal;
    onBytes: (bytes: bigint) => void;
  }): Promise<HighlightFileDigest> {
    const hash = createHash('sha256');
    let bytes = 0n;
    const handle = await open(request.source, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const counter = new Transform({
        transform(chunk: Buffer, _encoding, done): void {
          bytes += BigInt(chunk.length);
          if (bytes > request.maxBytes) {
            done(new Error('HIGHLIGHT_COPY_TOO_LARGE'));
            return;
          }
          hash.update(chunk);
          request.onBytes(bytes);
          done(null, chunk);
        },
      });
      await pipeline(
        handle.createReadStream({ autoClose: false }),
        counter,
        createWriteStream(request.target, { flags: 'wx', mode: 0o640 }),
        { signal: request.signal },
      );
    } finally {
      await handle.close();
    }
    return { bytes, sha256: hash.digest('hex') };
  }

  private async stats(path: string): Promise<Awaited<ReturnType<typeof lstat>> | null> {
    try {
      return await lstat(path);
    } catch (error: unknown) {
      if (isMissingPathError(error)) return null;
      throw error;
    }
  }
}
