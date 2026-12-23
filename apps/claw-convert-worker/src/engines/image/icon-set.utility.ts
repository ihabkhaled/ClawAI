import JSZip from 'jszip';
import sharp from 'sharp';

import { ICON_PNGS, MANIFEST, MASKABLE, MASKABLE_SAFE_RATIO } from './image.constants';
import { ensureVerified } from './image-guard.utility';
import { buildIco, squarePng } from './ico.utility';

function snippet(hasSvg: boolean): string {
  return [
    '<link rel="icon" href="/favicon.ico" sizes="32x32">',
    ...(hasSvg ? ['<link rel="icon" href="/favicon.svg" type="image/svg+xml">'] : []),
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
    '<link rel="manifest" href="/site.webmanifest">',
    '',
  ].join('\n');
}

async function maskable(data: Buffer): Promise<Buffer> {
  const inner = await squarePng(data, Math.round(512 * MASKABLE_SAFE_RATIO));
  return sharp({ create: { width: 512, height: 512, channels: 4, background: '#ffffff' } })
    .composite([{ input: inner }])
    .png()
    .toBuffer();
}

async function verifyIconSet(file: Buffer): Promise<void> {
  const zip = await JSZip.loadAsync(file, { checkCRC32: true });
  for (const [name, size] of [...ICON_PNGS, [MASKABLE, 512] as const]) {
    const entry = await zip.file(name)?.async('nodebuffer');
    ensureVerified(entry !== undefined && (await sharp(entry).metadata()).width === size, 'icons');
  }
  ensureVerified(zip.file('favicon.ico') !== null, 'icons');
}

/** favicon.ico, the PNG sizes, a maskable icon, the manifest and the HTML lines, zipped. */
export async function buildIconSet(data: Buffer, svg: string | null): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('favicon.ico', await buildIco(data));
  for (const [name, size] of ICON_PNGS) {
    zip.file(name, await squarePng(data, size));
  }
  zip.file(MASKABLE, await maskable(data));
  zip.file('site.webmanifest', JSON.stringify(MANIFEST, null, 2));
  zip.file('favicon.html', snippet(svg !== null));
  if (svg !== null) {
    zip.file('favicon.svg', svg);
  }
  const file = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  await verifyIconSet(file);
  return file;
}
