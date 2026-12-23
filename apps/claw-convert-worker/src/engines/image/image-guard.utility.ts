import { FileErrorCode } from '@claw/shared-types';

import { ImageFailure } from './image-failure';

export function overLimit(limit: string, got: number): ImageFailure {
  return new ImageFailure(FileErrorCode.LIMIT_EXCEEDED, { limit, got });
}

export function ensureWithin(limit: string, got: number, max: number): void {
  if (got > max) {
    throw overLimit(limit, got);
  }
}

export function ensureEnabled(enabled: boolean): void {
  if (!enabled) {
    throw new ImageFailure(FileErrorCode.ENGINE_UNAVAILABLE);
  }
}

export function ensureRunning(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new ImageFailure(FileErrorCode.TIMEOUT);
  }
}

export function ensureVerified(ok: boolean, check: string): void {
  if (!ok) {
    throw new ImageFailure(FileErrorCode.VERIFY_FAILED, { check });
  }
}
