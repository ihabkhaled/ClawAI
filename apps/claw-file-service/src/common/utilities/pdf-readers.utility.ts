import { PDF_OPEN_SAFE_OPTIONS } from '../constants/pdf-parser.constants';

let ready: Promise<void> | undefined;

async function settlePdfParse(): Promise<void> {
  const { PDFParse } = await import('pdf-parse');
  // Not a PDF: pdf.js picks its engine before it looks at the bytes, and keeps it for good.
  const parser = new PDFParse({ ...PDF_OPEN_SAFE_OPTIONS, data: Buffer.from('%PDF-') });
  await parser.getInfo().catch(() => null);
  await parser.destroy();
  Reflect.deleteProperty(globalThis, 'pdfjsWorker');
}

/**
 * Call before the first use of the second pdf.js of this process (the one that checks a finished
 * PDF). Every pdf.js version leaves its engine under `globalThis.pdfjsWorker` and takes whatever it
 * finds there, then refuses it for being another version, for ever. So pdf-parse settles on its own
 * engine first and the name is cleared; the second one then finds nothing and loads its own.
 */
export async function readyPdfReaders(): Promise<void> {
  ready ??= settlePdfParse();
  await ready;
}
