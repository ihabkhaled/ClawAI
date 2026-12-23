import { FileFormat } from '@claw/shared-types';

/** The pictures sharp opens. BMP and ICO are proved by their signature alone. */
export const DECODED_IMAGES: ReadonlySet<FileFormat> = new Set([
  FileFormat.PNG,
  FileFormat.JPG,
  FileFormat.WEBP,
  FileFormat.GIF,
  FileFormat.TIFF,
]);

const LEGACY_OFFICE_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

/** Formats an upload never declares, so the upload check knows no signature for them. */
export const OWN_SIGNATURES: ReadonlyMap<FileFormat, Buffer> = new Map([
  [FileFormat.ICO, Buffer.from([0, 0, 1, 0])],
  [FileFormat.DOC, LEGACY_OFFICE_SIGNATURE],
  [FileFormat.XLS, LEGACY_OFFICE_SIGNATURE],
  [FileFormat.PPT, LEGACY_OFFICE_SIGNATURE],
]);

/** A cleaned drawing runs nothing: no script, no event handler, no foreign page inside. */
export const ACTIVE_SVG = /<script\b|<foreignObject\b|\son[a-z]+\s*=|javascript:/iu;
