import { FileErrorCode } from '@claw/shared-types';
import JSZip from 'jszip';

import { LimitUnit } from '../../../common/enums';
import {
  COMPOUND_MAGIC,
  MACRO_PART,
  SIGNATURE_PART,
} from '../constants/document-translation.constants';
import { TranslationReason } from '../enums/document-translation.enums';
import { TranslationError } from '../errors/translation.error';
import type { PackageReader, Streamable, ZipBounds } from '../types/document-translation.types';

function refuse(reason: TranslationReason): TranslationError {
  return new TranslationError(FileErrorCode.PROTECTED_CONTENT, reason);
}

/** Unpacks one entry and stops as soon as it passes `budget`; the declared size is not trusted. */
function inflate(entry: JSZip.JSZipObject, budget: number, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const stream = (entry as unknown as Streamable).internalStream('nodebuffer');
    stream.on('data', (chunk) => {
      size += chunk.length;
      if (size > budget) {
        stream.pause();
        reject(TranslationError.limit(limit, limit - budget + size, LimitUnit.BYTES));
        return;
      }
      chunks.push(chunk);
    });
    stream.on('error', () => reject(TranslationError.corrupt()));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
    stream.resume();
  });
}

function declaredBytes(entry: JSZip.JSZipObject): number {
  const data = (entry as unknown as { _data?: { uncompressedSize?: number } })._data;
  return data?.uncompressedSize ?? 0;
}

function assertEntry(entry: JSZip.JSZipObject): void {
  const original = (entry as { unsafeOriginalName?: string }).unsafeOriginalName;
  if (original !== undefined && original !== entry.name) {
    throw TranslationError.corrupt();
  }
  if (MACRO_PART.test(entry.name)) {
    throw refuse(TranslationReason.MACROS);
  }
  if (SIGNATURE_PART.test(entry.name)) {
    throw refuse(TranslationReason.SIGNED);
  }
}

async function load(bytes: Buffer, bounds: ZipBounds): Promise<JSZip> {
  if (bytes.subarray(0, COMPOUND_MAGIC.length).equals(COMPOUND_MAGIC)) {
    throw new TranslationError(FileErrorCode.PASSWORD_REQUIRED, TranslationReason.PROTECTED);
  }
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw TranslationError.corrupt();
  }
  const entries = Object.values(zip.files);
  if (entries.length > bounds.maxEntries) {
    throw TranslationError.limit(bounds.maxEntries, entries.length, LimitUnit.ITEMS);
  }
  let declared = 0;
  for (const entry of entries) {
    assertEntry(entry);
    declared += declaredBytes(entry);
  }
  if (declared > bounds.maxUnpackedBytes) {
    throw TranslationError.limit(bounds.maxUnpackedBytes, declared, LimitUnit.BYTES);
  }
  return zip;
}

/** A bounded view of an OOXML package. Parts that are not changed are carried over as they are. */
export async function openPackage(bytes: Buffer, bounds: ZipBounds): Promise<PackageReader> {
  const zip = await load(bytes, bounds);
  const paths = Object.values(zip.files)
    .filter((entry) => !entry.dir)
    .map((entry) => entry.name);
  if (!paths.includes('[Content_Types].xml')) {
    throw TranslationError.corrupt();
  }
  let used = 0;
  return {
    paths,
    text: async (path) => {
      const entry = zip.file(path);
      if (entry === null) {
        throw TranslationError.corrupt();
      }
      const data = await inflate(entry, bounds.maxUnpackedBytes - used, bounds.maxUnpackedBytes);
      used += data.length;
      try {
        return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
      } catch {
        throw TranslationError.corrupt();
      }
    },
    build: async (changed) => {
      for (const [path, content] of changed) {
        zip.file(path, content, { createFolders: false });
      }
      return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    },
  };
}
