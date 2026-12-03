import { GZIP_MAGIC, ZIP_EMPTY_MAGIC, ZIP_MAGIC } from '../constants/archive-format.constants';
import { FILE_SCAN_ARCHIVE_MIMES, FILE_SCAN_ARCHIVE_NAMES } from '../constants/file-scan.constants';
import type { FileScanTarget } from '../types/file-scan.types';

function startsWith(buffer: Buffer, magic: readonly number[]): boolean {
  return magic.every((byte, index) => buffer.at(index) === byte);
}

/**
 * The name and type an uploaded archive is scanned under: what its MAGIC BYTES say it is, never what the user
 * called it. Bytes that look like neither format are still scanned (as plain binary); the reader refuses them
 * afterwards.
 */
export function archiveScanTarget(archive: Buffer): FileScanTarget {
  if (startsWith(archive, ZIP_MAGIC) || startsWith(archive, ZIP_EMPTY_MAGIC)) {
    return { filename: FILE_SCAN_ARCHIVE_NAMES.zip, mimeType: FILE_SCAN_ARCHIVE_MIMES.zip };
  }
  if (startsWith(archive, GZIP_MAGIC)) {
    return { filename: FILE_SCAN_ARCHIVE_NAMES.tgz, mimeType: FILE_SCAN_ARCHIVE_MIMES.tgz };
  }
  return { filename: FILE_SCAN_ARCHIVE_NAMES.unknown, mimeType: FILE_SCAN_ARCHIVE_MIMES.unknown };
}
