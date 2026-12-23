import { crc32 } from 'node:zlib';

import { FileErrorCode } from '@claw/shared-types';
import { type Entry, fromBufferPromise, type ZipFile } from 'yauzl';
import { ZipFile as ZipWriter } from 'yazl';

import { ACTIVE_PARTS, OLE_MAGIC, XML_DOCTYPE, ZIP_MAGIC } from '../data.constants';
import { DataError } from '../data.error';
import type { DataContext, ZipEntryData } from '../data.types';
import { assertWithin } from './limits.utility';

/** yauzl checks the length only: the CRC is what shows that the content was changed. */
async function entryBytes(zip: ZipFile, entry: Entry): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of await zip.openReadStreamPromise(entry)) {
    chunks.push(chunk as Buffer);
  }
  const bytes = Buffer.concat(chunks);
  if (crc32(bytes) !== entry.crc32) {
    throw new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'archive' });
  }
  return bytes;
}

async function readAll(bytes: Buffer, context: DataContext): Promise<ZipEntryData[]> {
  const zip = await fromBufferPromise(bytes, { lazyEntries: true });
  assertWithin('entries', zip.entryCount, context.maxEntries);
  const entries: ZipEntryData[] = [];
  let total = 0;
  for await (const entry of zip.eachEntry()) {
    if (entry.isEncrypted()) {
      throw new DataError(FileErrorCode.PASSWORD_REQUIRED);
    }
    // The declared size is checked first, and yauzl fails a stream that does not match it.
    total += entry.uncompressedSize;
    assertWithin('inflatedBytes', total, context.values.maxInflatedBytes);
    entries.push({ name: entry.fileName, bytes: await entryBytes(zip, entry) });
  }
  return entries;
}

/** The parts of a spreadsheet package, bounded, with macros, links and DTDs refused. */
export async function readPackage(bytes: Buffer, context: DataContext): Promise<ZipEntryData[]> {
  if (bytes.subarray(0, OLE_MAGIC.length).equals(OLE_MAGIC)) {
    throw new DataError(FileErrorCode.PASSWORD_REQUIRED);
  }
  if (!bytes.subarray(0, ZIP_MAGIC.length).equals(ZIP_MAGIC)) {
    throw new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'not_a_spreadsheet' });
  }
  const entries = await readAll(bytes, context).catch((error: unknown) => {
    throw error instanceof DataError
      ? error
      : new DataError(FileErrorCode.SOURCE_CORRUPT, { reason: 'archive' });
  });
  for (const entry of entries) {
    if (ACTIVE_PARTS.test(entry.name)) {
      throw new DataError(FileErrorCode.REFUSED_UNSAFE, { reason: 'active_content' });
    }
    const isXml = entry.name.endsWith('.xml') || entry.name.endsWith('.rels');
    if (isXml && XML_DOCTYPE.test(entry.bytes.toString('latin1').replaceAll('\u0000', ''))) {
      throw new DataError(FileErrorCode.REFUSED_UNSAFE, { reason: 'xml_dtd' });
    }
  }
  return entries;
}

/** A fresh ZIP from the given parts. `stored` parts are not compressed (the ODF mimetype). */
export async function writeZip(
  entries: readonly ZipEntryData[],
  stored: ReadonlySet<string> = new Set(),
): Promise<Buffer> {
  const zip = new ZipWriter();
  for (const entry of entries) {
    if (!entry.name.endsWith('/')) {
      zip.addBuffer(entry.bytes, entry.name, { compress: !stored.has(entry.name) });
    }
  }
  zip.end();
  const chunks: Buffer[] = [];
  for await (const chunk of zip.outputStream) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}
