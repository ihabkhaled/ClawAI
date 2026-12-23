import { readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {
  FileErrorCode,
  FileFormat,
  type FileJobOutput,
  type FileOp,
  FileOpType,
  FilePasswordMode,
  FileQuality,
} from '@claw/shared-types';
import type { PDFPage } from 'pdf-lib';
import sharp from 'sharp';

import { ExternalTool } from '../../core/enums/external-tool.enum';
import { ToolStatus } from '../../core/enums/tool-status.enum';
import { readingOrder } from '../../core/text/poppler-text.utility';
import { fail, overLimit, refuse } from './pdf-failure';
import { shrinkPictures } from './pdf-images.utility';
import { encryptPdf, passwordFor, verifyEncrypted } from './pdf-password.utility';
import { PdfReason } from './pdf-reason.enum';
import { loadPdf, sanitise } from './pdf-sanitise.utility';
import { nextPath, qpdf, run } from './pdf-tool.utility';
import { POINTS_PER_INCH } from './pdf.constants';
import type { PdfDocumentState, PdfImageQuality, PdfSession, PdfWritten } from './pdf.types';

/** One after the other: each holds a whole document in memory. */
async function inTurn<T, R>(items: readonly T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (const item of items) {
    results.push(await work(item));
  }
  return results;
}

/** Reopens a written PDF: every page there, and nothing active left in it. */
async function verifyPlain(file: string, pages: number): Promise<void> {
  const written = await loadPdf(file);
  if (written.getPageCount() !== pages) {
    fail(FileErrorCode.VERIFY_FAILED, { check: 'pages' });
  }
  if (sanitise(written, true).removed > 0) {
    fail(FileErrorCode.VERIFY_FAILED, { check: 'active_content' });
  }
}

function suggested(stem: string, index: number, total: number, extension: string): string {
  return total === 1
    ? `${stem}.${extension}`
    : `${stem}-${String(index + 1).padStart(3, '0')}.${extension}`;
}

/** Adds up what has been written and refuses as soon as it passes the limit. */
function addOutput(session: PdfSession, total: number, size: number): number {
  const sum = total + size;
  const { maxOutputBytes } = session.job.limits;
  return sum > maxOutputBytes ? overLimit(maxOutputBytes, sum, 'outputBytes') : sum;
}

async function writePdf(
  session: PdfSession,
  document: PdfDocumentState,
  compress: boolean,
): Promise<string> {
  const plain = nextPath(session, session.outDir, 'pdf');
  const smaller = compress
    ? [
        '--recompress-flate',
        '--compression-level=9',
        '--object-streams=generate',
        '--remove-unreferenced-resources=yes',
      ]
    : [];
  // This rewrite also drops every object the sanitiser and the page steps left unreferenced.
  await qpdf(session, [...smaller, document.path, plain]);
  await verifyPlain(plain, document.pages);
  const chosen = passwordFor(session, session.job.ops, FilePasswordMode.ADD);
  if (chosen === null) {
    return plain;
  }
  const locked = nextPath(session, session.outDir, 'pdf');
  await encryptPdf(session, plain, locked, chosen);
  await verifyEncrypted(session, locked, chosen, document.pages);
  return locked;
}

async function writeAll(
  session: PdfSession,
  documents: readonly PdfDocumentState[],
  compress: boolean,
): Promise<{ outputs: FileJobOutput[]; total: number }> {
  const outputs: FileJobOutput[] = [];
  let total = 0;
  for (const [index, document] of documents.entries()) {
    const file = await writePdf(session, document, compress);
    const { size } = await stat(file);
    total = addOutput(session, total, size);
    outputs.push({
      path: file,
      format: FileFormat.PDF,
      bytes: size,
      suggestedName: suggested('document', index, documents.length, 'pdf'),
    });
  }
  return { outputs, total };
}

/** Gentlest first; null loses nothing. A named size may need several, a named quality is one. */
function compressionSteps(
  { values }: PdfSession,
  op: Extract<FileOp, { type: FileOpType.COMPRESS }>,
): (PdfImageQuality | null)[] {
  const medium = { edge: values.imageEdgeMedium, quality: values.imageQualityMedium };
  const low = { edge: values.imageEdgeLow, quality: values.imageQualityLow };
  if (op.quality === FileQuality.HIGH || (op.quality ?? op.targetBytes) === undefined) {
    return [null];
  }
  if (op.targetBytes !== undefined) {
    return op.quality === FileQuality.LOW ? [null, low] : [null, medium, low];
  }
  return [op.quality === FileQuality.LOW ? low : medium];
}

/** The gentlest compression that gets there; one that does not get there delivers nothing. */
async function writeCompressed(
  session: PdfSession,
  documents: readonly PdfDocumentState[],
  op: Extract<FileOp, { type: FileOpType.COMPRESS }>,
): Promise<PdfWritten> {
  const original = session.job.inputs.reduce((sum, input) => sum + input.bytes, 0);
  const saving = session.values.minSavingPercent / 100;
  const limit = op.targetBytes ?? Math.floor(original * (1 - saving));
  let got = original;
  let isLossy = false;
  for (const quality of compressionSteps(session, op)) {
    const smaller =
      quality === null
        ? []
        : await inTurn(documents, (item) => shrinkPictures(session, item, quality));
    isLossy = smaller.some(({ changed }) => changed > 0);
    const sources = quality === null ? documents : smaller.map(({ document }) => document);
    const { outputs, total } = await writeAll(session, sources, true);
    if (total <= limit) {
      return { outputs, isLossy };
    }
    got = Math.min(got, total);
    await Promise.all(outputs.map((output) => rm(output.path, { force: true })));
  }
  // The reason says "without losing quality", which is true only when nothing was lost.
  return fail(FileErrorCode.TARGET_SIZE_UNREACHABLE, {
    limit,
    got,
    ...(!isLossy && { reason: PdfReason.ALREADY_COMPACT }),
  });
}

export async function writePdfs(
  session: PdfSession,
  documents: readonly PdfDocumentState[],
): Promise<PdfWritten> {
  const op = session.job.ops.find((item) => item.type === FileOpType.COMPRESS);
  if (op?.type === FileOpType.COMPRESS) {
    return writeCompressed(session, documents, op);
  }
  const { outputs } = await writeAll(session, documents, false);
  return { outputs, isLossy: false };
}

async function extractText(
  session: PdfSession,
  document: PdfDocumentState,
): Promise<FileJobOutput[]> {
  const file = nextPath(session, session.outDir, 'txt');
  const args = ['-enc', 'UTF-8', document.path, file];
  const result = await run(session, ExternalTool.PDFTOTEXT, args);
  if (result.status !== ToolStatus.OK) {
    fail(FileErrorCode.CONVERSION_FAILED);
  }
  const text = readingOrder(await readFile(file, 'utf8'));
  if (text.trim() === '') {
    refuse(PdfReason.NO_TEXT_LAYER);
  }
  await writeFile(file, text);
  const bytes = addOutput(session, 0, Buffer.byteLength(text));
  return [{ path: file, format: FileFormat.TXT, bytes, suggestedName: 'document.txt' }];
}

/** How much of two spans (corners in any order) overlaps, and how long each one is. */
function overlap(
  media: readonly [number, number],
  crop: readonly [number, number],
): { shared: number; media: number; crop: number } {
  const [low, high] = [Math.min(...media), Math.max(...media)];
  const [from, to] = [Math.min(...crop), Math.max(...crop)];
  return {
    shared: Math.min(high, to) - Math.max(low, from),
    media: high - low,
    crop: to - from,
  };
}

/**
 * The size poppler draws with `-cropbox`: the crop box clipped to the page, or the whole page when
 * the crop box is empty or larger than it.
 */
function visibleSize(page: PDFPage): { width: number; height: number } {
  const media = page.getMediaBox();
  const crop = page.getCropBox();
  const across = overlap([media.x, media.x + media.width], [crop.x, crop.x + crop.width]);
  const along = overlap([media.y, media.y + media.height], [crop.y, crop.y + crop.height]);
  const cropped = [across, along].every((side) => side.shared > 0 && side.crop <= side.media);
  return cropped
    ? { width: across.shared, height: along.shared }
    : { width: across.media, height: along.media };
}

/** Refuses before rendering: the page count and every page's pixel count at this resolution. */
async function checkRenderSize(
  session: PdfSession,
  document: PdfDocumentState,
  dpi: number,
): Promise<void> {
  const { maxOutputFiles, maxPixels } = session.job.limits;
  if (document.pages > maxOutputFiles) {
    overLimit(maxOutputFiles, document.pages, 'outputFiles');
  }
  const scale = dpi / POINTS_PER_INCH;
  const loaded = await loadPdf(document.path);
  for (const page of loaded.getPages()) {
    const { width, height } = visibleSize(page);
    const pixels = Math.ceil(Math.abs(width) * scale) * Math.ceil(Math.abs(height) * scale);
    // Written this way round so a NaN from a broken box refuses too.
    if (!(pixels <= maxPixels)) {
      overLimit(maxPixels, pixels, 'pixels');
    }
  }
}

async function verifyImage(session: PdfSession, file: string): Promise<void> {
  const meta = await sharp(file, { limitInputPixels: session.job.limits.maxPixels })
    .metadata()
    .catch(() => null);
  if (!meta?.width || !meta.height) {
    fail(FileErrorCode.VERIFY_FAILED, { check: 'image' });
  }
}

async function renderPages(
  session: PdfSession,
  document: PdfDocumentState,
  format: FileFormat.PNG | FileFormat.JPG,
  dpi: number,
): Promise<FileJobOutput[]> {
  await checkRenderSize(session, document, dpi);
  const flag = format === FileFormat.PNG ? '-png' : '-jpeg';
  const target = path.join(session.outDir, 'page');
  // Without -cropbox poppler draws the whole page, what the user cropped away included.
  const args = ['-cropbox', '-r', String(dpi), flag, document.path, target];
  const result = await run(session, ExternalTool.PDFTOPPM, args);
  if (result.status !== ToolStatus.OK) {
    fail(FileErrorCode.CONVERSION_FAILED);
  }
  const names = (await readdir(session.outDir)).filter((name) => name.startsWith('page-')).sort();
  if (names.length !== document.pages) {
    fail(FileErrorCode.VERIFY_FAILED, { check: 'pages' });
  }
  const outputs: FileJobOutput[] = [];
  let total = 0;
  for (const [index, name] of names.entries()) {
    const file = path.join(session.outDir, name);
    const { size } = await stat(file);
    total = addOutput(session, total, size);
    await verifyImage(session, file);
    const suggestedName = suggested('page', index, names.length, format);
    outputs.push({ path: file, format, bytes: size, suggestedName });
  }
  return outputs;
}

/** Page pictures or plain text, of exactly one document. */
export async function writeExport(
  session: PdfSession,
  documents: readonly PdfDocumentState[],
  dpi: number,
): Promise<FileJobOutput[]> {
  const [document, ...others] = documents;
  const format = session.job.outputFormat;
  if (document === undefined || others.length > 0) {
    return fail(FileErrorCode.UNSUPPORTED_FORMAT);
  }
  if (format === FileFormat.PNG || format === FileFormat.JPG) {
    return renderPages(session, document, format, dpi);
  }
  return format === FileFormat.TXT
    ? extractText(session, document)
    : fail(FileErrorCode.UNSUPPORTED_FORMAT);
}
