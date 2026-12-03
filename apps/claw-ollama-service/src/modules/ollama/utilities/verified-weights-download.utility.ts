import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { readdir, rm, stat, statfs } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform, type TransformCallback } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { pinnedFetch } from '@claw/shared-utilities';
import { InsufficientDiskSpaceException } from '../../../common/errors';
import {
  COMFYUI_DISK_SPACE_MARGIN_BYTES,
  COMFYUI_DOWNLOAD_IDLE_TIMEOUT_MS,
  COMFYUI_DOWNLOAD_MAX_REDIRECTS,
  COMFYUI_DOWNLOAD_SIZE_TOLERANCE_BYTES,
  COMFYUI_PARTIAL_SUFFIX,
  COMFYUI_REDIRECT_STATUSES,
  COMFYUI_SHA256_PATTERN,
} from '../constants/comfyui.constants';
import { isComfyUIDownloadUrlAllowed } from '../constants/comfyui-downloads.constants';
import type { ComfyUIDownloadDescriptor } from '../types/comfyui.types';

/**
 * Fail closed BEFORE any request: an entry with no verified SHA-256 or no size is never
 * installed (ADR-261). `descriptor.url` is not echoed: a redirect URL carries a signature.
 */
export function assertDescriptorIsPinned(descriptor: ComfyUIDownloadDescriptor): void {
  const hasHash = COMFYUI_SHA256_PATTERN.test(descriptor.sha256);
  const hasSize = Number.isSafeInteger(descriptor.sizeBytes) && descriptor.sizeBytes > 0;
  if (!hasHash || !hasSize) {
    throw new Error(
      `ComfyUI weight ${descriptor.filename} has no pinned sha256 and size — refusing to install it`,
    );
  }
}

/**
 * Refuse a download the volume cannot hold, before any request is made: free space (what an
 * unprivileged writer can use) must cover the pinned size plus a margin. Fails closed: when the
 * free space cannot be read, the download is refused too.
 */
export async function assertEnoughFreeDiskSpace(dir: string, sizeBytes: number): Promise<void> {
  const required = sizeBytes + COMFYUI_DISK_SPACE_MARGIN_BYTES;
  let free = 0;
  try {
    const stats = await statfs(dir);
    free = Number(stats.bavail) * Number(stats.bsize);
  } catch {
    free = 0;
  }
  if (!(free >= required)) {
    throw new InsufficientDiskSpaceException(required, free);
  }
}

/**
 * Delete `<filename>.<anything>.partial` files older than `maxAgeMs` in `dir`: what a crashed
 * download left behind. Only this target's own prefix is touched, and a recent partial file (a
 * download that may still be running) is kept. Best effort: a failure here never blocks the pull.
 * Returns the number of files removed.
 */
export async function sweepStalePartialFiles(
  dir: string,
  filename: string,
  maxAgeMs: number,
  nowMs: number = Date.now(),
): Promise<number> {
  let removed = 0;
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- `<models dir>/<registry subdirectory>`, never user input
    const entries = await readdir(dir);
    for (const entry of entries) {
      if (!entry.startsWith(`${filename}.`) || !entry.endsWith(COMFYUI_PARTIAL_SUFFIX)) {
        continue;
      }
      const path = join(dir, entry);
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- a name listed from the directory above
      const stats = await stat(path);
      if (stats.isFile() && nowMs - stats.mtimeMs > maxAgeMs) {
        await rm(path, { force: true });
        removed += 1;
      }
    }
  } catch {
    // best effort
  }
  return removed;
}

/**
 * GET the weights, following redirects BY HAND so every hop (the first URL included) is checked
 * against the Hugging Face host rule before it is called, with a bounded number of hops. Each hop
 * goes through `pinnedFetch` (ADR-245): the redirect target is supplied by a response, so its
 * address is resolved once, checked and pinned. Only host names are logged by callers, never a URL.
 */
export async function fetchWeightsFollowingAllowedRedirects(
  firstUrl: string,
  signal: AbortSignal,
): Promise<Response> {
  let current = new URL(firstUrl);
  for (let hop = 0; ; hop += 1) {
    if (!isComfyUIDownloadUrlAllowed(current)) {
      throw new Error(`ComfyUI download refused: ${current.host} is not an allowed host`);
    }
    const response = await pinnedFetch(
      current,
      { redirect: 'manual', signal, headers: { 'accept-encoding': 'identity' } },
      { idleTimeoutMs: COMFYUI_DOWNLOAD_IDLE_TIMEOUT_MS },
    );
    if (!COMFYUI_REDIRECT_STATUSES.has(response.status)) {
      return response;
    }
    await response.body?.cancel();
    const location = response.headers.get('location');
    if (location === null) {
      throw new Error(`ComfyUI download refused: ${current.host} redirected with no location`);
    }
    if (hop >= COMFYUI_DOWNLOAD_MAX_REDIRECTS) {
      throw new Error(`ComfyUI download refused: too many redirects (${String(hop)})`);
    }
    current = new URL(location, current);
  }
}

/**
 * Stream the body to `tempPath` through a SHA-256 and a byte counter. The file is kept only when
 * the digest and the size equal the pinned ones; on any failure (mismatch, a body longer than the
 * pinned size plus the tolerance, a network error) the partial file is deleted and the error is
 * thrown. Nothing is installed here: the caller renames a verified file into place.
 */
export async function streamVerifiedToFile(
  body: ReadableStream<Uint8Array>,
  tempPath: string,
  expected: Pick<ComfyUIDownloadDescriptor, 'sha256' | 'sizeBytes'>,
): Promise<number> {
  const hash = createHash('sha256');
  const limit = expected.sizeBytes + COMFYUI_DOWNLOAD_SIZE_TOLERANCE_BYTES;
  let received = 0;
  const meter = new Transform({
    transform(chunk: Uint8Array, _encoding: BufferEncoding, done: TransformCallback): void {
      received += chunk.length;
      if (received > limit) {
        done(
          new Error(
            `ComfyUI download is larger than the pinned size (${String(expected.sizeBytes)} bytes)`,
          ),
        );
        return;
      }
      hash.update(chunk);
      done(null, chunk);
    },
  });
  try {
    // `fetch`'s ReadableStream (lib.dom) and node:stream/web's are structurally identical but
    // TypeScript treats them as distinct types. The cast elides no runtime check.
    await pipeline(
      Readable.fromWeb(body as NodeReadableStream<Uint8Array>),
      meter,
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- `<models dir>/<registry filename>.partial`, never user input
      createWriteStream(tempPath),
    );
    if (received !== expected.sizeBytes) {
      throw new Error(
        `ComfyUI download size mismatch: got ${String(received)} bytes, pinned ${String(expected.sizeBytes)}`,
      );
    }
    if (hash.digest('hex') !== expected.sha256) {
      throw new Error('ComfyUI download sha256 mismatch — file refused and removed');
    }
  } catch (error: unknown) {
    await rm(tempPath, { force: true });
    throw error;
  }
  return received;
}
