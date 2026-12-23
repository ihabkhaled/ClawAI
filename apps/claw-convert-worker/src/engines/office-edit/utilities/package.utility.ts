/* oxlint-disable unicorn/prefer-spread -- xmldom node lists are array-like, not iterable */
import { crc32 } from 'node:zlib';

import { FileErrorCode, FileFormat } from '@claw/shared-types';
import yauzl from 'yauzl';
import { ZipFile } from 'yazl';

import {
  COMPOUND_FILE_MAGIC,
  CONTENT_TYPES_PART,
  ENTRY_MTIME,
  MAIN_PART,
  SIGNATURE_PART_PATTERN,
  UNSAFE_CONTENT_TYPE_PATTERN,
  UNSAFE_FIELD_PATTERN,
  UNSAFE_PART_PATTERN,
  UNSAFE_RELATIONSHIP_PATTERN,
  ZIP_ENCRYPTED_BIT,
} from '../constants/office-edit.constants';
import { MIMETYPE_PART } from '../ebook/ebook.constants';
import { EditReason } from '../enums/office-edit.enum';
import { OfficeEditError } from '../errors/office-edit.error';
import type { OfficePackage, PackageBounds } from '../types/office-edit.types';
import { relationshipsOf } from './relationships.utility';
import { elements, parseXml } from './xml.utility';

function unreadable(): OfficeEditError {
  return new OfficeEditError(FileErrorCode.SOURCE_CORRUPT, EditReason.UNREADABLE);
}

function overLimit(limit: string, got: number): OfficeEditError {
  return new OfficeEditError(FileErrorCode.LIMIT_EXCEEDED, null, { limit, got });
}

function unsafe(reason: EditReason): OfficeEditError {
  return new OfficeEditError(FileErrorCode.REFUSED_UNSAFE, reason);
}

async function readEntry(zip: yauzl.ZipFile, entry: yauzl.Entry): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error) {
        reject(unreadable());
        return;
      }
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('error', () => reject(unreadable()));
      stream.on('end', () => {
        const bytes = Buffer.concat(chunks);
        // yauzl does not compare checksums: a damaged part would be saved again as a healthy one.
        if (crc32(bytes) === entry.crc32) {
          resolve(bytes);
        } else {
          reject(unreadable());
        }
      });
    });
  });
}

/** Every entry, under the bounds. The declared sizes are enforced by yauzl, so the total is real. */
async function readEntries(zip: yauzl.ZipFile, bounds: PackageBounds): Promise<OfficePackage> {
  const parts: OfficePackage = new Map();
  const seen = new Set<string>();
  let total = 0;
  const take = async (entry: yauzl.Entry): Promise<void> => {
    const name = entry.fileName;
    if (name.endsWith('/')) {
      return;
    }
    if ((entry.generalPurposeBitFlag & ZIP_ENCRYPTED_BIT) !== 0) {
      throw new OfficeEditError(FileErrorCode.PASSWORD_REQUIRED, EditReason.ENCRYPTED);
    }
    total += entry.uncompressedSize;
    if (total > bounds.maxInflatedBytes) {
      throw overLimit('inflatedBytes', total);
    }
    if (seen.has(name.toLowerCase())) {
      throw unreadable();
    }
    seen.add(name.toLowerCase());
    parts.set(name, await readEntry(zip, entry));
  };
  return new Promise((resolve, reject) => {
    zip.on('error', () => reject(unreadable()));
    zip.on('end', () => resolve(parts));
    zip.on('entry', (entry: yauzl.Entry) => {
      take(entry).then(
        () => zip.readEntry(),
        (error: unknown) => reject(error as Error),
      );
    });
    zip.readEntry();
  });
}

/** yauzl also rejects traversal and absolute entry names. */
export async function readPackage(bytes: Buffer, bounds: PackageBounds): Promise<OfficePackage> {
  if (bytes.subarray(0, COMPOUND_FILE_MAGIC.length).equals(COMPOUND_FILE_MAGIC)) {
    throw new OfficeEditError(FileErrorCode.PASSWORD_REQUIRED, EditReason.ENCRYPTED);
  }
  const zip = await new Promise<yauzl.ZipFile>((resolve, reject) => {
    yauzl.fromBuffer(bytes, { lazyEntries: true, validateEntrySizes: true }, (error, opened) => {
      if (error) {
        reject(unreadable());
        return;
      }
      resolve(opened);
    });
  });
  if (zip.entryCount > bounds.maxEntries) {
    throw overLimit('entries', zip.entryCount);
  }
  return readEntries(zip, bounds);
}

/** Read as XML: `macro&#69;nabled` is the same type to Office. */
function assertSafeTypes(bytes: Buffer): void {
  const types = elements(parseXml(bytes), '*').map(
    (node) => node.getAttribute('ContentType') ?? '',
  );
  if (types.some((type) => UNSAFE_CONTENT_TYPE_PATTERN.test(type))) {
    throw unsafe(EditReason.MACRO_OR_ACTIVE_CONTENT);
  }
}

function assertSafeRelationships(bytes: Buffer): void {
  for (const relationship of elements(parseXml(bytes), 'Relationship')) {
    const isExternal = relationship.getAttribute('TargetMode') === 'External';
    const type = relationship.getAttribute('Type') ?? '';
    if (isExternal && !type.endsWith('/hyperlink')) {
      throw unsafe(EditReason.EXTERNAL_LINK);
    }
    if (UNSAFE_RELATIONSHIP_PATTERN.test(type)) {
      throw unsafe(EditReason.MACRO_OR_ACTIVE_CONTENT);
    }
  }
}

/** Whether the part is XML with fields in it, also in UTF-16, which the reader below then refuses. */
function hasFields(bytes: Buffer): boolean {
  const start = bytes.subarray(0, 64).toString('latin1');
  return (
    /^(?:\u00EF\u00BB\u00BF|\u00FF\u00FE|\u00FE\u00FF)?[\s\0]*</u.test(start) &&
    /instrText|fldSimple/u.test(bytes.toString('latin1').replaceAll('\0', ''))
  );
}

function assertSafeFields(bytes: Buffer): void {
  if (!hasFields(bytes)) {
    return;
  }
  const document = parseXml(bytes);
  const instructions = [
    elements(document, 'instrText')
      .map((node) => node.textContent ?? '')
      .join(''),
    ...elements(document, 'fldSimple').map((node) =>
      Array.from(node.attributes)
        .map((attribute) => attribute.value)
        .join(' '),
    ),
  ];
  if (instructions.some((instruction) => UNSAFE_FIELD_PATTERN.test(instruction))) {
    throw unsafe(EditReason.MACRO_OR_ACTIVE_CONTENT);
  }
}

/** Refuses macros, active content, outside references and signatures; checks the file is what it claims. */
export function assertEditable(pack: OfficePackage, format: FileFormat): void {
  const main = MAIN_PART.get(format);
  const types = pack.get(CONTENT_TYPES_PART);
  if (types === undefined || main === undefined || !pack.has(main)) {
    throw unreadable();
  }
  // Office opens the part the package names; an edit of any other would be an edit of a decoy.
  const opened = relationshipsOf(pack, '').filter(({ type }) => type.endsWith('/officeDocument'));
  if (opened.length === 0 || opened.some(({ part }) => part.toLowerCase() !== main)) {
    throw unreadable();
  }
  assertSafeTypes(types);
  for (const [name, bytes] of pack) {
    if (UNSAFE_PART_PATTERN.test(name)) {
      throw unsafe(EditReason.MACRO_OR_ACTIVE_CONTENT);
    }
    if (SIGNATURE_PART_PATTERN.test(name)) {
      throw new OfficeEditError(FileErrorCode.PROTECTED_CONTENT, EditReason.SIGNED);
    }
    if (name.toLowerCase().endsWith('.rels')) {
      assertSafeRelationships(bytes);
    } else if (format === FileFormat.DOCX) {
      assertSafeFields(bytes);
    }
  }
}

export async function writePackage(pack: OfficePackage): Promise<Buffer> {
  const zip = new ZipFile();
  for (const [name, bytes] of pack) {
    // A book names its type in its first entry, which readers want uncompressed.
    const compress = name !== MIMETYPE_PART;
    zip.addBuffer(bytes, name, { mtime: ENTRY_MTIME, forceDosTimestamp: true, compress });
  }
  zip.end();
  const chunks: Buffer[] = [];
  for await (const chunk of zip.outputStream) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}
