import {
  FILE_FORMAT_FAMILY,
  FileFormat,
  FileInputFamily,
  resolveFileFormat,
} from '@claw/shared-types';

import { TABLE_EDIT_FORMATS } from '../constants/file-route.constants';
import { FORMAT_BY_MIME, OFFICE_EDIT_FORMATS } from '../constants/file-turn.constants';
import type { FileRef } from '../types/file-turn.types';

/** The type by its name's ending, else by its MIME type; null when neither is known. */
export function formatOfFile(name: string, mimeType: string | undefined): FileFormat | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.tar.gz')) {
    return FileFormat.TAR_GZ;
  }
  const ending = /\.([a-z0-9]{1,8})$/u.exec(lower)?.[1];
  const named = ending === undefined ? null : resolveFileFormat(ending);
  return named ?? FORMAT_BY_MIME.get((mimeType ?? '').split(';')[0]?.trim() ?? '') ?? null;
}

/** What the capability matrix calls this source. */
export function familyOfRef(ref: FileRef): FileInputFamily {
  if (ref.platform === true) {
    return FileInputFamily.PLATFORM_LINK;
  }
  if (ref.text !== undefined) {
    return FileInputFamily.TEXT;
  }
  if (ref.format === null) {
    return ref.url === undefined ? FileInputFamily.TEXT : FileInputFamily.LINK;
  }
  return familyOfFormat(ref.format);
}

/** What the capability matrix calls files of this type. */
export function familyOfFormat(format: FileFormat): FileInputFamily {
  return Reflect.get(FILE_FORMAT_FAMILY, format) as FileInputFamily;
}

export function isFamily(ref: FileRef, ...families: readonly FileInputFamily[]): boolean {
  return families.includes(familyOfRef(ref));
}

/** One place in it can be changed by a program, and the rest stays byte for byte. */
export function isProgramEdited({ format }: FileRef): boolean {
  return format !== null && (OFFICE_EDIT_FORMATS.has(format) || TABLE_EDIT_FORMATS.has(format));
}
