import { HttpStatus } from '@nestjs/common';

import { VIDEO_REQUEST_REFUSAL_CODES } from '../constants/video-generation.constants';

/**
 * True when image-service refused (the answer is a sentence and a code) the length, shape or size in words (HTTP 400 with one of the
 * refusal codes). Those sentences are meant for the user, so the chat shows them as the answer.
 */
export function isVideoRequestRefusal(
  status: number,
  data: unknown,
): data is { code: string; message: string } {
  if (status !== Number(HttpStatus.BAD_REQUEST) || typeof data !== 'object' || data === null) {
    return false;
  }
  const body = data as { code?: unknown; message?: unknown };
  return (
    typeof body.code === 'string' &&
    typeof body.message === 'string' &&
    VIDEO_REQUEST_REFUSAL_CODES.includes(body.code)
  );
}
