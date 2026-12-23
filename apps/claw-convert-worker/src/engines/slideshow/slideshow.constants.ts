import { FileFormat, FileOpType, FileResizeFit } from '@claw/shared-types';

/** Picture inputs, with the `file-type` name their first bytes must give. */
export const PICTURE_TYPES: ReadonlyMap<FileFormat, string> = new Map([
  [FileFormat.PNG, 'png'],
  [FileFormat.JPG, 'jpg'],
  [FileFormat.WEBP, 'webp'],
  [FileFormat.TIFF, 'tif'],
]);

export const SOUND_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.MP3,
  FileFormat.WAV,
  FileFormat.M4A,
  FileFormat.OGG,
  FileFormat.OPUS,
  FileFormat.FLAC,
]);

export const SLIDESHOW_OPS: ReadonlySet<FileOpType> = new Set([
  FileOpType.MERGE,
  FileOpType.TRIM,
  FileOpType.RESIZE,
  FileOpType.METADATA,
]);

export const SHARP_FIT: ReadonlyMap<FileResizeFit, 'contain' | 'cover' | 'fill'> = new Map([
  [FileResizeFit.CONTAIN, 'contain'],
  [FileResizeFit.COVER, 'cover'],
  [FileResizeFit.STRETCH, 'fill'],
]);

export const BACKGROUND = '#000000';
// invariant(math): a video narrower than this is not watchable
export const MIN_SIDE = 144;
// invariant(math): EXIF orientations from 5 up swap width and height
export const FIRST_TURNED_ORIENTATION = 5;
