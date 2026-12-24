import { createWriteStream } from 'node:fs';
import { type Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { HttpStatus } from '@nestjs/common';
import { BusinessException } from '../../../common/errors/business.exception';
import {
  SCAN_PAYLOAD_TOO_LARGE_ERROR_CODE,
  SCAN_STREAM_INVALID_REQUEST_ERROR_CODE,
  SCAN_STREAM_SIZE_MISMATCH_ERROR_CODE,
} from '../constants/scan-stream.constants';
import type { StagedBodyOptions } from '../types/generated-video-stream.types';

/**
 * Writes a request body to `target` as it arrives, never holding more than one chunk. The body must be exactly
 * `declaredBytes`: a longer one stops at the first byte over (413), a shorter one is 400, and a sender that goes
 * quiet for `idleMs` or leaves, or `signal` aborting, ends it (400). `target` is created, never replaced (mode 0600).
 */
export async function stageBody(
  source: Readable,
  target: string,
  options: StagedBodyOptions,
): Promise<void> {
  let received = 0;
  let idle: NodeJS.Timeout | undefined;
  const stalled = new AbortController();
  const armIdle = (): void => {
    clearTimeout(idle);
    idle = setTimeout(() => {
      stalled.abort();
    }, options.idleMs);
  };
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, done): void {
      received += chunk.length;
      armIdle();
      if (received > options.declaredBytes) {
        done(
          new BusinessException(
            'The body is longer than the size it declared',
            SCAN_PAYLOAD_TOO_LARGE_ERROR_CODE,
            HttpStatus.PAYLOAD_TOO_LARGE,
          ),
        );
        return;
      }
      done(null, chunk);
    },
  });
  armIdle();
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a fresh name inside this request's private temp folder
    const staged = createWriteStream(target, { flags: 'wx', mode: 0o600 });
    await pipeline(source, counter, staged, {
      signal: AbortSignal.any([options.signal, stalled.signal]),
    });
  } catch (error: unknown) {
    throw error instanceof BusinessException
      ? error
      : new BusinessException(
          'The upload ended before the whole body arrived',
          SCAN_STREAM_INVALID_REQUEST_ERROR_CODE,
          HttpStatus.BAD_REQUEST,
        );
  } finally {
    clearTimeout(idle);
  }
  if (received !== options.declaredBytes) {
    throw new BusinessException(
      'The body is shorter than the size it declared',
      SCAN_STREAM_SIZE_MISMATCH_ERROR_CODE,
      HttpStatus.BAD_REQUEST,
    );
  }
}
