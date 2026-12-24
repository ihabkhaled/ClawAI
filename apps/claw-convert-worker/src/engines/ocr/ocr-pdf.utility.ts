import path from 'node:path';

import { FileErrorCode, type FileJobInput } from '@claw/shared-types';

import { ExternalTool } from '../../core/enums/external-tool.enum';
import { ToolStatus } from '../../core/enums/tool-status.enum';
import { readingOrder } from '../../core/text/poppler-text.utility';
import { MIN_RASTER_DPI, POINTS_PER_INCH } from './ocr.constants';
import { OcrRefusal } from './ocr.error';
import { runOcrTool } from './ocr-tool.utility';
import type { OcrContext } from './ocr.types';

function corrupt(): OcrRefusal {
  return new OcrRefusal(FileErrorCode.SOURCE_CORRUPT);
}

/** Page count. Locked and copy-protected files are refused here, before anything is rendered. */
export async function pdfPageCount(context: OcrContext, input: FileJobInput): Promise<number> {
  const result = await runOcrTool(context, ExternalTool.PDFINFO, [input.path]);
  if (result.status !== ToolStatus.OK) {
    throw result.stderr.includes('password')
      ? new OcrRefusal(FileErrorCode.PASSWORD_REQUIRED)
      : corrupt();
  }
  const info = result.stdout.toString('utf8');
  if (/^Encrypted:\s+yes.*copy:no/mu.test(info)) {
    throw new OcrRefusal(FileErrorCode.PROTECTED_CONTENT);
  }
  const pages = Number(/^Pages:\s+(\d+)/mu.exec(info)?.[1] ?? 0);
  if (pages < 1) {
    throw corrupt();
  }
  return pages;
}

/** Pages holding a picture; those are recognised even when they also carry some text. */
export async function pdfImagePages(context: OcrContext, file: string): Promise<Set<number>> {
  const result = await runOcrTool(context, ExternalTool.PDFIMAGES, ['-list', file]);
  if (result.status !== ToolStatus.OK) {
    throw corrupt();
  }
  const rows = result.stdout.toString('utf8').split('\n').slice(2);
  return new Set(rows.map((row) => Number(row.trim().split(/\s+/u)[0])).filter((page) => page > 0));
}

export async function pdfPageText(
  context: OcrContext,
  file: string,
  page: number,
): Promise<string> {
  const number = String(page);
  const args = ['-enc', 'UTF-8', '-f', number, '-l', number, file, '-'];
  const result = await runOcrTool(context, ExternalTool.PDFTOTEXT, args);
  if (result.status !== ToolStatus.OK) {
    throw corrupt();
  }
  return readingOrder(result.stdout.toString('utf8')).replaceAll('\f', '');
}

/** The density that keeps a page under the pixel limit, or a refusal. */
export function rasterDpi(
  widthPts: number,
  heightPts: number,
  wantedDpi: number,
  maxPixels: number,
): number {
  const squareInches = (widthPts / POINTS_PER_INCH) * (heightPts / POINTS_PER_INCH);
  const dpi = Math.min(wantedDpi, Math.floor(Math.sqrt(maxPixels / squareInches)));
  if (!(dpi >= MIN_RASTER_DPI)) {
    const got = Math.round(squareInches * MIN_RASTER_DPI ** 2);
    throw new OcrRefusal(FileErrorCode.LIMIT_EXCEEDED, { limit: 'pixels', max: maxPixels, got });
  }
  return dpi;
}

/** Renders one page to PNG and returns its path. */
export async function renderPage(
  context: OcrContext,
  file: string,
  page: number,
  name: string,
): Promise<string> {
  const number = String(page);
  const info = await runOcrTool(context, ExternalTool.PDFINFO, ['-f', number, '-l', number, file]);
  const size = /size:\s+([\d.]+) x ([\d.]+) pts/u.exec(info.stdout.toString('utf8'));
  if (info.status !== ToolStatus.OK || size === null) {
    throw corrupt();
  }
  const { maxPixels } = context.job.limits;
  const dpi = rasterDpi(Number(size[1]), Number(size[2]), context.settings.dpi, maxPixels);
  const prefix = path.join(context.job.scratchDir, name);
  const range = ['-f', number, '-l', number, '-singlefile'];
  // pdfinfo measured the crop box; what was cropped away is neither drawn nor read.
  const args = ['-png', '-cropbox', '-r', String(dpi), ...range, file, prefix];
  const result = await runOcrTool(context, ExternalTool.PDFTOPPM, args);
  if (result.status !== ToolStatus.OK) {
    throw corrupt();
  }
  return `${prefix}.png`;
}
