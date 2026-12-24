import path from 'node:path';

import { FileErrorCode, FileFormat, type FileJobInput, FileOpType } from '@claw/shared-types';

import { OCR_TABLE_OUTPUTS } from './ocr.constants';
import { OcrRefusal } from './ocr.error';
import { imagePages, preparePage } from './ocr-image.utility';
import { pdfImagePages, pdfPageCount, pdfPageText, renderPage } from './ocr-pdf.utility';
import { recognisePage } from './ocr-recognize.utility';
import { prepareTable } from './ocr-table-image.utility';
import { cleanText } from './ocr-text.utility';
import type { OcrContext, OcrPageResult, OcrPlannedPage } from './ocr.types';

function orderedInputs(context: OcrContext): FileJobInput[] {
  const { inputs, ops } = context.job;
  const order = ops.find((op) => op.type === FileOpType.MERGE)?.order;
  if (order === undefined) {
    return [...inputs];
  }
  const picked = order
    .map((position) => inputs[position - 1])
    .filter((input) => input !== undefined);
  if (picked.length !== inputs.length || new Set(order).size !== inputs.length) {
    throw new OcrRefusal(FileErrorCode.SOURCE_MISSING, { op: FileOpType.MERGE });
  }
  return picked;
}

/** The pages a `pages` op keeps, checked against the real page count. */
export function selectPages(context: OcrContext, total: number): number[] {
  const all = Array.from({ length: total }, (_, index) => index + 1);
  const op = context.job.ops.find((candidate) => candidate.type === FileOpType.PAGES);
  if (op === undefined) {
    return all;
  }
  const outside = (got: number): OcrRefusal =>
    new OcrRefusal(FileErrorCode.LIMIT_EXCEEDED, { limit: 'pageRange', max: total, got });
  const bad = op.ranges.find(
    ({ from, to }) =>
      !Number.isInteger(from) || !Number.isInteger(to) || from < 1 || from > to || to > total,
  );
  if (bad !== undefined || context.job.inputs.length > 1) {
    throw outside(bad?.to ?? total);
  }
  const listed = (page: number): boolean =>
    op.ranges.some(({ from, to }) => page >= from && page <= to);
  const kept = all.filter((page) => listed(page) !== (op.drop === true));
  if (kept.length === 0) {
    throw outside(0);
  }
  return kept;
}

/** More pages than the limit is a refusal with the number, never a shorter result. */
function checkPageCount(context: OcrContext, got: number): void {
  const max = Math.min(context.settings.maxPages, context.job.limits.maxPages);
  if (got > max) {
    throw new OcrRefusal(FileErrorCode.LIMIT_EXCEEDED, { limit: 'pages', max, got });
  }
}

async function planInput(
  context: OcrContext,
  input: FileJobInput,
  index: number,
): Promise<OcrPlannedPage[]> {
  if (input.format !== FileFormat.PDF) {
    const { file, pages: total } = await imagePages(context, input, index);
    const kept = selectPages(context, total);
    checkPageCount(context, kept.length);
    return kept.map((page) => ({ input, file, page, hasText: false }));
  }
  const pages = selectPages(context, await pdfPageCount(context, input));
  checkPageCount(context, pages.length);
  // A searchable PDF and a table need the picture of every page; text may come from the text layer.
  const { outputFormat } = context.job;
  const needsPicture = outputFormat === FileFormat.PDF || OCR_TABLE_OUTPUTS.has(outputFormat);
  const withImages = await pdfImagePages(context, input.path);
  return pages.map((page) => ({
    input,
    file: input.path,
    page,
    hasText: !needsPicture && !withImages.has(page),
  }));
}

async function planPages(context: OcrContext): Promise<OcrPlannedPage[]> {
  const planned: OcrPlannedPage[] = [];
  for (const [index, input] of orderedInputs(context).entries()) {
    planned.push(...(await planInput(context, input, index)));
    checkPageCount(context, planned.length);
  }
  return planned;
}

/** A searchable PDF of pages that all have text already would be a worse copy of the input. */
async function refuseAlreadySearchable(
  context: OcrContext,
  planned: readonly OcrPlannedPage[],
): Promise<void> {
  if (context.job.outputFormat !== FileFormat.PDF) {
    return;
  }
  for (const page of planned) {
    const isPdf = page.input.format === FileFormat.PDF;
    if (!isPdf || cleanText(await pdfPageText(context, page.file, page.page)) === '') {
      return;
    }
  }
  throw new OcrRefusal(FileErrorCode.UNSUPPORTED_SOURCE, { reason: 'already_searchable' });
}

async function picture(context: OcrContext, plan: OcrPlannedPage, name: string): Promise<string> {
  const { outputFormat, scratchDir } = context.job;
  const extension = outputFormat === FileFormat.PDF ? 'jpg' : 'png';
  const prepared = path.join(scratchDir, `${name}.${extension}`);
  const isPdf = plan.input.format === FileFormat.PDF;
  const source = isPdf ? await renderPage(context, plan.file, plan.page, `${name}-raw`) : plan.file;
  await preparePage(context, source, isPdf ? 0 : plan.page - 1, prepared);
  if (OCR_TABLE_OUTPUTS.has(outputFormat)) {
    await prepareTable(prepared);
  }
  return prepared;
}

/** Reads every planned page, in order. */
export async function readPages(context: OcrContext): Promise<OcrPageResult[]> {
  const planned = await planPages(context);
  await refuseAlreadySearchable(context, planned);
  const results: OcrPageResult[] = [];
  for (const [index, plan] of planned.entries()) {
    const number = index + 1;
    if (plan.hasText) {
      const text = cleanText(await pdfPageText(context, plan.file, plan.page));
      if (text !== '') {
        results.push({ page: number, confidence: null, text, words: [] });
        continue;
      }
    }
    const name = `page-${String(number)}`;
    const previous = [...results].reverse().find((result) => result.script !== undefined)?.script;
    const image = await picture(context, plan, name);
    // Second guesses may use this page's share of the time left, never that of the pages after it.
    const share = (context.deadline - Date.now()) / (planned.length - index);
    const request = {
      page: number,
      base: path.join(context.job.scratchDir, `${name}-read`),
      withPdf: context.job.outputFormat === FileFormat.PDF,
      ...(previous !== undefined && { previous }),
    };
    results.push(await recognisePage(context, image, request, Date.now() + share));
  }
  return results;
}
