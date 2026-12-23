import { FileFormat } from '@claw/shared-types';

import type { ArchiveEntry, ReadContext } from './archive.types';
import { readRar } from './read-foreign.utility';
import { readGzip, readPlainTar } from './read-tar.utility';
import { readZip } from './read-zip.utility';
import { readSevenZip } from './seven-zip.utility';

/** Opens one archive by the format of its scanned bytes (never by its name). */
export function readArchive(
  file: string,
  format: FileFormat,
  singleName: string,
  context: ReadContext,
): Promise<ArchiveEntry[]> {
  switch (format) {
    case FileFormat.TAR:
      return readPlainTar(file, context);
    case FileFormat.TAR_GZ:
    case FileFormat.GZ:
      return readGzip(file, singleName, context);
    case FileFormat.SEVEN_Z:
      return readSevenZip(file, context);
    case FileFormat.RAR:
      return readRar(file, context);
    default:
      return readZip(file, context);
  }
}
