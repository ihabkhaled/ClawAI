import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import path from 'node:path';
import { type Readable, Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { crc32 } from 'node:zlib';

import { RATIO_CHECK_FLOOR_BYTES } from './archive.constants';
import { overLimit } from './archive.error';
import type { ReadContext, StagedEntry } from './archive.types';

export function countEntry(context: ReadContext): void {
  context.signal.throwIfAborted();
  context.totals.entries += 1;
  const { maxEntries } = context.limits;
  if (context.totals.entries > maxEntries) {
    throw overLimit('entries', context.totals.entries, maxEntries);
  }
}

export function tooManyBytes(got: number, context: ReadContext): Error {
  return overLimit('unpackedBytes', got, context.limits.maxOutputBytes);
}

/** Passes bytes on until `cap`, so a lying or recursive archive stops early. */
export function capped(
  cap: number,
  context: ReadContext,
  onChunk?: (chunk: Buffer) => void,
): Transform {
  let seen = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      seen += chunk.length;
      if (seen > cap) {
        done(tooManyBytes(seen, context));
        return;
      }
      onChunk?.(chunk);
      done(null, chunk);
    },
  });
}

export function assertRatio(unpacked: number, packed: number, context: ReadContext): void {
  const ratio = unpacked / Math.max(1, packed);
  if (unpacked > RATIO_CHECK_FLOOR_BYTES && ratio > context.maxCompressionRatio) {
    throw overLimit('compressionRatio', Math.round(ratio), context.maxCompressionRatio);
  }
}

/** Writes one entry to a worker-named file, hashing it and counting it against the job's total. */
export async function stageEntry(
  source: Readable,
  index: number,
  context: ReadContext,
): Promise<StagedEntry> {
  const target = path.join(context.stagingDir, `e${String(index)}`);
  const hash = createHash('sha256');
  let size = 0;
  let crc = 0;
  const room = context.limits.maxOutputBytes - context.totals.bytes;
  const count = capped(room, context, (chunk) => {
    size += chunk.length;
    crc = crc32(chunk, crc);
    hash.update(chunk);
  });
  const nowhere = new Writable({
    write: (_chunk, _encoding, next) => {
      next();
    },
  });
  const sink = context.keep ? createWriteStream(target) : nowhere;
  await pipeline(source, count, sink, { signal: context.signal });
  context.totals.bytes += size;
  return { sha256: hash.digest('hex'), size, crc, ...(context.keep && { path: target }) };
}
