import { inflateRawSync } from 'node:zlib';
import {
  OOXML_MACRO_PROJECT_PART,
  OOXML_MAX_ENTRY_COUNT,
  OOXML_MAX_PART_NAME_BYTES,
  OOXML_RELATIONSHIP_PART_MAX_BYTES,
  OOXML_RELATIONSHIP_PART_SUFFIX,
  OOXML_RELATIONSHIP_TOTAL_MAX_BYTES,
  ZIP64_END_LOCATOR_BYTES,
  ZIP64_END_LOCATOR_SIGNATURE,
  ZIP_CENTRAL_DIRECTORY_ENTRY_MIN_BYTES,
  ZIP_CENTRAL_DIRECTORY_SIGNATURE,
  ZIP_ENCRYPTED_FLAG,
  ZIP_END_OF_CENTRAL_DIRECTORY_MIN_BYTES,
  ZIP_END_OF_CENTRAL_DIRECTORY_SEARCH_BYTES,
  ZIP_END_OF_CENTRAL_DIRECTORY_SIGNATURE,
  ZIP_LOCAL_HEADER_MIN_BYTES,
  ZIP_LOCAL_HEADER_SIGNATURE,
  ZIP_METHOD_DEFLATED,
  ZIP_METHOD_STORED,
  ZIP_SENTINEL_16,
  ZIP_SENTINEL_32,
} from '../../modules/files/constants/ooxml.constants';
import { judgeRelationshipPart } from './ooxml-relationships.utility';
import type { FileValidationResult } from '../../modules/files/types/file-security.types';
import type { OoxmlPackagePart, ZipEndRecord } from '../../modules/files/types/ooxml-package.types';

/**
 * Refuses an OOXML package (.docx / .xlsx / .pptx) that carries a macro project or an external relationship
 * that is not a plain hyperlink. Reads the ZIP central directory of the buffer and only the small relationship
 * parts, each inflated under a hard cap: nothing is extracted, so a bomb costs at most the caps.
 *
 * FAIL CLOSED. It runs only for bytes already declared as an Office type, and a package whose structure this
 * reader cannot establish with certainty is refused, never waved through: Word, Excel or LibreOffice may still
 * open what a stricter reader cannot read. That includes ZIP64 (a document is at most 50 MB and 65,534 parts here),
 * a truncated or ambiguous end record (more than one candidate, or a comment length that does not end the file),
 * a central entry whose name differs from its local header's, a duplicate part name (compared case-insensitively),
 * and a part name with a backslash, a drive, an absolute path or a `..` segment.
 */
export function inspectOoxmlPackage(buffer: Buffer): FileValidationResult {
  const parts = readCentralDirectory(buffer);
  if (parts === 'too_many_parts') {
    return { valid: false, reason: 'ooxml_too_many_parts' };
  }
  if (parts === null) {
    return { valid: false, reason: 'ooxml_package_unreadable' };
  }
  if (parts.some((part) => isMacroProject(part.name))) {
    return { valid: false, reason: 'ooxml_macro_project' };
  }

  let inflatedTotal = 0;
  for (const part of parts.filter((candidate) => isRelationshipPart(candidate.name))) {
    const xml = readPart(buffer, part);
    if (xml === 'too_large' || xml === 'unreadable') {
      return { valid: false, reason: `ooxml_relationship_part_${xml}` };
    }
    inflatedTotal += xml.length;
    if (inflatedTotal > OOXML_RELATIONSHIP_TOTAL_MAX_BYTES) {
      return { valid: false, reason: 'ooxml_relationship_part_too_large' };
    }
    const verdict = judgeRelationshipPart(xml);
    if (verdict === 'external') {
      return { valid: false, reason: 'ooxml_external_relationship' };
    }
    if (verdict === 'unreadable') {
      return { valid: false, reason: 'ooxml_relationship_part_unreadable' };
    }
  }
  return { valid: true, reason: 'ooxml_package_ok' };
}

/** Every entry of a ZIP whose structure is beyond doubt; null for one that readers could disagree on. */
export function readCentralDirectory(buffer: Buffer): OoxmlPackagePart[] | 'too_many_parts' | null {
  const end = readEndRecord(buffer);
  if (end === null) {
    return null;
  }
  if (end.count > OOXML_MAX_ENTRY_COUNT) {
    return 'too_many_parts';
  }
  let cursor = end.directoryStart;
  const parts: OoxmlPackagePart[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < end.count; index += 1) {
    const part = readCentralEntry(buffer, cursor, end.directoryStart);
    if (
      part === null ||
      !isSafePartName(part.entry.name) ||
      seen.has(part.entry.name.toLowerCase())
    ) {
      return null;
    }
    seen.add(part.entry.name.toLowerCase());
    parts.push(part.entry);
    cursor = part.next;
  }
  // The directory ends exactly where the end record says it does: no gap to hide an entry in.
  return cursor === end.directoryStart + end.directorySize ? parts : null;
}

function readEndRecord(buffer: Buffer): ZipEndRecord | null {
  const lowest = Math.max(0, buffer.length - ZIP_END_OF_CENTRAL_DIRECTORY_SEARCH_BYTES);
  const candidates: number[] = [];
  for (let at = buffer.length - ZIP_END_OF_CENTRAL_DIRECTORY_MIN_BYTES; at >= lowest; at -= 1) {
    if (buffer.readUInt32LE(at) === ZIP_END_OF_CENTRAL_DIRECTORY_SIGNATURE) {
      candidates.push(at);
    }
  }
  // Two candidates is a decoy end record inside a comment (or the real one): readers disagree on which wins.
  const at = candidates.length === 1 ? candidates[0] : undefined;
  if (at === undefined) {
    return null;
  }
  const commentLength = buffer.readUInt16LE(at + 20);
  const count = buffer.readUInt16LE(at + 10);
  const directorySize = buffer.readUInt32LE(at + 12);
  const directoryStart = buffer.readUInt32LE(at + 16);
  const isZip64 =
    count === ZIP_SENTINEL_16 ||
    directorySize === ZIP_SENTINEL_32 ||
    directoryStart === ZIP_SENTINEL_32 ||
    hasZip64Locator(buffer, at);
  const isSingleDisk =
    buffer.readUInt16LE(at + 4) === 0 &&
    buffer.readUInt16LE(at + 6) === 0 &&
    buffer.readUInt16LE(at + 8) === count;
  const endsTheFile = at + ZIP_END_OF_CENTRAL_DIRECTORY_MIN_BYTES + commentLength === buffer.length;
  const directoryInside = directoryStart + directorySize <= at;
  return !isZip64 && isSingleDisk && endsTheFile && directoryInside
    ? { at, count, directoryStart, directorySize }
    : null;
}

function hasZip64Locator(buffer: Buffer, endAt: number): boolean {
  const at = endAt - ZIP64_END_LOCATOR_BYTES;
  return at >= 0 && buffer.readUInt32LE(at) === ZIP64_END_LOCATOR_SIGNATURE;
}

function readCentralEntry(
  buffer: Buffer,
  cursor: number,
  directoryStart: number,
): { entry: OoxmlPackagePart; next: number } | null {
  if (
    cursor + ZIP_CENTRAL_DIRECTORY_ENTRY_MIN_BYTES > buffer.length ||
    buffer.readUInt32LE(cursor) !== ZIP_CENTRAL_DIRECTORY_SIGNATURE
  ) {
    return null;
  }
  const nameLength = buffer.readUInt16LE(cursor + 28);
  const next =
    cursor +
    ZIP_CENTRAL_DIRECTORY_ENTRY_MIN_BYTES +
    nameLength +
    buffer.readUInt16LE(cursor + 30) +
    buffer.readUInt16LE(cursor + 32);
  const compressedSize = buffer.readUInt32LE(cursor + 20);
  const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
  if (
    nameLength === 0 ||
    nameLength > OOXML_MAX_PART_NAME_BYTES ||
    next > buffer.length ||
    compressedSize === ZIP_SENTINEL_32 ||
    localHeaderOffset === ZIP_SENTINEL_32 ||
    buffer.readUInt32LE(cursor + 24) === ZIP_SENTINEL_32
  ) {
    return null;
  }
  const nameStart = cursor + ZIP_CENTRAL_DIRECTORY_ENTRY_MIN_BYTES;
  const nameBytes = buffer.subarray(nameStart, nameStart + nameLength);
  if (!localNameMatches(buffer, localHeaderOffset, directoryStart, nameBytes)) {
    return null;
  }
  return {
    entry: {
      name: nameBytes.toString('utf8'),
      flags: buffer.readUInt16LE(cursor + 8),
      method: buffer.readUInt16LE(cursor + 10),
      compressedSize,
      localHeaderOffset,
    },
    next,
  };
}

/** The local header must sit before the directory and carry the very name the directory gives. */
function localNameMatches(
  buffer: Buffer,
  header: number,
  directoryStart: number,
  centralName: Buffer,
): boolean {
  if (
    header + ZIP_LOCAL_HEADER_MIN_BYTES + centralName.length > directoryStart ||
    buffer.readUInt32LE(header) !== ZIP_LOCAL_HEADER_SIGNATURE ||
    buffer.readUInt16LE(header + 26) !== centralName.length
  ) {
    return false;
  }
  const start = header + ZIP_LOCAL_HEADER_MIN_BYTES;
  return buffer.subarray(start, start + centralName.length).equals(centralName);
}

/** No backslash, drive, absolute path, `..` segment or NUL in a part name: readers resolve those differently. */
function isSafePartName(name: string): boolean {
  return !(
    name.includes('\\') ||
    name.includes('\0') ||
    name.startsWith('/') ||
    /^[a-z]:/iu.test(name) ||
    name.split('/').includes('..')
  );
}

/** One small part, inflated under a hard cap. */
export function readPart(
  buffer: Buffer,
  part: OoxmlPackagePart,
): Buffer | 'too_large' | 'unreadable' {
  const header = part.localHeaderOffset;
  if ((part.flags & ZIP_ENCRYPTED_FLAG) !== 0) {
    return 'unreadable';
  }
  const start =
    header +
    ZIP_LOCAL_HEADER_MIN_BYTES +
    buffer.readUInt16LE(header + 26) +
    buffer.readUInt16LE(header + 28);
  if (start + part.compressedSize > buffer.length) {
    return 'unreadable';
  }
  const body = buffer.subarray(start, start + part.compressedSize);
  if (part.method === ZIP_METHOD_STORED) {
    return body.length > OOXML_RELATIONSHIP_PART_MAX_BYTES ? 'too_large' : body;
  }
  if (part.method !== ZIP_METHOD_DEFLATED) {
    return 'unreadable';
  }
  try {
    return inflateRawSync(body, { maxOutputLength: OOXML_RELATIONSHIP_PART_MAX_BYTES });
  } catch (error: unknown) {
    const code = (error as { code?: string }).code;
    return code === 'ERR_BUFFER_TOO_LARGE' ? 'too_large' : 'unreadable';
  }
}

function partBaseName(name: string): string {
  return (name.split('/').at(-1) ?? '').toLowerCase();
}

function isMacroProject(name: string): boolean {
  return partBaseName(name) === OOXML_MACRO_PROJECT_PART;
}

function isRelationshipPart(name: string): boolean {
  return partBaseName(name).endsWith(OOXML_RELATIONSHIP_PART_SUFFIX);
}
