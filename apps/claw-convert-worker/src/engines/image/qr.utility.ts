import { FileErrorCode, FileFormat } from '@claw/shared-types';
import { Resvg } from '@resvg/resvg-js';
import QRCode from 'qrcode';
import sharp from 'sharp';

import { QR_MARGIN, QR_REFUSED_SCHEMES } from './image.constants';
import type { ImageContext } from './image.types';
import { ImageFailure } from './image-failure';
import { ensureVerified, ensureWithin, overLimit } from './image-guard.utility';

/** The payload is used byte for byte: no trim, no rewrite, no shortening. */
function ensurePayload(payload: Buffer, context: ImageContext): void {
  if (payload.length === 0) {
    throw new ImageFailure(FileErrorCode.SOURCE_MISSING);
  }
  ensureWithin('qrBytes', payload.length, context.settings.qrMaxBytes);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(payload);
  } catch {
    throw new ImageFailure(FileErrorCode.SOURCE_CORRUPT);
  }
  if (QR_REFUSED_SCHEMES.test(text)) {
    throw new ImageFailure(FileErrorCode.REFUSED_UNSAFE);
  }
}

function matrixOf(payload: Buffer): QRCode.BitMatrix {
  try {
    return QRCode.create([{ data: payload, mode: 'byte' }], { errorCorrectionLevel: 'M' }).modules;
  } catch {
    throw overLimit('qrBytes', payload.length);
  }
}

function toSvg(modules: QRCode.BitMatrix, width: number): string {
  const side = modules.size + QR_MARGIN * 2;
  let squares = '';
  for (let y = 0; y < modules.size; y += 1) {
    for (let x = 0; x < modules.size; x += 1) {
      if (modules.get(y, x)) {
        squares += `M${String(x + QR_MARGIN)} ${String(y + QR_MARGIN)}h1v1h-1z`;
      }
    }
  }
  const size = `width="${String(width)}" height="${String(width)}"`;
  const box = `viewBox="0 0 ${String(side)} ${String(side)}"`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" ${size} ${box} shape-rendering="crispEdges">` +
    `<rect width="100%" height="100%" fill="#fff"/><path fill="#000" d="${squares}"/></svg>`
  );
}

/** Reopens the produced picture and reads the middle of every module back. */
async function verifyQr(data: Buffer, modules: QRCode.BitMatrix): Promise<void> {
  const { data: pixels, info } = await sharp(data)
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const step = info.width / (modules.size + QR_MARGIN * 2);
  for (let y = 0; y < modules.size; y += 1) {
    for (let x = 0; x < modules.size; x += 1) {
      const column = Math.floor((x + QR_MARGIN + 0.5) * step);
      const row = Math.floor((y + QR_MARGIN + 0.5) * step);
      const dark = pixels.readUInt8((row * info.width + column) * info.channels) < 128;
      ensureVerified(dark === Boolean(modules.get(y, x)), 'qr');
    }
  }
}

export async function buildQr(
  payload: Buffer,
  format: FileFormat,
  asked: number | undefined,
  context: ImageContext,
): Promise<Buffer> {
  ensurePayload(payload, context);
  const modules = matrixOf(payload);
  const side = modules.size + QR_MARGIN * 2;
  const wanted = asked ?? context.settings.qrDefaultSizePx;
  ensureWithin('outputEdge', wanted, context.settings.maxOutputEdgePx);
  // Whole pixels per module, so every square is crisp; never smaller than one.
  const svg = toSvg(modules, side * Math.max(1, Math.floor(wanted / side)));
  const png = new Resvg(svg).render().asPng();
  await verifyQr(png, modules);
  if (format === FileFormat.SVG) {
    return Buffer.from(svg, 'utf8');
  }
  if (format !== FileFormat.JPG) {
    return png;
  }
  const jpeg = await sharp(png).jpeg({ quality: 95 }).toBuffer();
  await verifyQr(jpeg, modules);
  return jpeg;
}
