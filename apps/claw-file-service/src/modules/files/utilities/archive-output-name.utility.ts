import {
  ARCHIVE_FALLBACK_OUTPUT_NAME,
  ARCHIVE_PROTECTED_SUFFIX,
  ARCHIVE_REPACKED_SUFFIX,
  ARCHIVE_TAR_EXTENSION,
} from '../constants/archive-operation.constants';

/**
 * The new archive's name: the source's without its archive extension, `-protected` when it has a
 * password, and never the source's own name (a plain re-pack of `a.zip` is `a-repacked.zip`).
 */
export function archiveOutputName(
  sourceFilename: string,
  isProtected: boolean,
  extension: string,
): string {
  const dot = sourceFilename.lastIndexOf('.');
  let stem = dot > 0 ? sourceFilename.slice(0, dot) : sourceFilename;
  if (stem.toLowerCase().endsWith(ARCHIVE_TAR_EXTENSION)) {
    stem = stem.slice(0, -ARCHIVE_TAR_EXTENSION.length);
  }
  const base = stem === '' ? ARCHIVE_FALLBACK_OUTPUT_NAME : stem;
  const name = `${base}${isProtected ? ARCHIVE_PROTECTED_SUFFIX : ''}${extension}`;
  return name.toLowerCase() === sourceFilename.toLowerCase()
    ? `${base}${ARCHIVE_REPACKED_SUFFIX}${extension}`
    : name;
}
