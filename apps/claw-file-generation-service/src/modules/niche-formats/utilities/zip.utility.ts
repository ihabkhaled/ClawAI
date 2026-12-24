import JSZip from 'jszip';

import { LimitUnit } from '../../../common/enums';
import { NicheReason } from '../enums/niche.enums';
import { NicheError } from '../errors/niche.error';
import type { ZipBounds, ZipPart, ZipReader } from '../types/niche.types';
import { decodeText } from './text.utility';

export async function writeZip(parts: readonly ZipPart[]): Promise<Buffer> {
  const zip = new JSZip();
  for (const part of parts) {
    zip.file(part.path, part.content, {
      compression: part.store === true ? 'STORE' : 'DEFLATE',
      createFolders: false,
    });
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

/** Unpacks one entry, stopping as soon as it passes `budget` (the declared size is not trusted). */
function inflate(entry: JSZip.JSZipObject, budget: number, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const stream = entry.nodeStream('nodebuffer');
    stream.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size <= budget) {
        chunks.push(chunk);
        return;
      }
      stream.pause();
      reject(NicheError.limit(limit, limit - budget + size, LimitUnit.BYTES));
    });
    stream.on('error', () => {
      reject(NicheError.corrupt(NicheReason.INVALID_FILE));
    });
    stream.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
  });
}

export async function openZip(bytes: Buffer, bounds: ZipBounds): Promise<ZipReader> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch (error) {
    const encrypted = error instanceof Error && error.message.includes('Encrypted');
    throw NicheError.corrupt(encrypted ? NicheReason.PROTECTED : NicheReason.INVALID_FILE);
  }
  const paths = Object.keys(zip.files);
  if (paths.length > bounds.maxEntries) {
    throw NicheError.limit(bounds.maxEntries, paths.length, LimitUnit.ITEMS);
  }
  let used = 0;
  return {
    paths,
    has: (path) => zip.file(path) !== null,
    text: async (path) => {
      const entry = zip.file(path);
      if (entry === null) {
        throw NicheError.corrupt(NicheReason.INVALID_FILE);
      }
      const data = await inflate(entry, bounds.maxUnpackedBytes - used, bounds.maxUnpackedBytes);
      used += data.length;
      return decodeText(data);
    },
  };
}
