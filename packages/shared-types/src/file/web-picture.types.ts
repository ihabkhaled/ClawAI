import type { WebPictureMiss } from './web-picture-miss.enum';

/**
 * `POST internal/files/read-web-picture` (ADR-359): a scanned, re-encoded JPEG copy of a picture on the
 * web, or why there is none. Nothing is stored; the caller decides whether the copy may be shown first.
 */
export type WebPictureRead =
  | { ok: true; base64: string; width: number; height: number; finalUrl?: string }
  | { ok: false; miss: WebPictureMiss };
