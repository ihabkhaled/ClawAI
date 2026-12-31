import { ANSWER_PICTURE_NAME_MAX_CHARS } from '@/constants/answer-pictures.constants';
import { AnswerPicturesState } from '@/enums/answer-pictures-state.enum';
import type { AnswerPicture, AnswerPicturesResponse } from '@/types/answer-pictures.types';

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function isPicture(value: unknown): value is AnswerPicture {
  const { fileId, title, url, width, height } = asRecord(value);
  return (
    [fileId, title, url].every((text) => typeof text === 'string') &&
    typeof width === 'number' &&
    typeof height === 'number'
  );
}

/** The finished result stored on the message (`metadata.answerPictures`); null while there is none. */
export function readStoredPictures(metadata: unknown): AnswerPicturesResponse | null {
  const { state, items } = asRecord(asRecord(metadata)['answerPictures']);
  if (state === AnswerPicturesState.NONE) {
    return { state, items: [] };
  }
  return state === AnswerPicturesState.READY
    ? { state, items: (Array.isArray(items) ? items : []).filter(isPicture) }
    : null;
}

/** True when our own web step opened pages for this answer: only those pages can give a picture. */
export function hasWebSources(metadata: unknown): boolean {
  const { citations, researchTranscript } = asRecord(metadata);
  return [citations, asRecord(researchTranscript)['sources']].some(
    (list) => Array.isArray(list) && list.length > 0,
  );
}

export function isWithinWindow(createdAt: string, windowMinutes: number, now: number): boolean {
  return now - Date.parse(createdAt) <= windowMinutes * 60_000;
}

/** The site a reader recognises: the host without `www.`. */
export function pictureSite(url: string): string {
  return URL.canParse(url) ? new URL(url).hostname.replace(/^www\./u, '') : '';
}

/** A file name from the page title: letters and digits of any script, always `.jpg`. */
export function pictureFilename(title: string, site: string): string {
  const name = [...title.replaceAll(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()]
    .slice(0, ANSWER_PICTURE_NAME_MAX_CHARS)
    .join('')
    .trim();
  return `${name === '' ? site || 'picture' : name}.jpg`;
}
