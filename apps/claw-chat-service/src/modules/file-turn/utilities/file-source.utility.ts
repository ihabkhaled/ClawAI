import {
  FileFormat,
  FileInputFamily,
  FileOpType,
  type FileSourceHandle,
  resolveFileFormat,
} from '@claw/shared-types';

import { ARCHIVE_STEP_FORMATS, MOVING_FORMATS } from '../constants/file-lane.constants';
import { FILE_ALWAYS_OURS } from '../constants/file-turn.constants';
import { FileRefOrigin } from '../enums/file-ref-origin.enum';
import type { FileRef, FileTurn, FileTurnRequest } from '../types/file-turn.types';
import { isFamily } from './file-format.utility';

export function textRef(handle: FileSourceHandle): FileRef | null {
  if (handle !== 'PASTE' && handle !== 'THREAD') {
    return null;
  }
  const origin = handle === 'PASTE' ? FileRefOrigin.NOW : FileRefOrigin.EARLIER;
  return { handle, name: handle, text: '', format: null, origin };
}

/** False for pictures, videos and sound a generator makes: those have lanes of their own. */
export function isOurs(request: FileTurnRequest, turn: FileTurn): boolean {
  const { intent, sources } = turn;
  if (FILE_ALWAYS_OURS.has(intent.action) || request.turnIntent?.kind === 'FILE') {
    return true;
  }
  const formats = intent.outputFormats.map((name) => resolveFileFormat(name));
  if (formats.length === 0) {
    return false;
  }
  // One photo made to move is a video model's work; several, or one with sound, are joined here.
  const slideshow =
    sources.length > 1 &&
    sources.some((ref) => isFamily(ref, FileInputFamily.IMAGE)) &&
    sources.every((ref) => isFamily(ref, FileInputFamily.IMAGE, FileInputFamily.AUDIO)) &&
    formats.every((format) => MOVING_FORMATS.has(format));
  // No picture model draws a vector file.
  return slideshow || formats.includes(FileFormat.SVG);
}

/** A PDF or an archive often comes with a password of its own. */
export function mayBeLocked(ref: FileRef): boolean {
  return ref.format === FileFormat.PDF || isFamily(ref, FileInputFamily.ARCHIVE);
}

/** Opening an uploaded archive, or packing it again as a ZIP or 7z. */
export function isArchiveStep({ intent, sources }: FileTurn): boolean {
  const [only, ...more] = sources;
  return (
    only !== undefined &&
    more.length === 0 &&
    only.fileId !== undefined &&
    isFamily(only, FileInputFamily.ARCHIVE) &&
    intent.outputFormats.every((name) => ARCHIVE_STEP_FORMATS.has(name)) &&
    intent.ops.every((op) => op.type === FileOpType.PASSWORD)
  );
}

/** Host and path. A query string can hold a key, so it is never shown to a model. */
export function linkName(url: string): string {
  if (!URL.canParse(url)) {
    return url.split('?')[0] ?? url;
  }
  const { hostname, pathname } = new URL(url);
  return `${hostname}${pathname === '/' ? '' : pathname}`;
}
