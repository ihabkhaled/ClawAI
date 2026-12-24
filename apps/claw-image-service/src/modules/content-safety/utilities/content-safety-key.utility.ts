import { createHash } from 'node:crypto';

import { CONTENT_QUESTIONS_VERSION } from '../constants/content-safety.constants';
import type { ContentSafetyPicture } from '../types/content-safety.types';

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/**
 * The cache key of one request: the questions' version, the model, the cut-off and a hash of every word and
 * picture, in order. Only hashes are kept, never the text itself, and the user is not part of the key: the verdict
 * is about the content.
 */
export function contentSafetyKey(
  texts: readonly string[],
  pictures: readonly ContentSafetyPicture[],
  model: string,
  refuseAtPercent: number,
): string {
  return sha256(
    JSON.stringify([
      CONTENT_QUESTIONS_VERSION,
      model,
      refuseAtPercent,
      texts.map((text) => sha256(text.trim())),
      pictures.map((picture) => sha256(picture.base64)),
    ]),
  );
}
