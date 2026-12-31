import { FileFormat } from '@claw/shared-types';

// Picture cards (ADR-359): the small copy of a picture from a cited web page. The limits an admin tunes
// are the `file.webPictures.*` settings.

/** What the bytes may be, by their own signature. SVG is a document that can hold script: never here. */
export const WEB_PICTURE_FORMATS: ReadonlyMap<string, FileFormat> = new Map([
  ['image/jpeg', FileFormat.JPG],
  ['image/png', FileFormat.PNG],
  ['image/webp', FileFormat.WEBP],
  ['image/gif', FileFormat.GIF],
]);

export const WEB_PICTURE_MIME_TYPE = 'image/jpeg';
export const WEB_PICTURE_FILENAME = 'web-picture.jpg';
export const WEB_PICTURE_STAGING_PREFIX = 'claw-web-picture-';

// invariant(wire): the largest copy handed over, equal to chat-service's INTERNAL_GENERATE_MAX_IMAGE_BYTES:
// the model that checks a picture takes no bigger one.
export const WEB_PICTURE_MAX_COPY_BYTES = 300 * 1024;
// invariant(wire): the longest picture address accepted, as research-service stores it.
export const WEB_PICTURE_MAX_URL_CHARS = 2_048;
// invariant(unit): milliseconds in one day.
export const WEB_PICTURE_MS_PER_DAY = 86_400_000;
