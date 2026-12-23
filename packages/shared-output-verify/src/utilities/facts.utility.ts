import { VerifyCheck } from '../verify-check.enum';
import { failed } from '../verify-failure.error';
import type { OutputFacts } from '../verify.types';

/** A structure that does not add up. Reading past the end of the file (RangeError) means the same. */
export function assertIntact(isIntact: boolean): asserts isIntact {
  if (!isIntact) {
    throw failed(VerifyCheck.CORRUPT);
  }
}

export function assertType(isRight: boolean): asserts isRight {
  if (!isRight) {
    throw failed(VerifyCheck.TYPE_MISMATCH);
  }
}

export function assertHolds(isFilled: boolean): asserts isFilled {
  if (!isFilled) {
    throw failed(VerifyCheck.EMPTY);
  }
}

export function pictureFacts(width: number, height: number): OutputFacts {
  assertIntact(width > 0 && height > 0);
  return { text: '', hasVisual: true, width, height };
}

/** Sound or video that plays for some time. */
export function mediaFacts(seconds: number, size?: { width: number; height: number }): OutputFacts {
  assertHolds(Number.isFinite(seconds) && seconds > 0);
  return { text: '', hasVisual: true, durationMs: Math.ceil(seconds * 1000), ...size };
}
