import {
  MIME_TYPE_EPUB,
  OPEN_DOCUMENT_MIME_TYPES,
} from '../../modules/files/constants/file-processing.constants';
import {
  ODF_MACRO_FOLDERS,
  PACKAGE_MIMETYPE_PART,
} from '../../modules/files/constants/marked-package.constants';
import { ZIP_METHOD_STORED } from '../../modules/files/constants/ooxml.constants';
import type { FileValidationResult } from '../../modules/files/types/file-security.types';
import { readCentralDirectory, readPart } from './ooxml-package-check.utility';

/** OpenDocument and EPUB: a ZIP whose first part, stored as it is, names its own type. */
export function isMarkedPackageMimeType(mimeType: string): boolean {
  return mimeType === MIME_TYPE_EPUB || OPEN_DOCUMENT_MIME_TYPES.has(mimeType);
}

/**
 * Refuses an OpenDocument or EPUB package that is not the type it was declared as, whose structure
 * readers could disagree on, or that carries macros. Fail closed, like the Office check it shares
 * its ZIP reader with: nothing is extracted beyond the one small part.
 */
export function inspectMarkedPackage(buffer: Buffer, mimeType: string): FileValidationResult {
  const parts = readCentralDirectory(buffer);
  if (parts === 'too_many_parts') {
    return { valid: false, reason: 'package_too_many_parts' };
  }
  const marker = parts?.find((part) => part.name === PACKAGE_MIMETYPE_PART);
  if (parts === null || marker === undefined) {
    return { valid: false, reason: 'package_unreadable' };
  }
  const stated = readPart(buffer, marker);
  if (
    marker.localHeaderOffset !== 0 ||
    marker.method !== ZIP_METHOD_STORED ||
    !Buffer.isBuffer(stated) ||
    stated.toString('utf8').trim() !== mimeType
  ) {
    return { valid: false, reason: 'package_type_mismatch' };
  }
  const hasMacros =
    OPEN_DOCUMENT_MIME_TYPES.has(mimeType) &&
    parts.some((part) => ODF_MACRO_FOLDERS.has((part.name.split('/')[0] ?? '').toLowerCase()));
  return hasMacros
    ? { valid: false, reason: 'package_macros' }
    : { valid: true, reason: 'package_ok' };
}
