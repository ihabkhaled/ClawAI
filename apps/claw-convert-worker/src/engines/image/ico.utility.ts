import sharp from 'sharp';

import { ICO_SIZES, TRANSPARENT } from './image.constants';
import { ensureVerified } from './image-guard.utility';

/** A square PNG: the picture is padded with transparency, never stretched or cut. */
export function squarePng(data: Buffer, size: number): Promise<Buffer> {
  return sharp(data)
    .resize({ width: size, height: size, fit: 'contain', background: TRANSPARENT })
    .ensureAlpha()
    .png()
    .toBuffer();
}

async function verifyIco(file: Buffer): Promise<void> {
  for (const [index, size] of ICO_SIZES.entries()) {
    const at = 6 + index * 16;
    const start = file.readUInt32LE(at + 12);
    const entry = file.subarray(start, start + file.readUInt32LE(at + 8));
    const meta = await sharp(entry).metadata();
    ensureVerified(meta.width === size && meta.height === size, 'ico');
  }
}

/** An .ico holding PNG entries, which every browser and Windows since Vista reads. */
export async function buildIco(data: Buffer): Promise<Buffer> {
  const images = await Promise.all(ICO_SIZES.map((size) => squarePng(data, size)));
  const header = Buffer.alloc(6 + images.length * 16);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  for (const [index, image] of images.entries()) {
    const at = 6 + index * 16;
    const size = ICO_SIZES.at(index) ?? 0;
    header.writeUInt8(size, at);
    header.writeUInt8(size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(image.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += image.length;
  }
  const file = Buffer.concat([header, ...images]);
  await verifyIco(file);
  return file;
}
