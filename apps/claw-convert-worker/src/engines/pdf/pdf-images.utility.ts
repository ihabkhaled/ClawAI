import { FileErrorCode } from '@claw/shared-types';
import { type PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
import sharp from 'sharp';

import { fail } from './pdf-failure';
import { loadPdf, savePdf } from './pdf-sanitise.utility';
import { nextPath, qpdf } from './pdf-tool.utility';
import { JPEG_FILTER, JPEG_MAGIC } from './pdf.constants';
import type { PdfDocumentState, PdfImageQuality, PdfSession } from './pdf.types';

/**
 * A plain photo: one JPEG layer in gray or RGB, with nothing that depends on its exact values. Its first
 * bytes are checked too: a drawing called a photo would reach the SVG reader inside sharp.
 */
function isPlainPhoto(item: PDFRawStream): boolean {
  const { dict, contents } = item;
  const filter = dict.lookup(PDFName.of('Filter'));
  return (
    JPEG_MAGIC.equals(contents.subarray(0, JPEG_MAGIC.length)) &&
    dict.lookup(PDFName.of('Subtype')) === PDFName.of('Image') &&
    (filter === PDFName.of(JPEG_FILTER) || filter?.toString() === `[ /${JPEG_FILTER} ]`) &&
    ['Decode', 'Mask', 'ImageMask'].every((key) => !dict.has(PDFName.of(key)))
  );
}

/** The photo again, smaller; null when that gains nothing or its colours could not be kept. */
async function shrink(
  contents: Uint8Array,
  { edge, quality }: PdfImageQuality,
  maxPixels: number,
): Promise<{ data: Buffer; width: number; height: number } | null> {
  try {
    // The PDF names the colour space; a profile inside the JPEG is not what a reader uses.
    const picture = sharp(contents, { limitInputPixels: maxPixels, ignoreIcc: true });
    const { channels } = await picture.metadata();
    if (channels !== 1 && channels !== 3) {
      return null;
    }
    const { data, info } = await picture
      .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
      .toColourspace(channels === 1 ? 'b-w' : 'srgb')
      .jpeg({ quality })
      .toBuffer({ resolveWithObject: true });
    const isSame = info.channels === channels && data.length < contents.length;
    return isSame ? { data, width: info.width, height: info.height } : null;
  } catch {
    return null;
  }
}

function photosIn(document: PDFDocument): number {
  const items = document.context.enumerateIndirectObjects().map(([, item]) => item);
  return items.filter((item) => item instanceof PDFRawStream && isPlainPhoto(item)).length;
}

async function shrinkAll(
  session: PdfSession,
  document: PDFDocument,
  quality: PdfImageQuality,
): Promise<number> {
  let changed = 0;
  for (const [ref, item] of document.context.enumerateIndirectObjects()) {
    if (!(item instanceof PDFRawStream) || !isPlainPhoto(item)) {
      continue;
    }
    if (Date.now() > session.deadline || session.job.signal.aborted) {
      fail(FileErrorCode.TIMEOUT);
    }
    const smaller = await shrink(item.contents, quality, session.job.limits.maxPixels);
    if (smaller !== null) {
      const dict = item.dict.clone(document.context);
      dict.set(PDFName.of('Width'), PDFNumber.of(smaller.width));
      dict.set(PDFName.of('Height'), PDFNumber.of(smaller.height));
      dict.set(PDFName.of('Filter'), PDFName.of(JPEG_FILTER));
      dict.delete(PDFName.of('DecodeParms'));
      document.context.assign(ref, PDFRawStream.of(dict, smaller.data));
      changed += 1;
    }
  }
  return changed;
}

/** Fewer pixels and a stronger JPEG for every photo. Text, drawings and line art stay as they are. */
export async function shrinkPictures(
  session: PdfSession,
  source: PdfDocumentState,
  quality: PdfImageQuality,
): Promise<{ document: PdfDocumentState; changed: number }> {
  // qpdf turns pictures stored without loss into JPEG, when that is smaller.
  const photos = nextPath(session, session.tmpDir, 'pdf');
  await qpdf(session, ['--optimize-images', '--object-streams=disable', source.path, photos]);
  const loaded = await loadPdf(photos);
  const converted = photosIn(loaded) - photosIn(await loadPdf(source.path));
  const changed = converted + (await shrinkAll(session, loaded, quality));
  if (changed === 0) {
    return { document: source, changed };
  }
  const path = nextPath(session, session.tmpDir, 'pdf');
  await savePdf(loaded, path);
  return { document: { path, pages: source.pages }, changed };
}
