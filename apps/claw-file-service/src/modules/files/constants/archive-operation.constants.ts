import { ArchiveOutputFormat } from '@claw/shared-types';

import { ArchiveFormat } from '../../../common/enums/archive-format.enum';
import type { ArchiveOutputKind } from '../types/archive-operation.types';

const ZIP_OUTPUT: ArchiveOutputKind = {
  archiveFormat: ArchiveFormat.ZIP,
  extension: '.zip',
  mimeType: 'application/zip',
};

/** What chat can create. A format with no row here is refused. */
export const ARCHIVE_OUTPUT_KINDS: ReadonlyMap<ArchiveOutputFormat, ArchiveOutputKind> = new Map([
  [ArchiveOutputFormat.ZIP, ZIP_OUTPUT],
  [
    ArchiveOutputFormat.SEVEN_ZIP,
    {
      archiveFormat: ArchiveFormat.SEVEN_ZIP,
      extension: '.7z',
      mimeType: 'application/x-7z-compressed',
    },
  ],
]);
export const ARCHIVE_DEFAULT_OUTPUT_KIND: ArchiveOutputKind = ZIP_OUTPUT;

/** Under the archive staging root: `<prefix><uuid>/in` holds the files, `/out` the new ZIP. */
export const ARCHIVE_REPACK_DIR_PREFIX = 'repack-';
export const ARCHIVE_REPACK_INPUT_DIR = 'in';
export const ARCHIVE_STAGED_STEM = 'packed';
/** `a.tar.gz` names its new archive `a.zip`. */
export const ARCHIVE_TAR_EXTENSION = '.tar';
export const ARCHIVE_REPACK_OUTPUT_DIR = 'out';

/** Added to the name when the new archive is password-protected. */
export const ARCHIVE_PROTECTED_SUFFIX = '-protected';
/** Added when the plain new archive would carry the source's own name. */
export const ARCHIVE_REPACKED_SUFFIX = '-repacked';
export const ARCHIVE_FALLBACK_OUTPUT_NAME = 'files';

export const ARCHIVE_PASSWORD_INPUT_MAX_CHARS = 1024;
