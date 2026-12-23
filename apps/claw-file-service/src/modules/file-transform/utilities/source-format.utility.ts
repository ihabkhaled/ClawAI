import { FileFormat, FileInputFamily, resolveFileFormat } from '@claw/shared-types';

import {
  FORMAT_BY_DETECTED_MIME,
  KNOWN_EXTENSION,
  LEGACY_OFFICE_FORMATS,
  LEGACY_OFFICE_MIME,
  OPUS_IN_OGG_MIME,
  TEXT_FORMAT_BY_MIME,
  TEXT_FORMATS,
  TEXT_SNIFF_BYTES,
  UTF16_MARKS,
} from '../constants/file-transform.constants';
import { formatFamily } from './format-lookup.utility';

/** The format a file's name claims, `photos.tar.gz` included. */
export function namedFormat(filename: string): FileFormat | null {
  const extension = KNOWN_EXTENSION.exec(filename)?.[0];
  return extension === undefined ? null : resolveFileFormat(extension);
}

function isText(bytes: Buffer): boolean {
  const isUtf16 = UTF16_MARKS.some((mark) => bytes.subarray(0, mark.length).equals(mark));
  return isUtf16 || !bytes.subarray(0, TEXT_SNIFF_BYTES).includes(0);
}

function binaryFormat(
  detected: string,
  mimeType: string,
  named: FileFormat | null,
): FileFormat | null {
  if (detected === LEGACY_OFFICE_MIME) {
    return named !== null && LEGACY_OFFICE_FORMATS.has(named) ? named : null;
  }
  if (detected === OPUS_IN_OGG_MIME) {
    return named === FileFormat.OGG ? FileFormat.OGG : FileFormat.OPUS;
  }
  const format = FORMAT_BY_DETECTED_MIME.get(detected) ?? null;
  if (format === FileFormat.GZ && named === FileFormat.TAR_GZ) {
    return FileFormat.TAR_GZ;
  }
  // The container is the same; the stored type was checked against it at upload.
  return format === FileFormat.MP4 && mimeType.startsWith('audio/') ? FileFormat.M4A : format;
}

/**
 * What a stored file really is. A format with a signature is read from the bytes, never from the
 * name; a text format has none, so the name or the stated type says which text it is. Null: nothing
 * here can work on it.
 */
export function sourceFormat(
  detected: string | null,
  file: { filename: string; mimeType: string; bytes: Buffer },
): FileFormat | null {
  const named = namedFormat(file.filename);
  const format = detected === null ? null : binaryFormat(detected, file.mimeType, named);
  if (format !== null && !TEXT_FORMATS.has(format)) {
    return format;
  }
  const isTextual = detected === null || format !== null || /^text\/|[/+]xml$/u.test(detected);
  if (!isTextual || !isText(file.bytes)) {
    return null;
  }
  return named !== null && TEXT_FORMATS.has(named)
    ? named
    : (TEXT_FORMAT_BY_MIME.get(file.mimeType) ?? FileFormat.TXT);
}

export function isArchiveFormat(format: FileFormat): boolean {
  return formatFamily(format) === FileInputFamily.ARCHIVE;
}
