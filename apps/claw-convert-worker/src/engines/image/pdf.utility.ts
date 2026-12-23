import { PDFDocument } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

import { PDF_MAX_POINTS, PDF_POINTS_PER_PIXEL } from './image.constants';
import type { PdfPage } from './image.types';
import { ensureVerified } from './image-guard.utility';

/** Reopened by a second parser. pdf.js may take over the buffer, so it gets a copy. */
export async function verifyPdf(file: Buffer, pages: number): Promise<void> {
  const task = getDocument({ data: new Uint8Array(file), useSystemFonts: false, verbosity: 0 });
  try {
    const opened = await task.promise;
    ensureVerified(opened.numPages === pages, 'pages');
  } finally {
    await task.destroy();
  }
}

/** One page per picture, each page exactly the picture's shape. The caller verifies what it keeps. */
export async function buildPdf(pages: readonly PdfPage[]): Promise<Buffer> {
  const document = await PDFDocument.create();
  for (const page of pages) {
    const image = page.isJpeg
      ? await document.embedJpg(page.data)
      : await document.embedPng(page.data);
    const scale = Math.min(
      PDF_POINTS_PER_PIXEL,
      PDF_MAX_POINTS / Math.max(page.width, page.height),
    );
    const width = page.width * scale;
    const height = page.height * scale;
    document.addPage([width, height]).drawImage(image, { x: 0, y: 0, width, height });
  }
  return Buffer.from(await document.save());
}
