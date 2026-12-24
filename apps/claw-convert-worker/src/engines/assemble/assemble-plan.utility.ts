import type { AssembleShape } from '@claw/shared-convert';

import { WIDE_RATIO } from './assemble.constants';
import type { Frame } from './assemble.types';

function even(value: number): number {
  return 2 * Math.round(value / 2);
}

/** `height` is the short side, so 9:16 at 720 is 720 wide and 1280 high. Both sides are even. */
export function frameOf(shape: AssembleShape, height: number): Frame {
  if (shape === '1:1') {
    return { width: height, height };
  }
  const long = even(height * WIDE_RATIO);
  return shape === '16:9' ? { width: long, height } : { width: height, height: long };
}

/** Seconds as ffmpeg takes them: a plain number with millisecond precision. */
export function secondsArg(value: number): string {
  return value.toFixed(3);
}

/** A fade never takes more than half of a clip, or the clip would never be seen whole. */
export function fadeOf(fadeMs: number, seconds: number): number {
  return Math.min(fadeMs / 1000, seconds / 2);
}
